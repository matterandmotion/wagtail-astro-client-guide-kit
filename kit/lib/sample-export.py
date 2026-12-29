"""Exports the guide's sample content from the developer's database.

Runs inside the local copy's backend, so the website's own models do the
reading, with Django's DATABASES pointing at the database to read
(kit/commands/sample.mjs sets that before django.setup()): a copy of a SQLite
file, or a PostgreSQL database on this machine, read in a read-only
transaction.

Usage (through the kit): sample-export.py <options.json> <records.json>

Writes Django fixture records (content types by natural key) to records.json and
prints a summary with kit_json. Keeps content only: pages, snippets, settings,
images, documents, collections, tags, locales, sites and redirects. People and
history stay out: users, groups, sessions, form submissions, revisions, log
entries, comments, workflows and their states, subscriptions, renditions,
embeds, the search and reference indexes, the starter's snapshots and
deployments, and anything whose name says it holds people's data. Links to what
stays out are emptied, or the row that can't exist without it goes too, as if
it had been deleted.
"""

import json
import re
import sys
from collections import Counter, defaultdict

from django.apps import apps
from django.conf import settings
from django.contrib.auth.base_user import AbstractBaseUser
from django.contrib.contenttypes.fields import GenericForeignKey
from django.contrib.contenttypes.models import ContentType
from django.contrib.sessions.base_session import AbstractBaseSession
from django.core import serializers
from django.core.exceptions import ObjectDoesNotExist
from django.core.management import call_command
from django.core.serializers.json import DjangoJSONEncoder
from django.db import connection, models, transaction
from django.db.migrations.executor import MigrationExecutor
from modelcluster.fields import ParentalKey
from wagtail.models import (
    BaseLogEntry,
    BaseViewRestriction,
    Collection,
    DraftStateMixin,
    Locale,
    LockableMixin,
    Page,
    Revision,
    Site,
    Task,
    TaskState,
    TranslatableMixin,
    Workflow,
    WorkflowState,
)


def optional(module, name):
    """A class from an app the site may not have installed, or None."""
    try:
        return getattr(__import__(module, fromlist=[name]), name)
    except (ImportError, AttributeError, RuntimeError):
        return None


AbstractImage = optional("wagtail.images.models", "AbstractImage")
AbstractRendition = optional("wagtail.images.models", "AbstractRendition")
AbstractDocument = optional("wagtail.documents.models", "AbstractDocument")
AbstractFormSubmission = optional("wagtail.contrib.forms.models", "AbstractFormSubmission")
BaseGenericSetting = optional("wagtail.contrib.settings.models", "BaseGenericSetting")
BaseSiteSetting = optional("wagtail.contrib.settings.models", "BaseSiteSetting")
Redirect = optional("wagtail.contrib.redirects.models", "Redirect")
TagBase = optional("taggit.models", "TagBase")

# Apps whose every model is about people, history or machinery, not content.
LEFT_OUT_APPS = {
    "auth": "users, groups and permissions",
    "contenttypes": "content types (migrate makes them)",
    "sessions": "sessions",
    "admin": "log entries",
    "wagtailusers": "user profiles",
    "wagtailforms": "form submissions",
    "wagtailembeds": "embeds (fetched again when shown)",
    "wagtailsearch": "the search index (rebuilt)",
    "wagtailadmin": "editing sessions",
    "wagtail_headless_preview": "previews",
    "headless": "the starter's snapshots, deployments and form deliveries",
    "django_tasks_database": "background tasks",
    "django_tasks_db": "background tasks",
}
LEFT_OUT_MODELS = {
    "wagtailcore.pagesubscription": "page subscriptions",
    "wagtailcore.comment": "comments",
    "wagtailcore.commentreply": "comments",
    "wagtailcore.workflowpage": "workflows (the local copy keeps its own)",
    "wagtailcore.workflowtask": "workflows (the local copy keeps its own)",
    "wagtailcore.workflowcontenttype": "workflows (the local copy keeps its own)",
    "wagtailcore.grouppagepermission": "group permissions",
    "wagtailcore.groupcollectionpermission": "group permissions",
    "wagtailcore.groupsitepermission": "group permissions",
    "wagtailcore.referenceindex": "the reference index (rebuilt)",
    "wagtailcore.uploadedfile": "unfinished uploads",
    "wagtailsearchpromotions.querydailyhits": "search statistics",
}
# Base classes whose subclasses are left out wherever they are defined.
LEFT_OUT_BASES = [
    (AbstractBaseUser, "users"),
    (AbstractBaseSession, "sessions"),
    (AbstractFormSubmission, "form submissions"),
    (Revision, "revisions"),
    (BaseLogEntry, "log entries"),
    (Workflow, "workflows (the local copy keeps its own)"),
    (Task, "workflows (the local copy keeps its own)"),
    (WorkflowState, "workflow states"),
    (TaskState, "task states"),
    (BaseViewRestriction, "privacy settings (passwords and groups)"),
    (AbstractRendition, "renditions (made again)"),
]
# Models the local copy's migrations already hold: links to them stay, by natural key.
PRESENT = {"contenttypes.contenttype", "auth.permission"}
# Kept only when kept content uses them.
PULLED = {"document", "tag", "query"}
QUERY_MODELS = {"wagtailsearchpromotions.query", "wagtailsearch.query"}
# Kinds that are content whatever their names say.
ALWAYS_CONTENT = {"page", "image", "document", "collection", "locale", "site", "redirect", "tag"}
# Text fields whose names say they hold a key or password: emptied.
SECRET_NAME = re.compile(r"(password|passwd|secret|token|_key|apikey)$", re.IGNORECASE)


def words(*names):
    """The lowercase words in model names: CamelCase, snake_case and plain words."""
    found = set()
    for name in names:
        spaced = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", str(name or ""))
        found.update(w for w in re.split(r"[^a-z]+", spaced.lower()) if w)
    return found


def root_of(model):
    """The model holding the primary key (Page for every page type)."""
    parents = model._meta.get_parent_list()
    return parents[-1] if parents else model


def label(model):
    return model._meta.label_lower


def target_pk(row, field):
    """The primary key a foreign key points at, or None (empty, or naming nothing)."""
    value = getattr(row, field.attname)
    if value is None or field.target_field is field.related_model._meta.pk:
        return value
    try:
        related = getattr(row, field.name)
    except ObjectDoesNotExist:
        return None
    return related.pk if related is not None else None


def plural(model):
    return str(model._meta.verbose_name_plural)


class Obj:
    """One object across the tables of its model (a page's row in Page and in its page type)."""

    def __init__(self, key, kind, model):
        self.key = key
        self.kind = kind
        self.model = model  # the most specific model
        self.fks = []  # (field, target key, drop with target)
        self.generic = []  # target keys of generic foreign keys
        self.m2m = []  # target keys
        self.refs = set()  # target keys found in StreamField and rich text
        self.live = None
        self.path = None
        self.depth = None
        self.translation_key = None


def migration_state():
    executor = MigrationExecutor(connection)
    plan = executor.migration_plan(executor.loader.graph.leaf_nodes())
    behind = [f"{migration.app_label}.{migration.name}" for migration, _ in plan]
    # migrations a squashed one replaces are on disk too, but not in the graph
    known = set(executor.loader.disk_migrations)
    ahead = sorted(
        f"{app}.{name}"
        for app, name in executor.loader.applied_migrations
        if app in executor.loader.migrated_apps and (app, name) not in known
    )
    return behind, ahead


class Export:
    def __init__(self, options):
        from django.contrib.auth import get_user_model

        self.options = options
        self.keep_drafts = bool(options.get("keepDrafts"))
        self.limit = options.get("limit")
        self.people_words = set(options.get("peopleWords", []))
        self.user_model = get_user_model()
        try:
            from wagtail.snippets.models import get_snippet_models

            self.snippets = set(get_snippet_models())
        except ImportError:
            self.snippets = set()
        self.models = [
            m
            for m in apps.get_models()
            if not m._meta.proxy and m._meta.managed and not m._meta.swapped
        ]
        self.skip = self.named(options.get("skip", []), "--skip")
        self.include = self.named(options.get("include", []), "--include")

    def named(self, names, option):
        """The models a list of names means: app.Model labels or whole apps."""
        found = set()
        for name in names:
            lowered = name.strip().lower()
            matches = [m for m in self.models if lowered in (label(m), m._meta.app_label)]
            if not matches:
                known = ", ".join(sorted(label(m) for m in self.models if self.content_kind(m)))
                raise UsageError(f'{option}: no model or app "{name}". Content models: {known}')
            found.update(matches)
        return found

    def kind_of(self, model):
        checks = [
            (Page, "page"),
            (AbstractImage, "image"),
            (AbstractDocument, "document"),
            (Collection, "collection"),
            (Locale, "locale"),
            (Site, "site"),
            (BaseGenericSetting, "setting"),
            (BaseSiteSetting, "setting"),
            (TagBase, "tag"),
            (Redirect, "redirect"),
        ]
        for base, kind in checks:
            if base is not None and issubclass(model, base):
                return kind
        if label(model) in QUERY_MODELS:
            return "query"
        if model in self.snippets:
            return "snippet"
        return "other"

    def content_kind(self, model):
        return self.fixed_reason(model) is None

    def fixed_reason(self, model):
        if model is self.user_model:
            return "users"
        for base, reason in LEFT_OUT_BASES:
            if base is not None and issubclass(model, base):
                return reason
        return LEFT_OUT_MODELS.get(label(model)) or LEFT_OUT_APPS.get(model._meta.app_label)

    def people_reason(self, model):
        meta = model._meta
        hit = sorted(
            words(meta.object_name, meta.verbose_name, meta.verbose_name_plural, meta.db_table)
            & self.people_words
        )
        if hit:
            return f'looks like people\'s data ("{hit[0]}")'
        for field in meta.concrete_fields:
            if field.is_relation and field.related_model is self.user_model and not field.null:
                return "each row belongs to a user"
        return None

    def decide(self):
        """For each model: keep (with its kind), or leave out and why."""
        self.decision = {}
        for model in self.models:
            reason = self.fixed_reason(model)
            if model in self.include and reason:
                raise UsageError(f"--include: {label(model)} is never part of a sample ({reason}).")
            kind = self.kind_of(model)
            if model in self.skip:
                self.decision[model] = ("skip", "--skip")
            elif reason:
                self.decision[model] = ("left", reason)
            elif kind not in ALWAYS_CONTENT and model not in self.include:
                people = self.people_reason(model)
                self.decision[model] = ("people", people) if people else ("keep", kind)
            else:
                self.decision[model] = ("keep", kind)

    def kept_model(self, model):
        return self.decision.get(model, ("left",))[0] == "keep"

    def key_of(self, model, pk):
        return (label(root_of(model)), str(pk))

    def load(self):
        """Every row of the kept models, as objects with their links."""
        self.objects = {}
        self.rows = {}
        self.unreadable = 0
        # page rows of skipped page types are read too: the tree needs them
        models_to_read = [m for m in self.models if self.kept_model(m)]
        if not self.kept_model(Page):
            raise UsageError("Pages can't be skipped: the page tree is the site.")
        models_to_read.sort(key=lambda m: len(m._meta.get_parent_list()))
        for model in models_to_read:
            order = ("path",) if issubclass(model, Page) else ("pk",)
            rows = list(model._base_manager.order_by(*order))
            self.rows[model] = rows
            root_label = label(root_of(model))
            for row in rows:
                key = (root_label, str(row.pk))
                obj = self.objects.get(key)
                if obj is None:
                    obj = self.objects[key] = Obj(key, self.kind_of(model), model)
                elif issubclass(model, obj.model):
                    obj.model = model
                self.collect(obj, model, row)
        for obj in self.objects.values():
            if obj.kind == "page":
                content_type = ContentType.objects.get_for_id(obj.content_type_id)
                obj.model = content_type.model_class()

    def collect(self, obj, model, row):
        meta = model._meta
        if model is Page:
            obj.path, obj.depth, obj.live = row.path, row.depth, row.live
            obj.content_type_id = row.content_type_id
        elif issubclass(model, DraftStateMixin) and obj.live is None:
            obj.live = row.live
        if issubclass(model, TranslatableMixin) and obj.translation_key is None:
            obj.translation_key = (label(root_of(model)), str(row.translation_key))
        for field in meta.local_concrete_fields:
            if field.is_relation and (field.many_to_one or field.one_to_one):
                if field.remote_field.parent_link:
                    continue
                value = target_pk(row, field)
                if value is None:
                    continue
                cascade = field.remote_field.on_delete is models.CASCADE or not field.null
                obj.fks.append((field, self.key_of(field.related_model, value), cascade))
            if hasattr(field, "extract_references"):
                value = field.value_from_object(row)
                if value is None:
                    continue
                try:
                    for to_model, to_id, *_ in field.extract_references(value):
                        obj.refs.add(self.key_of(to_model, to_id))
                except Exception:  # an old block shape the code no longer reads
                    self.unreadable += 1
        for field in meta.private_fields:
            if isinstance(field, GenericForeignKey) and field.model is model:
                ct_id = getattr(row, meta.get_field(field.ct_field).attname)
                object_id = getattr(row, field.fk_field)
                if ct_id is None or object_id is None:
                    continue
                target = ContentType.objects.get_for_id(ct_id).model_class()
                obj.generic.append(
                    self.key_of(target, object_id) if target else ("missing", str(object_id))
                )
        for field in meta.local_many_to_many:
            if field.remote_field.through._meta.auto_created:
                for related in getattr(row, field.name).all():
                    obj.m2m.append(self.key_of(field.related_model, related.pk))

    # --- choosing what to keep -------------------------------------------------

    def parent_key(self, obj):
        return self.by_path.get(obj.path[: -Page.steplen]) if obj.depth > 1 else None

    def select(self):
        self.drafts = 0
        self.under_dropped = 0
        self.unknown_types = 0
        pages = sorted((o for o in self.objects.values() if o.kind == "page"), key=lambda o: o.path)
        self.by_path = {o.path: o.key for o in pages}
        self.page_ok = set()
        for o in pages:
            if o.depth == 1:
                self.page_ok.add(o.key)
                continue
            parent = self.parent_key(o)
            if parent not in self.page_ok:
                self.under_dropped += 1
            elif o.model is None:
                self.unknown_types += 1
            elif o.model in self.skip:
                pass
            elif not o.live and not self.keep_drafts:
                self.drafts += 1
            else:
                self.page_ok.add(o.key)
        for o in self.objects.values():
            if o.kind != "page" and o.live is False and not self.keep_drafts:
                self.drafts += 1

        self.blocked = set()
        self.cascaded = Counter()
        base = self.base_selection()
        self.base = set(base)
        kept = set(base)
        while True:
            # with --limit, what kept objects use comes first: it may be what lets them stay
            added = self.follow(kept) if self.limit else set()
            if added:
                kept |= added
                continue
            everything = kept | self.pulled(kept)
            dropped = {k for k in everything if not self.can_stay(self.objects[k], everything)}
            if not dropped:
                break
            for k in dropped:
                self.cascaded[label(self.objects[k].model)] += 1
            self.blocked |= dropped
            kept -= dropped
        self.final = kept | self.pulled(kept)

    def usable(self, obj):
        if obj.key in self.blocked or not self.kept_model(obj.model or Page):
            return False
        if obj.kind == "page":
            return obj.key in self.page_ok
        return obj.live is not False or self.keep_drafts

    def base_selection(self):
        chosen = set()
        counts = Counter()
        groups = set()
        self.limited = 0
        candidates = [o for o in self.objects.values() if o.kind not in PULLED and self.usable(o)]
        candidates.sort(key=lambda o: (o.path or "", int(o.key[1]) if o.key[1].isdigit() else 0))
        for o in candidates:
            if self.limit and o.kind in ("page", "snippet", "image"):
                group = (label(o.model), o.translation_key)
                if o.translation_key and group in groups:
                    chosen.add(o.key)  # a translation comes with its original
                    continue
                if counts[label(o.model)] >= self.limit:
                    self.limited += 1
                    continue
                counts[label(o.model)] += 1
                groups.add(group)
            chosen.add(o.key)
        if self.limit:
            chosen |= self.ancestors(chosen)
        return chosen

    def ancestors(self, keys):
        found = set()
        for k in keys:
            obj = self.objects[k]
            while obj.kind == "page" and obj.depth and obj.depth > 1:
                parent = self.parent_key(obj)
                if parent is None or parent in found:
                    break
                found.add(parent)
                obj = self.objects[parent]
        return found

    def uses(self, obj):
        """What an object points at as something it uses (not what it belongs to)."""
        for field, target, _ in obj.fks:
            if not isinstance(field, ParentalKey):
                yield target
        yield from obj.m2m
        yield from obj.refs

    def anchored(self, obj, kept):
        """True unless the object belongs to something that isn't kept (an inline row's page)."""
        owners = [t for field, t, _ in obj.fks if isinstance(field, ParentalKey)] + obj.generic
        return all(owner in kept for owner in owners)

    def pulled(self, kept):
        """Documents, tags and search terms that kept objects use (a document's tags too)."""
        found = set()
        while True:
            known = kept | found
            new = set()
            for k in known:
                obj = self.objects[k]
                if not self.anchored(obj, known):
                    continue
                for target in self.uses(obj):
                    other = self.objects.get(target)
                    if other and other.kind in PULLED and target not in known and self.usable(other):
                        new.add(target)
            if not new:
                return found
            found |= new

    def can_stay(self, obj, everything):
        if obj.kind == "page" and obj.depth > 1 and self.parent_key(obj) not in everything:
            return False
        for _field, target, cascade in obj.fks:
            if cascade and target not in everything and target[0] not in PRESENT:
                return False
        return all(target in everything for target in obj.generic)

    def follow(self, kept):
        """With --limit: what kept objects use, their translations and their pages' parents."""
        added = set()
        for k in kept:
            obj = self.objects[k]
            # a redirect to a page that isn't kept goes, rather than bringing the page along
            if obj.kind == "redirect" or not self.anchored(obj, kept):
                continue
            for target in self.uses(obj):
                other = self.objects.get(target)
                if other and other.kind not in PULLED and target not in kept and self.usable(other):
                    added.add(target)
        by_translation = defaultdict(list)
        for o in self.objects.values():
            if o.translation_key:
                by_translation[o.translation_key].append(o.key)
        for k in kept | added:
            group = self.objects[k].translation_key
            for other in by_translation.get(group, []) if group else []:
                if other not in kept and self.usable(self.objects[other]):
                    added.add(other)
        added |= {a for a in self.ancestors(added) if a not in kept}
        return added - kept

    # --- writing ---------------------------------------------------------------

    def records(self):
        records = []
        self.blanked = set()
        children = Counter(
            self.parent_key(self.objects[k])
            for k in self.final
            if self.objects[k].kind == "page" and self.objects[k].depth > 1
        )
        for model, rows in self.rows.items():
            root_label = label(root_of(model))
            kept_rows = [r for r in rows if (root_label, str(r.pk)) in self.final]
            if not kept_rows:
                continue
            fields = {f.name: f for f in model._meta.local_fields}
            m2m = {f.name: f for f in model._meta.local_many_to_many}
            serialized = serializers.serialize("python", kept_rows)
            for record, row in zip(serialized, kept_rows, strict=True):
                values = record["fields"]
                for name, value in list(values.items()):
                    field = fields.get(name) or m2m.get(name)
                    if field is None:
                        continue
                    if name in m2m:
                        values[name] = [
                            self.reference(field.related_model, v)
                            for v in value
                            if self.kept_target(field.related_model, v)
                        ]
                    elif field.is_relation and value is not None:
                        target = target_pk(row, field)
                        kept = target is not None and self.kept_target(field.related_model, target)
                        values[name] = self.reference(field.related_model, value) if kept else None
                    elif (
                        isinstance(field, (models.CharField, models.TextField))
                        and not field.choices
                        and value
                        and SECRET_NAME.search(name)
                    ):
                        values[name] = ""
                        self.blanked.add(f"{label(model)}.{name}")
                self.tidy(model, row, values, children)
                records.append(record)
        return records

    def kept_target(self, model, pk):
        key = self.key_of(model, pk)
        return key[0] in PRESENT or key in self.final

    def reference(self, model, value):
        if label(model) in PRESENT:
            return list(model._base_manager.get(pk=value).natural_key())
        return value

    def tidy(self, model, row, values, children):
        """A kept object without its history: no locks, drafts or revisions to point at."""
        if model is Page:
            values["numchild"] = children.get((label(Page), str(row.pk)), 0)
            values["draft_title"] = row.title
            values["has_unpublished_changes"] = not row.live
        if issubclass(model, LockableMixin) and "locked" in values:
            values["locked"] = False
            values["locked_at"] = None
            values["locked_by"] = None
        if issubclass(model, DraftStateMixin) and "has_unpublished_changes" in values:
            values["has_unpublished_changes"] = not row.live

    def files(self):
        found = []
        for model, rows in self.rows.items():
            root_label = label(root_of(model))
            file_fields = [
                f for f in model._meta.local_concrete_fields if isinstance(f, models.FileField)
            ]
            if not file_fields:
                continue
            image = AbstractImage is not None and issubclass(model, AbstractImage)
            for row in rows:
                if (root_label, str(row.pk)) not in self.final:
                    continue
                for field in file_fields:
                    name = getattr(row, field.attname)
                    name = getattr(name, "name", name)
                    if not name:
                        continue
                    entry = {
                        "model": label(model),
                        "pk": row.pk,
                        "field": field.name,
                        "name": str(name),
                    }
                    if image and field.name == "file":
                        entry.update(
                            kind="image",
                            title=row.title,
                            width=row.width,
                            height=row.height,
                            focal=[
                                row.focal_point_x,
                                row.focal_point_y,
                                row.focal_point_width,
                                row.focal_point_height,
                            ],
                        )
                    else:
                        entry.update(
                            kind="document" if self.kind_of(model) == "document" else "file",
                            title=str(row),
                        )
                    found.append(entry)
        return found

    def summary(self, tables):
        kept = Counter(label(self.objects[k].model) for k in self.final)
        # the root page is part of every tree, not content
        kinds = Counter(o.kind for o in map(self.objects.get, self.final) if o.depth != 1)
        left = []
        for model, (verdict, reason) in self.decision.items():
            # content types and permissions aren't left out: migrate makes the same ones
            if verdict == "keep" or label(model) in PRESENT:
                continue
            rows = model._base_manager.count() if model._meta.db_table in tables else 0
            if rows:
                left.append(
                    {
                        "model": label(model),
                        "name": plural(model),
                        "rows": rows,
                        "reason": reason,
                        "verdict": verdict,
                    }
                )
        dangling = []
        for k in sorted(self.final):
            obj = self.objects[k]
            for target in sorted(obj.refs):
                if target not in self.final and target[0] not in PRESENT:
                    dangling.append(f"{label(obj.model)} {k[1]} → {target[0]} {target[1]}")
        in_limit = {k for k in self.final if self.objects[k].kind in ("page", "snippet", "image")}
        return {
            "kept": dict(sorted(kept.items())),
            "kinds": dict(sorted(kinds.items())),
            "leftOut": sorted(left, key=lambda x: x["model"]),
            "drafts": self.drafts,
            "underDropped": self.under_dropped,
            "unknownPageTypes": self.unknown_types,
            "limited": self.limited,
            "added": len(in_limit - self.base) if self.limit else 0,
            "cascaded": dict(sorted(self.cascaded.items())),
            "unusedDocuments": sum(
                1 for o in self.objects.values() if o.kind == "document" and o.key not in self.final
            ),
            "dangling": dangling,
            "unreadable": self.unreadable,
            "blanked": sorted(self.blanked),
        }


class UsageError(Exception):
    pass


def media_root():
    """MEDIA_ROOT relative to the backend folder, as the website repo has it (or absolute)."""
    import os

    root = os.path.abspath(str(settings.MEDIA_ROOT))
    backend = os.getcwd()
    rel = os.path.relpath(root, backend)
    return root if rel.startswith("..") else rel


def main():
    with open(sys.argv[1], encoding="utf-8") as f:
        options = json.load(f)
    out_path = sys.argv[2]
    vendor = connection.vendor
    tables = set(connection.introspection.table_names())
    if "wagtailcore_page" not in tables or "django_migrations" not in tables:
        return {"error": "not-wagtail", "vendor": vendor}
    behind, ahead = migration_state()
    migrated = 0
    if behind:
        if not options.get("migrate"):
            return {"error": "behind", "behind": behind, "vendor": vendor}
        call_command("migrate", interactive=False, verbosity=0)
        migrated = len(behind)
    with transaction.atomic():
        if vendor == "postgresql":
            with connection.cursor() as cursor:
                cursor.execute("SET TRANSACTION READ ONLY")
        try:
            export = Export(options)
            export.decide()
            export.load()
            export.select()
            records = export.records()
            files = export.files()
            summary = export.summary(tables)
        except UsageError as err:
            return {"error": "usage", "message": str(err)}
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(records, f, cls=DjangoJSONEncoder, ensure_ascii=False)
    return {
        "vendor": vendor,
        "migrated": migrated,
        "ahead": ahead,
        "mediaRoot": media_root(),
        "records": len(records),
        "files": files,
        **summary,
    }


kit_json(main())  # noqa: F821 (defined by the kit's bootstrap)
