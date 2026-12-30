"""Sets the local copy's site live, as the website is after launch, so that nothing can leave
this machine because of it. Runs after the content, before sample/local-data.py.

Usage (through runDjangoScript): site-live.py [<the live website's address>]

Guides show the admin as the client uses it once the website is live: no Staging banner, and
the Go-live checklist and Settings > Site status in their live state. On sites with
wagtail-headless-seo, going live the usual way reaches outside: saving a live status makes an
IndexNow key and asks for a full rebuild, after which the site tells search engines about every
page. So:
- the status is written with update() and bulk_create(), never save(): no site_status_changed
  signal (no rebuild is asked for) and no IndexNow key. A key the sample brought is emptied;
  without one, wagtail-headless-seo never submits to IndexNow.
- the tracking IDs are emptied: a live website renders its trackers, so the local website
  opened in a browser would count visits in the client's analytics.
- the production URL is the live address given (site.url), else the one the content has. It
  only appears as text in the local website's pages; screenshots block requests to it.
The local copy has no deploy hook and no Cloudflare credentials either (safeEnv, backendEnv),
so its rebuilds end as Skipped, and IndexNow, which only follows a build Cloudflare reports as
succeeded, never runs.

A site without wagtail-headless-seo has no status, and nothing changes.
"""

import sys
from urllib.parse import urlsplit

from django.apps import apps
from django.core.exceptions import ValidationError

given = sys.argv[1] if len(sys.argv) > 1 else ""
result = {"live": False, "productionUrl": None, "trackingCleared": []}

if apps.is_installed("wagtail_headless_seo"):
    from wagtail.models import Site
    from wagtail_headless_seo import validators
    from wagtail_headless_seo.models.settings import SiteStatus, SiteStatusSettings

    # the production URL is an https origin: site.url may name a page, or not be https
    parts = urlsplit(given)
    origin = validators.normalize_production_url(f"{parts.scheme}://{parts.netloc}") if given else ""
    try:
        validators.validate_production_url(origin)
    except ValidationError:
        origin = ""

    for site in Site.objects.all():
        rows = SiteStatusSettings.objects.filter(site=site)
        stored = rows.values_list("production_url", flat=True).first()
        url = (origin if site.is_default_site else "") or stored or ""
        if stored is None:
            row = SiteStatusSettings(
                site=site, status=SiteStatus.LIVE, production_url=url, indexnow_key=""
            )
            SiteStatusSettings.objects.bulk_create([row])
        else:
            rows.update(status=SiteStatus.LIVE, production_url=url, indexnow_key="")
        if site.is_default_site:
            result["productionUrl"] = url or None
    result["live"] = True

    try:
        tracking = apps.get_model("site_settings", "TrackingSettings")
    except LookupError:
        tracking = None
    if tracking is not None:
        names = [
            name
            for name in ("ga4_measurement_id", "gtm_container_id", "meta_pixel_id")
            if any(field.name == name for field in tracking._meta.concrete_fields)
        ]
        if names:
            tracking.objects.update(**{name: "" for name in names})
        result["trackingCleared"] = names

kit_json(result)  # noqa: F821 (defined by the kit's bootstrap)
