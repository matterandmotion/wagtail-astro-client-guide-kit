"""What a Wagtail site's admin offers its editors, read from inside its backend.

Run by the kit with Django already set up (runDjangoScript in kit/lib/local-site.mjs):

    discover.py          everything kit/lib/discover.mjs turns into model.json and profile.json:
                         page types, snippets, settings and their edit forms as the admin shows
                         them, block types, versions, features, groups, upload limits, the admin
                         menu, and counts of redirects and sites
    discover.py ids      for `kit admin-map` only: one page id per page type (or where to add
                         one), one id per snippet, an image and a document, so it can open their
                         edit screens

Prints its JSON between the lines ---KIT-JSON-BEGIN--- and ---KIT-JSON-END---. It never writes
to the database and never reads content fields, users or form submissions: forms are built
from unsaved, empty instances, with an unsaved superuser standing in for the person editing.
"""

import json
import os
import platform
import sys
import tomllib
from importlib import metadata
from pathlib import Path
from urllib.parse import urlsplit

BEGIN = "---KIT-JSON-BEGIN---"
END = "---KIT-JSON-END---"


def setup_django():
    """Lets the script also run on its own, with python in the backend folder."""
    from django.apps import apps

    if apps.ready:
        return
    sys.path.insert(0, os.getcwd())
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
    import django

    django.setup()


def text(value):
    """Plain text from a label or help text, which may be lazy or hold HTML."""
    from django.utils.html import strip_tags

    if value is None:
        return ""
    return " ".join(strip_tags(str(value)).split())


def scalar(value):
    """A default worth telling editors about: a short plain value, never an object."""
    if isinstance(value, bool | int | float):
        return value
    if isinstance(value, str) and value.strip():
        return value
    return None


def choices_of(raw):
    """[{value, label}] from Django choices, flattening option groups and leaving out the blank."""
    out = []
    for value, label in list(raw or []):
        if isinstance(label, list | tuple):
            out.extend(choices_of(label))
        elif value not in ("", None):
            out.append({"value": str(value), "label": text(label)})
    return out


def model_key(model):
    """app_label.ModelName, from a model or from the string some choosers keep instead."""
    if isinstance(model, str):
        from django.apps import apps

        model = apps.get_model(model)
    return model._meta.label


def editor():
    """An unsaved superuser and a GET request: what the admin builds its forms for."""
    from django.contrib.auth import get_user_model
    from django.test import RequestFactory

    user = get_user_model()(is_superuser=True, is_active=True, is_staff=True)
    request = RequestFactory().get("/admin/")
    request.user = user
    return user, request


# --- field kinds ---------------------------------------------------------------------------


def chooser_kind(widget):
    """(kind, target) for a chooser widget, or None."""
    from wagtail.admin.widgets import AdminPageChooser
    from wagtail.admin.widgets.chooser import BaseChooser
    from wagtail.documents.widgets import AdminDocumentChooser
    from wagtail.images.widgets import AdminImageChooser
    from wagtail.snippets.models import get_snippet_models
    from wagtail.snippets.widgets import AdminSnippetChooser

    if isinstance(widget, AdminImageChooser):
        return "image", model_key(widget.model)
    if isinstance(widget, AdminDocumentChooser):
        return "document", model_key(widget.model)
    if isinstance(widget, AdminPageChooser):
        targets = [model_key(m) for m in getattr(widget, "target_models", [])] or [
            "wagtailcore.Page"
        ]
        return "page", targets[0] if len(targets) == 1 else targets
    if isinstance(widget, AdminSnippetChooser):
        return "snippet", model_key(widget.model)
    if isinstance(widget, BaseChooser) and getattr(widget, "model", None) is not None:
        kind = "snippet" if widget.model in get_snippet_models() else "choice"
        return kind, model_key(widget.model)
    return None


def form_field_kind(form_field):
    """The kind of a Django form field, as the admin presents it."""
    from django import forms
    from wagtail.blocks.base import BlockField

    widget = form_field.widget
    if isinstance(form_field, BlockField):
        return "blocks"
    if getattr(widget, "features", None) is not None and (
        type(widget).__name__.endswith("RichTextArea") or hasattr(widget, "converter")
    ):
        return "richText"
    chooser = chooser_kind(widget)
    if chooser:
        return chooser[0]
    try:
        from taggit.forms import TagField

        if isinstance(form_field, TagField):
            return "tags"
    except ImportError:
        pass
    checks = [
        ((forms.BooleanField, forms.NullBooleanField), "boolean"),
        ((forms.DateTimeField, forms.SplitDateTimeField), "datetime"),
        (forms.DateField, "date"),
        (forms.TimeField, "time"),
        ((forms.FloatField, forms.DecimalField), "number"),
        (forms.IntegerField, "integer"),
        ((forms.MultipleChoiceField, forms.ModelMultipleChoiceField), "choice"),
        ((forms.ModelChoiceField, forms.ChoiceField), "choice"),
        (forms.EmailField, "email"),
        (forms.URLField, "url"),
        (forms.SlugField, "slug"),
        (forms.JSONField, "json"),
        (forms.FileField, "file"),
    ]
    for classes, kind in checks:
        if isinstance(form_field, classes):
            return kind
    if isinstance(widget, forms.Textarea):
        return "textarea"
    if isinstance(form_field, forms.CharField):
        return "text"
    return type(form_field).__name__.removesuffix("Field").lower() or "text"


def max_length_of(form_field):
    """The fewest characters a form field takes, or None: its own max_length, a
    MaxLengthValidator the form added (wagtail-astro-starter's HeadlessPageForm limits the
    search description that way, from 0.3.0), or the maxlength its widget gives the browser."""
    from django.core.validators import MaxLengthValidator

    limits = []
    if isinstance(getattr(form_field, "max_length", None), int):
        limits.append(form_field.max_length)
    for validator in getattr(form_field, "validators", []):
        if isinstance(validator, MaxLengthValidator) and isinstance(validator.limit_value, int):
            limits.append(validator.limit_value)
    attr = getattr(getattr(form_field, "widget", None), "attrs", {}).get("maxlength")
    if attr is not None and str(attr).strip().isdigit():
        limits.append(int(str(attr).strip()))
    return min(limits) if limits else None


def rich_text_features(form_field, model_field):
    features = getattr(form_field.widget, "features", None)
    if features is None:
        features = getattr(model_field, "features", None)
    if features is None:
        from wagtail.rich_text import features as registry

        features = registry.get_default_features()
    return [str(f) for f in features]


# --- blocks --------------------------------------------------------------------------------


class Blocks:
    """Every block an editor can add to a StreamField, keyed by its name.

    The same name used for different blocks in different places gets a numbered key
    (link, link_2…); `usedIn` says where each is offered.
    """

    def __init__(self):
        self.types = {}

    def register(self, name, block, where):
        description = self.describe(block)
        key, n = name, 1
        while key in self.types and self.types[key]["definition"] != description:
            n += 1
            key = f"{name}_{n}"
        entry = self.types.setdefault(key, {"definition": description, "usedIn": []})
        if where and where not in entry["usedIn"]:
            entry["usedIn"].append(where)
        return key

    def field(self, name, block, where):
        return {"name": name, **self.describe(block, where=f"{where}.{name}" if where else name)}

    def describe(self, block, where=None):
        """A block as a Field without its name: label, kind and what goes with the kind."""
        from wagtail import blocks
        from wagtail.documents.blocks import DocumentChooserBlock
        from wagtail.embeds.blocks import EmbedBlock
        from wagtail.images.blocks import ImageChooserBlock
        from wagtail.snippets.blocks import SnippetChooserBlock

        try:
            from wagtail.images.blocks import ImageBlock
        except ImportError:
            ImageBlock = ()
        table_blocks = []
        try:
            from wagtail.contrib.table_block.blocks import TableBlock

            table_blocks.append(TableBlock)
        except ImportError:
            pass
        try:
            from wagtail.contrib.typed_table_block.blocks import TypedTableBlock

            table_blocks.append(TypedTableBlock)
        except ImportError:
            pass

        meta = block.meta
        field = getattr(block, "field", None) if isinstance(block, blocks.FieldBlock) else None
        out = {"label": text(block.label), "kind": None, "required": bool(block.required)}
        help_text = text(getattr(meta, "help_text", None) or getattr(field, "help_text", None))
        if help_text:
            out["helpText"] = help_text
        description = text(getattr(meta, "description", None))
        if description:
            out["description"] = description

        if ImageBlock and isinstance(block, ImageBlock):
            out["kind"] = "image"
            out["target"] = model_key(block.child_blocks["image"].target_model)
        elif isinstance(block, blocks.StaticBlock):
            out["kind"] = "static"
        elif isinstance(block, blocks.StreamBlock):
            out["kind"] = "blocks"
            out["blockTypes"] = [self.register(n, b, where) for n, b in block.child_blocks.items()]
            self.counts(meta, out)
        elif isinstance(block, blocks.ListBlock):
            out["kind"] = "rows"
            child = block.child_block
            if isinstance(child, blocks.StructBlock) and not (
                ImageBlock and isinstance(child, ImageBlock)
            ):
                out["fields"] = [self.field(n, b, where) for n, b in child.child_blocks.items()]
            else:
                out["fields"] = [self.field("item", child, where)]
            self.counts(meta, out)
        elif isinstance(block, blocks.StructBlock):
            out["kind"] = "struct"
            out["fields"] = [self.field(n, b, where) for n, b in block.child_blocks.items()]
        elif table_blocks and isinstance(block, tuple(table_blocks)):
            out["kind"] = "table"
        elif isinstance(block, blocks.RichTextBlock):
            out["kind"] = "richText"
            out["features"] = rich_text_features(field, None) if field else []
        elif isinstance(block, ImageChooserBlock):
            out["kind"] = "image"
            out["target"] = model_key(block.target_model)
        elif isinstance(block, DocumentChooserBlock):
            out["kind"] = "document"
            out["target"] = model_key(block.target_model)
        elif isinstance(block, blocks.PageChooserBlock):
            out["kind"] = "page"
            targets = [model_key(m) for m in block.target_models] or ["wagtailcore.Page"]
            out["target"] = targets[0] if len(targets) == 1 else targets
        elif isinstance(block, SnippetChooserBlock):
            out["kind"] = "snippet"
            out["target"] = model_key(block.target_model)
        elif isinstance(block, EmbedBlock):
            out["kind"] = "embed"
        elif isinstance(block, blocks.MultipleChoiceBlock):
            out["kind"] = "choice"
            out["multiple"] = True
            out["options"] = choices_of(field.choices)
        elif isinstance(block, blocks.ChoiceBlock):
            out["kind"] = "choice"
            out["options"] = choices_of(field.choices)
        elif isinstance(block, blocks.RawHTMLBlock | blocks.BlockQuoteBlock | blocks.TextBlock):
            out["kind"] = "textarea"
        elif field is not None:
            out["kind"] = form_field_kind(field)
        else:
            out["kind"] = type(block).__name__.removesuffix("Block").lower() or "block"

        limit = max_length_of(field) if field is not None else None
        if limit:
            out["maxLength"] = limit
        default = scalar(getattr(meta, "default", None))
        if default is not None and out["kind"] not in ("blocks", "rows", "struct"):
            out["default"] = default
        if out["kind"] == "rows" and out.get("minItems"):
            out["required"] = True
        return out

    @staticmethod
    def counts(meta, out):
        if getattr(meta, "min_num", None):
            out["minItems"] = meta.min_num
        if getattr(meta, "max_num", None) is not None:
            out["maxItems"] = meta.max_num

    def export(self):
        return {
            key: {**entry["definition"], "usedIn": entry["usedIn"]}
            for key, entry in self.types.items()
        }


# --- edit forms ----------------------------------------------------------------------------


class Forms:
    """Turns an edit handler, bound the way the admin binds it, into tabs of fields."""

    def __init__(self, blocks):
        self.blocks = blocks
        self.user, self.request = editor()

    def tabs(self, edit_handler, instance, form_kwargs, owner):
        from wagtail.admin.panels import TabbedInterface

        form_class = edit_handler.get_form_class()
        form = form_class(instance=instance, for_user=self.user, **form_kwargs)
        bound = edit_handler.get_bound_panel(instance=instance, request=self.request, form=form)
        if isinstance(edit_handler, TabbedInterface):
            return [self.tab(child, owner) for child in bound.children if child.is_shown()]
        return [self.tab(bound, owner, heading=None)]

    def tab(self, bound, owner, heading=""):
        tab = {
            "heading": text(bound.heading) if heading == "" else heading,
            "fields": [],
            "panels": [],
        }
        if heading == "" and not bound.show_panel_furniture():
            # Wagtail shows no such tab: its panels appear elsewhere (the publishing schedule
            # dialog of the status panel, the comments side panel)
            tab["hidden"] = True
        self.walk(bound, tab, owner, group=None)
        if not tab["panels"]:
            del tab["panels"]
        return tab

    def walk(self, bound, into, owner, group, skip_heading=None):
        from django.utils.translation import gettext
        from wagtail.admin.panels import (
            FieldPanel,
            HelpPanel,
            InlinePanel,
            MultiFieldPanel,
            PanelGroup,
            PublishingPanel,
        )

        for child in bound.children:
            panel = child.panel
            if isinstance(panel, InlinePanel):
                into["fields"].append(self.inline(child, owner, group))
            elif isinstance(panel, FieldPanel):
                field = self.field(child, owner, group)
                if field:
                    into["fields"].append(field)
            elif isinstance(panel, PanelGroup):
                inner = group
                if isinstance(panel, PublishingPanel):
                    # shown in the editor's status panel, in this dialog
                    inner = gettext("Set publishing schedule")
                elif (
                    isinstance(panel, MultiFieldPanel)
                    and text(child.heading)
                    and text(child.heading) != skip_heading
                ):
                    inner = text(child.heading)
                self.walk(child, into, owner, inner)
            else:
                from wagtail.contrib.forms.panels import FormSubmissionsPanel

                if not (child.is_shown() or isinstance(panel, FormSubmissionsPanel)):
                    continue
                extra = {"type": type(panel).__name__}
                if text(getattr(child, "heading", "")):
                    extra["heading"] = text(child.heading)
                if group:
                    extra["group"] = group
                if isinstance(panel, HelpPanel) and text(panel.content):
                    extra["text"] = text(panel.content)
                into.setdefault("panels", []).append(extra)

    def field(self, bound, owner, group):
        from wagtail.fields import RichTextField

        panel = bound.panel
        bound_field = bound.bound_field
        if bound_field is None and not bound.read_only:
            return None  # not in the form: nobody sees it
        name = panel.field_name
        try:
            model_field = panel.model._meta.get_field(name)
        except Exception:
            model_field = None
        out = {"name": name, "label": text(bound.heading)}
        if bound_field is None:
            out.update(kind="text", required=False, readOnly=True)
        else:
            form_field = bound_field.field
            kind = form_field_kind(form_field)
            if isinstance(model_field, RichTextField):
                kind = "richText"
            out["kind"] = kind
            out["required"] = bool(bound.is_required())
            if kind == "blocks":
                stream = form_field.block
                out["blockTypes"] = [
                    self.blocks.register(n, b, f"{owner}.{name}")
                    for n, b in stream.child_blocks.items()
                ]
                Blocks.counts(stream.meta, out)
            elif kind == "richText":
                out["features"] = rich_text_features(form_field, model_field)
            chooser = chooser_kind(form_field.widget)
            if chooser:
                out["target"] = chooser[1]
            elif kind == "choice":
                related = getattr(form_field, "queryset", None)
                if related is not None:
                    # the choices are content: name the model instead
                    out["target"] = model_key(related.model)
                else:
                    out["options"] = choices_of(form_field.choices)
            if kind == "choice" and getattr(form_field.widget, "allow_multiple_selected", False):
                out["multiple"] = True
            limit = max_length_of(form_field)
            if limit:
                out["maxLength"] = limit
        help_text = text(bound.help_text)
        if help_text:
            out["helpText"] = help_text
        if model_field is not None and getattr(model_field, "has_default", lambda: False)():
            default = model_field.default
            if not callable(default):
                default = scalar(default)
                if default is not None and out["kind"] not in ("blocks", "richText"):
                    out["default"] = default
        if group:
            out["group"] = group
        if panel.permission:
            out["permission"] = panel.permission
        if panel.read_only:
            out["readOnly"] = True
        return out

    def inline(self, bound, owner, group):
        panel = bound.panel
        label = text(bound.label) or text(panel.heading)
        out = {
            "name": panel.relation_name,
            "label": label,
            "kind": "rows",
            "required": bool(panel.min_num),
        }
        if panel.min_num:
            out["minItems"] = panel.min_num
        if panel.max_num is not None:
            out["maxItems"] = panel.max_num
        if text(panel.help_text):
            out["helpText"] = text(panel.help_text)
        rows = {"fields": []}
        child = bound.empty_child
        # Wagtail wraps each row's panels in a group headed with the row label: skip that heading
        self.walk(child, rows, f"{owner}.{panel.relation_name}", None, skip_heading=label)
        out["fields"] = rows["fields"]
        if group:
            out["group"] = group
        return out


# --- the site's parts ----------------------------------------------------------------------


def supports(model):
    from wagtail.models import (
        DraftStateMixin,
        LockableMixin,
        PreviewableMixin,
        RevisionMixin,
        TranslatableMixin,
        WorkflowMixin,
    )

    pairs = [
        (DraftStateMixin, "drafts"),
        (RevisionMixin, "revisions"),
        (LockableMixin, "locking"),
        (WorkflowMixin, "workflows"),
        (PreviewableMixin, "preview"),
        (TranslatableMixin, "translations"),
    ]
    return [name for mixin, name in pairs if issubclass(model, mixin)]


def capfirst(value):
    from django.utils.text import capfirst as cap

    return text(cap(value))


def page_types(forms, errors):
    from wagtail.contrib.forms.models import FormMixin
    from wagtail.models import Page, get_page_models

    out = {}
    for model in get_page_models():
        if model is Page:
            continue
        key = model_key(model)
        entry = {
            "label": capfirst(model._meta.verbose_name),
            "labelPlural": capfirst(model._meta.verbose_name_plural),
            "description": text(model.get_page_description())
            if hasattr(model, "get_page_description")
            else "",
            "parents": [model_key(m) for m in model.allowed_parent_page_models()],
            "children": [model_key(m) for m in model.creatable_subpage_models()],
            "creatable": bool(model.is_creatable),
            "maxCount": model.max_count,
            "form": issubclass(model, FormMixin),
            "tabs": [],
        }
        if getattr(model, "max_count_per_parent", None) is not None:
            entry["maxCountPerParent"] = model.max_count_per_parent
        try:
            entry["tabs"] = forms.tabs(
                model.get_edit_handler(), model(), {"parent_page": None}, f"page:{key}"
            )
        except Exception as error:  # one odd page type must not hide the rest
            errors.append(f"page type {key}: {type(error).__name__}: {error}")
        out[key] = entry
    return out


def snippets(forms, errors, menu_paths):
    from django.urls import reverse
    from wagtail.admin.viewsets.base import ViewSet
    from wagtail.snippets.models import get_snippet_models

    snippets_menu = menu_paths.get(reverse("wagtailsnippets:index"), [None])[-1]
    out = {}
    for model in get_snippet_models():
        key = model_key(model)
        viewset = model.snippet_viewset
        sort_field = getattr(viewset, "sort_order_field", None)
        entry = {
            "label": capfirst(model._meta.verbose_name),
            "labelPlural": capfirst(model._meta.verbose_name_plural),
            "menuLabel": text(viewset.menu_label),
            "orderable": sort_field not in (None, ViewSet.UNDEFINED),
            "supports": supports(model),
            "tabs": [],
        }
        try:
            url = reverse(viewset.get_url_name("list"))
            entry["url"] = url
            if url in menu_paths:
                entry["menu"] = menu_paths[url]
            elif snippets_menu:
                # listed on the Snippets screen, under its plural name
                entry["menu"] = [snippets_menu, entry["labelPlural"]]
        except Exception:
            pass
        try:
            entry["tabs"] = forms.tabs(viewset.get_edit_handler(), model(), {}, f"snippet:{key}")
        except Exception as error:
            errors.append(f"snippet {key}: {type(error).__name__}: {error}")
        out[key] = entry
    return out


def settings_models(forms, errors, menu_paths):
    from django.urls import reverse
    from wagtail.contrib.settings.models import BaseSiteSetting
    from wagtail.contrib.settings.registry import registry
    from wagtail.contrib.settings.views import get_setting_edit_handler

    out = {}
    for model in registry:
        key = model_key(model)
        entry = {
            "label": capfirst(model._meta.verbose_name),
            "scope": "site" if issubclass(model, BaseSiteSetting) else "generic",
            "supports": supports(model),
            "tabs": [],
        }
        url = reverse("wagtailsettings:edit", args=[model._meta.app_label, model._meta.model_name])
        entry["url"] = url
        if url in menu_paths:
            entry["menu"] = menu_paths[url]
        try:
            entry["tabs"] = forms.tabs(
                get_setting_edit_handler(model), model(), {}, f"setting:{key}"
            )
        except Exception as error:
            errors.append(f"setting {key}: {type(error).__name__}: {error}")
        out[key] = entry
    return out


# --- the admin menu ------------------------------------------------------------------------


def origin_of(url):
    """Where an admin screen comes from: "wagtail", "setting:<app.Model>", "snippet:<app.Model>",
    "external", or the Python module of the site's (or a package's) own view."""
    from django.apps import apps
    from django.urls import Resolver404, resolve

    parts = urlsplit(url)
    if parts.scheme or parts.netloc:
        return "external"
    if not parts.path or parts.path == "#":
        return "wagtail"
    try:
        match = resolve(parts.path)
    except Resolver404:
        return "unknown"
    if match.view_name == "wagtailsettings:edit":
        model = apps.get_model(match.kwargs["app_name"], match.kwargs["model_name"])
        return f"setting:{model_key(model)}"
    if match.namespace.startswith("wagtailsnippets_"):
        return "snippet"
    view = getattr(match.func, "view_class", match.func)
    module = getattr(view, "__module__", "") or ""
    if module.startswith(("wagtail.", "django.")) or module == "wagtail":
        return "wagtail"
    return module


def admin_menu(request):
    """The admin's main menu as a superuser sees it, in the sidebar's order."""
    from wagtail.admin.menu import admin_menu as menu

    def items(source):
        out = []
        try:
            shown = source.menu_items_for_request(request)
        except Exception:
            return out
        for item in sorted(shown, key=lambda i: getattr(i, "order", 0)):
            entry = {"label": text(item.label), "name": item.name}
            if hasattr(item, "menu"):
                entry["children"] = items(item.menu)
            else:
                entry["url"] = str(item.url)
                entry["origin"] = origin_of(entry["url"])
            out.append(entry)
        return out

    return items(menu)


def menu_paths(menu, trail=()):
    """{url: ["Settings", "Navigation"]} for every leaf of the menu."""
    out = {}
    for entry in menu:
        path = [*trail, entry["label"]]
        if "children" in entry:
            out.update(menu_paths(entry["children"], path))
        elif entry.get("url"):
            out[entry["url"]] = path
    return out


def starter_screens(menu):
    """Labels of menu entries that come from outside Wagtail and aren't snippet listings."""
    out = []
    for entry in menu:
        if "children" in entry:
            out.extend(starter_screens(entry["children"]))
        elif entry["origin"] not in ("wagtail", "snippet", "external", "unknown"):
            out.append(entry["label"])
    return out


# --- profile facts -------------------------------------------------------------------------


def versions():
    import django
    import wagtail
    from django.conf import settings

    starter = None
    for folder in (Path(getattr(settings, "BASE_DIR", "") or "."), Path.cwd()):
        file = folder / "pyproject.toml"
        if file.is_file():
            with file.open("rb") as f:
                starter = tomllib.load(f).get("project", {}).get("version")
            break
    packages = {}
    for dist in metadata.distributions():
        name = (dist.metadata["Name"] or "").lower()
        if name.startswith("wagtail") and name != "wagtail":
            packages[name] = dist.version
    return {
        "wagtail": wagtail.__version__,
        "django": django.get_version(),
        "python": platform.python_version(),
        "starter": starter,
        "packages": dict(sorted(packages.items())),
    }


def groups():
    from django.contrib.auth.models import Group
    from wagtail.models import GroupCollectionPermission, GroupPagePermission

    out = []
    for group in Group.objects.order_by("name"):
        permissions = list(group.permissions.select_related("content_type"))
        pages = {}
        for gpp in GroupPagePermission.objects.filter(group=group).select_related(
            "page", "permission"
        ):
            where = "Root" if gpp.page.depth == 1 else gpp.page.title
            pages.setdefault(where, []).append(gpp.permission.codename.removesuffix("_page"))
        collections = {}
        for gcp in GroupCollectionPermission.objects.filter(group=group).select_related(
            "collection", "permission"
        ):
            where = "Root" if gcp.collection.depth == 1 else gcp.collection.name
            collections.setdefault(where, []).append(gcp.permission.codename)
        out.append(
            {
                "name": group.name,
                "adminAccess": any(
                    p.content_type.app_label == "wagtailadmin" and p.codename == "access_admin"
                    for p in permissions
                ),
                "permissions": sorted(text(p.name) for p in permissions),
                "pagePermissions": [
                    {"page": k, "permissions": sorted(v)} for k, v in pages.items()
                ],
                "collectionPermissions": [
                    {"collection": k, "permissions": sorted(v)} for k, v in collections.items()
                ],
            }
        )
    return out


def workflows():
    from wagtail.models import Workflow

    return [
        {"name": w.name, "tasks": [text(t.name) for t in w.tasks.all()]}
        for w in Workflow.objects.filter(active=True).order_by("name")
    ]


def site_facts():
    from django.apps import apps
    from django.conf import settings
    from wagtail.models import Site

    default = Site.objects.filter(is_default_site=True).first() or Site.objects.first()
    staging = None
    if apps.is_installed("wagtail_headless_seo"):
        from wagtail_headless_seo.models.settings import SiteStatus, SiteStatusSettings

        # read the row, never for_site(): that would create it
        status = (
            SiteStatusSettings.objects.filter(site=default).values_list("status", flat=True).first()
        )
        staging = status != SiteStatus.LIVE
    redirects = None
    if apps.is_installed("wagtail.contrib.redirects"):
        from wagtail.contrib.redirects.models import Redirect

        redirects = Redirect.objects.count()
    return {
        "name": (default.site_name if default else "")
        or getattr(settings, "WAGTAIL_SITE_NAME", ""),
        "adminName": getattr(settings, "WAGTAIL_SITE_NAME", ""),
        "sites": Site.objects.count(),
        "staging": staging,
        "redirects": redirects,
    }


def config_facts():
    from django.apps import apps
    from django.conf import settings
    from wagtail.images.fields import get_allowed_image_extensions

    i18n = bool(getattr(settings, "WAGTAIL_I18N_ENABLED", False))
    content_languages = None
    if i18n:
        from wagtail.coreutils import get_content_languages, get_supported_content_language_variant

        content_languages = {
            "default": get_supported_content_language_variant(settings.LANGUAGE_CODE),
            "all": list(get_content_languages().keys()),
        }
    permitted = getattr(settings, "WAGTAILADMIN_PERMITTED_LANGUAGES", None)
    names = [
        "wagtail.contrib.forms",
        "wagtail.contrib.redirects",
        "wagtail.contrib.search_promotions",
        "wagtail.contrib.settings",
        "wagtail.documents",
        "wagtail.locales",
        "wagtail.contrib.simple_translation",
        "wagtail_localize",
        "wagtail_headless_preview",
        "wagtail_headless_seo",
        "headless",
    ]
    return {
        "apps": [name for name in names if apps.is_installed(name)],
        "workflowsEnabled": bool(getattr(settings, "WAGTAIL_WORKFLOW_ENABLED", True)),
        "commentsEnabled": bool(getattr(settings, "WAGTAILADMIN_COMMENTS_ENABLED", True)),
        "passwordReset": bool(getattr(settings, "WAGTAIL_PASSWORD_RESET_ENABLED", True)),
        "languages": content_languages,
        "adminLanguages": [code for code, _ in permitted] if permitted else None,
        # wagtail-astro-starter 0.3.0 and later; HeadlessPageForm applies it to the field
        "searchDescriptionMaxLength": getattr(settings, "SEARCH_DESCRIPTION_MAX_LENGTH", None),
        "uploads": {
            "imageMaxBytes": getattr(settings, "WAGTAILIMAGES_MAX_UPLOAD_SIZE", 10 * 1024 * 1024),
            "imageMaxPixels": getattr(settings, "WAGTAILIMAGES_MAX_IMAGE_PIXELS", 128_000_000),
            "imageMaxSide": getattr(settings, "IMAGE_UPLOAD_MAX_SIDE", None),
            "imageResizeTool": getattr(settings, "IMAGE_RESIZE_TOOL_URL", None) or None,
            "documentMaxBytes": getattr(settings, "WAGTAILDOCS_MAX_UPLOAD_SIZE", None),
            "imageFormats": list(get_allowed_image_extensions()),
            "documentFormats": getattr(settings, "WAGTAILDOCS_EXTENSIONS", None),
        },
    }


def discover():
    _, request = editor()
    menu = admin_menu(request)
    paths = menu_paths(menu)
    blocks = Blocks()
    forms = Forms(blocks)
    errors = []
    result = {
        "versions": versions(),
        "site": site_facts(),
        "config": config_facts(),
        "pageTypes": page_types(forms, errors),
        "snippets": snippets(forms, errors, paths),
        "settings": settings_models(forms, errors, paths),
        "blockTypes": blocks.export(),
        "groups": groups(),
        "workflows": workflows(),
        "adminMenu": menu,
        "starterScreens": starter_screens(menu),
        "errors": errors,
    }
    return result


def ids():
    """Where admin-map finds an edit screen for each page type and snippet."""
    from wagtail.documents import get_document_model
    from wagtail.images import get_image_model
    from wagtail.models import Page, get_page_models
    from wagtail.snippets.models import get_snippet_models

    pages = {}
    for model in get_page_models():
        if model is Page:
            continue
        page = model.objects.order_by("path").values_list("pk", flat=True).first()
        if page is not None:
            pages[model_key(model)] = {"edit": page}
            continue
        parents = [m for m in model.allowed_parent_page_models() if m is not Page]
        parent = None
        for parent_model in parents:
            parent = parent_model.objects.order_by("path").values_list("pk", flat=True).first()
            if parent is not None:
                break
        if parent is None and Page in model.allowed_parent_page_models():
            parent = Page.objects.filter(depth=1).values_list("pk", flat=True).first()
        if parent is not None:
            pages[model_key(model)] = {
                "add": [model._meta.app_label, model._meta.model_name, parent]
            }
    snippet_ids = {}
    for model in get_snippet_models():
        pk = model.objects.values_list("pk", flat=True).first()
        if pk is not None:
            snippet_ids[model_key(model)] = pk
    home = Page.objects.filter(depth=2).order_by("path").values_list("pk", flat=True).first()
    return {
        "pages": pages,
        "snippets": snippet_ids,
        "home": home,
        "image": get_image_model().objects.order_by("pk").values_list("pk", flat=True).first(),
        "document": get_document_model()
        .objects.order_by("pk")
        .values_list("pk", flat=True)
        .first(),
    }


def main(argv):
    setup_django()
    mode = argv[0] if argv else "discover"
    if mode not in ("discover", "ids"):
        print(f"Unknown mode {mode!r}: use discover or ids.", file=sys.stderr)
        return 2
    result = discover() if mode == "discover" else ids()
    print(BEGIN)
    print(json.dumps(result, ensure_ascii=False, default=str))
    print(END)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
