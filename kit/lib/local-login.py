"""Creates (or updates) the local copy's admin user: a superuser with the made-up
email address and random password the kit keeps in .local-site/login.json.

Usage (through runDjangoScript): local-login.py <email> <password>

The starter's user model signs in with the email address. A site whose user
model still signs in with a username gets the username "admin".
"""

import sys

from django.contrib.auth import get_user_model

email, password = sys.argv[1], sys.argv[2]
User = get_user_model()
field = User.USERNAME_FIELD
login = email if field == "email" else "admin"

user = User._default_manager.filter(**{field: login}).first() or User(**{field: login})
if hasattr(user, "email"):
    user.email = email
# a made-up person: screenshots show the name in the sidebar, page history and lock notices
for name, value in (("first_name", "Alex"), ("last_name", "Morgan")):
    if hasattr(user, name) and not getattr(user, name):
        setattr(user, name, value)
user.is_active = True
user.is_staff = True
user.is_superuser = True
user.set_password(password)
user.save()

kit_json({"field": field, "login": login})  # noqa: F821 (defined by the kit's bootstrap)
