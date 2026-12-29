"""Loads the guide's sample content into the local copy's freshly migrated database.

Usage (through runDjangoScript): sample-load.py <content.json>

Migrations already made a little content: the starter's make a home page and a
site for it. The sample replaces that: every page below the root goes first
(and the sites, redirects and rows that belong to those pages with it), then the
rows of the sample's models that the sample doesn't have; then loaddata reads
the sample. Rows still needed by what migrations made (the root page's locale,
say) stay.

The deletes run without the site's delete signals: what those keep current
(the starter's snapshots, Wagtail's reference and search indexes) is rebuilt
after loading, and the starter's handlers expect a default site, which goes
with the home page.
"""

import json
import sys
from collections import defaultdict
from contextlib import contextmanager

from django.apps import apps
from django.core.management import call_command
from django.db import models, transaction
from django.db.models import ProtectedError, signals
from wagtail.models import Page


@contextmanager
def muted(*sent):
    """Signals sent inside reach no receiver."""
    saved = []
    for signal in sent:
        with signal.lock:
            saved.append((signal, signal.receivers))
            signal.receivers = []
            signal.sender_receivers_cache.clear()
    try:
        yield
    finally:
        for signal, receivers in saved:
            with signal.lock:
                signal.receivers = receivers
                signal.sender_receivers_cache.clear()


path = sys.argv[1]
with open(path, encoding="utf-8") as f:
    records = json.load(f)
pks = defaultdict(set)
for record in records:
    pks[record["model"]].add(record["pk"])

cleared = {}
with transaction.atomic(), muted(signals.pre_delete, signals.post_delete, signals.m2m_changed):
    # a plain queryset: treebeard's own delete would save the root page on the way
    pages = models.QuerySet(Page).filter(depth__gt=1)
    count = pages.count()
    if count:
        pages.delete()
        cleared["wagtailcore.page"] = count
    for name, keep in pks.items():
        model = apps.get_model(name)
        if issubclass(model, Page):
            continue
        stale = model._base_manager.exclude(pk__in=keep)
        count = stale.count()
        if not count:
            continue
        try:
            with transaction.atomic():
                stale.delete()
            cleared[name] = count
        except ProtectedError:
            pass

call_command("loaddata", path, verbosity=0)

kit_json({"objects": len(records), "cleared": cleared})  # noqa: F821 (defined by the kit's bootstrap)
