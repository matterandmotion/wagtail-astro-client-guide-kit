"""Where `kit shots` goes in the local copy's Wagtail admin.

Runs inside the local copy's backend with Django set up (runDjangoScript in
kit/lib/local-site.mjs). sys.argv[1] is a JSON object:

    {"user": "<the local admin's email>", "targets": [<target>, ...]}

A target names an admin screen the way shot lists do:

    {"page": "/about/" or 12}                 the page's editor
    {"pageType": "pages.ArticlePage"}         the editor of the first page of that type
    {"add": "pages.ArticlePage", "parent": "/journal/" or 5 or null}
    {"snippet": "pages.Person", "id": 3 or "first"}
    {"setting": "site_settings.FooterSettings"}
    {"list": "pages" | "images" | "documents" | "forms" | "<app.Model>", "at": page or null}
    {"preview": "/about/" or 12}              the page's editor, and its preview's address

and gets back {"url": "/admin/…"} (plus "preview" and "mode" for a preview), or
{"error": "…"}. URLs come from Wagtail's own URL names, so they follow the site's
admin path.

The local admin is also marked as having seen the admin menu's notices (Help ›
"What's new in Wagtail"), as the website's editors have, so the menu shows no
badge for them.
"""

import json
import sys

from django.apps import apps
from django.conf import settings
from django.contrib.admin.utils import quote
from django.contrib.auth import get_user_model
from django.templatetags.static import static
from django.urls import NoReverseMatch, reverse
from wagtail.admin.menu import DismissibleMenuItemMixin, SubmenuMenuItem, admin_menu
from wagtail.models import Page, Site
from wagtail.users.models import UserProfile


class Problem(Exception):
    pass


def model_of(key, what):
    if not isinstance(key, str) or key.count(".") != 1:
        raise Problem(f'{what} "{key}" should be written app.Model, e.g. "pages.ArticlePage"')
    try:
        return apps.get_model(key)
    except LookupError:
        raise Problem(f'no model "{key}" in this website') from None


def find_page(ref):
    """A page by its id, or by its address on the website ("/about/")."""
    if isinstance(ref, int) or (isinstance(ref, str) and ref.isdigit()):
        page = Page.objects.filter(pk=int(ref)).first()
        if page is None:
            raise Problem(f"no page with id {ref}")
        return page.specific
    if not isinstance(ref, str) or not ref.startswith("/"):
        raise Problem(f'a page is its address on the website, such as "/about/", or its id, not {ref!r}')
    path = ref.split("?")[0].split("#")[0].strip("/")
    for site in Site.objects.select_related("root_page").order_by("-is_default_site", "pk"):
        url_path = site.root_page.url_path + (f"{path}/" if path else "")
        page = Page.objects.filter(url_path=url_path).first()
        if page is not None:
            return page.specific
    raise Problem(f'no page at "{ref}" on the website')


def page_model(key):
    model = model_of(key, "the page type")
    if not issubclass(model, Page):
        raise Problem(f'"{key}" is not a page type')
    return model


def first_of(queryset):
    return (queryset if queryset.ordered else queryset.order_by("pk")).first()


def snippet_viewset(model, key):
    viewset = getattr(model, "snippet_viewset", None)
    if viewset is None:
        raise Problem(f'"{key}" is not a snippet')
    return viewset


def resolve(target):
    if "preview" in target:
        page = find_page(target["preview"])
        return {
            "url": reverse("wagtailadmin_pages:edit", args=[page.pk]),
            "preview": reverse("wagtailadmin_pages:preview_on_edit", args=[page.pk]),
            "mode": page.default_preview_mode,
        }
    if "page" in target:
        return {"url": reverse("wagtailadmin_pages:edit", args=[find_page(target["page"]).pk])}
    if "pageType" in target:
        model = page_model(target["pageType"])
        page = model.objects.order_by("path").first()
        if page is None:
            raise Problem(f'there is no {model._meta.verbose_name} yet: use add: "{target["pageType"]}" for the new page form')
        return {"url": reverse("wagtailadmin_pages:edit", args=[page.pk])}
    if "add" in target:
        model = page_model(target["add"])
        name = model._meta.verbose_name
        if target.get("parent") is not None:
            parent = find_page(target["parent"])
            if not model.can_create_at(parent):
                raise Problem(f'a {name} can\'t be added under "{parent.title}"')
        else:
            parent = next((p for p in Page.objects.order_by("path").specific() if model.can_create_at(p)), None)
            if parent is None:
                raise Problem(f"no page can take a new {name} (it may allow only one, and have it)")
        meta = model._meta
        return {"url": reverse("wagtailadmin_pages:add", args=[meta.app_label, meta.model_name, parent.pk])}
    if "snippet" in target:
        model = model_of(target["snippet"], "the snippet")
        viewset = snippet_viewset(model, target["snippet"])
        ref = target.get("id", "first")
        item = first_of(model._default_manager.all()) if ref == "first" else model._default_manager.filter(pk=ref).first()
        if item is None:
            raise Problem(f"no {model._meta.verbose_name} {'yet' if ref == 'first' else f'with id {ref}'}")
        return {"url": reverse(viewset.get_url_name("edit"), args=[quote(item.pk)])}
    if "setting" in target:
        from wagtail.contrib.settings.registry import registry

        model = model_of(target["setting"], "the setting")
        if model not in registry:
            raise Problem(f'"{target["setting"]}" is not a settings form')
        return {"url": reverse("wagtailsettings:edit", args=[model._meta.app_label, model._meta.model_name])}
    if "list" in target:
        what, at = target["list"], target.get("at")
        if what == "pages":
            if at is None:
                return {"url": reverse("wagtailadmin_explore_root")}
            return {"url": reverse("wagtailadmin_explore", args=[find_page(at).pk])}
        if what in ("images", "documents") and at is None:
            return {"url": reverse("wagtailimages:index" if what == "images" else "wagtaildocs:index")}
        if what == "forms":
            if at is None:
                return {"url": reverse("wagtailforms:index")}
            from wagtail.contrib.forms.models import FormMixin

            page = find_page(at)
            if not isinstance(page, FormMixin):
                raise Problem(f'"{page.title}" is not a form page, so it has no submissions')
            return {"url": reverse("wagtailforms:list_submissions", args=[page.pk])}
        if at is not None:
            raise Problem(f'list ["{what}", …] takes a page only for "pages" and "forms"')
        if isinstance(what, str) and "." in what:
            model = model_of(what, "the snippet")
            return {"url": reverse(snippet_viewset(model, what).get_url_name("list"))}
        raise Problem(f'list is "pages", "images", "documents", "forms" or a snippet such as "pages.Person", not {what!r}')
    raise Problem(f"nothing to go to in {json.dumps(target)}")


def seen_notices(user):
    """Marks the admin menu's dismissible notices as seen, as the browser does when they're opened."""
    names = []

    def walk(items):
        for item in items:
            if isinstance(item, DismissibleMenuItemMixin):
                names.append(item.name)
            if isinstance(item, SubmenuMenuItem):
                walk(item.menu.registered_menu_items)

    walk(admin_menu.registered_menu_items)
    profile = UserProfile.get_for_user(user)
    unseen = {name: True for name in names if not profile.dismissibles.get(name)}
    if unseen:
        profile.dismissibles.update(unseen)
        profile.save(update_fields=["dismissibles"])
    return sorted(unseen)


def main(argv):
    request = json.loads(argv[1])
    User = get_user_model()
    user = User._default_manager.filter(email__iexact=request["user"]).first()
    if user is None:
        print(f"No user {request['user']} in the local copy: run npm run site -- reset", file=sys.stderr)
        return 1
    results = []
    for target in request.get("targets", []):
        try:
            results.append(resolve(target))
        except Problem as problem:
            results.append({"error": str(problem)})
        except NoReverseMatch as error:
            results.append({"error": f"this admin has no such screen ({error})"})
    time_zone = getattr(settings, "TIME_ZONE", None) if getattr(settings, "USE_TZ", False) else None
    kit_json(  # noqa: F821 (defined by the kit's bootstrap)
        {
            "signIn": getattr(user, User.USERNAME_FIELD),
            "admin": reverse("wagtailadmin_home"),
            "login": reverse("wagtailadmin_login"),
            "avatar": static("wagtailadmin/images/default-user-avatar.png"),
            "timeZone": time_zone,
            "noticesSeen": seen_notices(user),
            "targets": results,
        }
    )
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
