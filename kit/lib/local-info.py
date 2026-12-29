"""What the local copy's backend runs on, and where it keeps its data.

Runs inside the local copy's backend with Django set up (runDjangoScript in
kit/lib/local-site.mjs). The kit checks the answer before it migrates or seeds
anything: the database must be a SQLite file and uploads must be plain files,
both inside the local copy, so a site whose local settings point elsewhere is
never written to.
"""

import platform

import django
from django.conf import settings

try:
    import wagtail

    wagtail_version = wagtail.__version__
except ImportError:
    wagtail_version = None

database = settings.DATABASES.get("default", {})
storages = getattr(settings, "STORAGES", {})

kit_json(  # noqa: F821 (defined by the kit's bootstrap)
    {
        "wagtail": wagtail_version,
        "django": django.get_version(),
        "python": platform.python_version(),
        "databaseEngine": database.get("ENGINE", ""),
        "databaseName": str(database.get("NAME", "")),
        "mediaRoot": str(settings.MEDIA_ROOT),
        "mediaStorage": storages.get("default", {}).get("BACKEND", ""),
        "debug": settings.DEBUG,
    }
)
