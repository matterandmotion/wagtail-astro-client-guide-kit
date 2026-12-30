"""An example of sample/local-data.py: made-up records the sample can't hold, added to
the LOCAL copy of the website after each fresh start.

Copy it to sample/local-data.py and change it. `npm run site` runs it once per fresh
database, inside the local copy's backend with Django set up (the website's own models
import as usual), right after the sample content is loaded. After changing it, run
`npm run site -- reset`.

People in sample data are always made up: Jane Example, jane@example.com,
+1 555 0100. What it prints shows in npm run site's output.

Write to the database directly, as below. Don't call the website's form handlers or
anything that sends email or calls an outside service: the local copy has no email or
outside settings, but a site's own code may still try.
"""

from django.contrib.auth import get_user_model
from wagtail.contrib.forms.models import FormMixin
from wagtail.models import Page

User = get_user_model()
# the local admin user: the kit makes it before this file runs (it signs in with admin@example.com)
admin = User.objects.filter(is_superuser=True).order_by("pk").first()

# A form submission on the first live form page, for screenshots of Forms in the admin.
# Its fields are the form's own; values for fields this doesn't know stay empty.
form_page = Page.objects.live().type(FormMixin).order_by("path").first()
if form_page:
    form_page = form_page.specific
    made_up = {
        "name": "Jane Example",
        "your_name": "Jane Example",
        "email": "jane@example.com",
        "phone": "+1 555 0100",
        "message": "Hello! Could you send me your opening hours?",
    }
    data = {
        field.clean_name: made_up.get(field.clean_name, "") for field in form_page.get_form_fields()
    }
    form_page.get_submission_class().objects.create(page=form_page, form_data=data)
    print(f"a form submission on {form_page.title}")

# A draft change on a live page, for screenshots of drafts: saved as a new revision,
# not published, so the website still shows the live version.
# page = Page.objects.live().filter(depth=3).order_by("path").first()
# if page:
#     page = page.specific
#     page.title = f"{page.title} (draft)"
#     page.save_revision(user=admin)
#     print(f"a draft change on {page.url_path}")

# An owner for the sample's pages, which have none: the page's Info panel then names the
# local admin user.
# if admin:
#     Page.objects.filter(depth__gt=1, owner__isnull=True).update(owner=admin)

# The site's status (Settings > Site status): the kit has already set it live before this
# file runs, as the website is after launch, with no IndexNow key and no tracking IDs, so
# nothing leaves this machine (kit/lib/site-live.py). Leave both alone here: saving the
# status makes an IndexNow key and asks for a full rebuild, and a tracking ID makes the local
# website count visits in the client's analytics whenever it's opened in a browser.

# A group as the live site has it, when it isn't one the local copy already has (Wagtail
# makes Editors and Moderators): the sample never carries groups, so recreate the ones the
# developer describes. This one may use the admin, and add, change and publish pages
# under the home page. Users stay out: only made-up ones, as below.
# from django.contrib.auth.models import Group, Permission
# from wagtail.models import GroupPagePermission
# group, _ = Group.objects.get_or_create(name="Marketing")
# group.permissions.add(
#     Permission.objects.get(content_type__app_label="wagtailadmin", codename="access_admin")
# )
# home = Page.objects.filter(depth=2).order_by("path").first()
# for codename in ("add_page", "change_page", "publish_page"):
#     perm = Permission.objects.get(content_type__app_label="wagtailcore", codename=codename)
#     GroupPagePermission.objects.get_or_create(group=group, page=home, permission=perm)

# A made-up editor, for screenshots of Users and Groups (never a real person's name).
# from django.contrib.auth.models import Group
# editor, _ = User.objects.get_or_create(
#     email="sam@example.com", defaults={"first_name": "Sam", "last_name": "Example"}
# )
# editor.groups.add(Group.objects.get(name="Editors"))
