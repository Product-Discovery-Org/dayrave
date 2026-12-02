import re
import unittest
from datetime import datetime, timezone

from catalog_tool import collect
from discovery_sources import localbody_rows, meetup_rows, newsletter_notices, sitemap_entries


URL = "https://example.org/events/new-rave"
NOW = datetime.fromisoformat("2026-12-02T20:30:00+09:00")
SITE = {"id": "meetup", "url": "https://example.org/sitemap.xml", "pathPattern": "/events/[a-z-]+",
        "maxDetailPages": 1}
RAVE = re.compile("rave", re.I)


class DiscoverySourcesTest(unittest.TestCase):
    def test_sitemap_restricts_discovery_to_the_public_path(self):
        xml = f'''<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
          <url><loc>{URL}</loc><lastmod>2026-12-02</lastmod></url>
          <url><loc>https://another.example/events/new-rave</loc></url>
          <url><loc>https://example.org/events/new-rave/apply</loc></url>
        </urlset>'''.encode()
        self.assertEqual(sitemap_entries(SITE, lambda *_: xml), {URL: "2026-12-02"})

    def test_meetup_state_keeps_candidates_without_refetching(self):
        html = b'<meta property="og:title" content="Morning Rave | SMCC"><time dateTime="2026-12-07T00:00:00Z">'
        entries = {URL: "2026-12-02"}
        events, state, errors, fetched = meetup_rows(SITE, entries, {}, lambda *_: html, RAVE.search)
        self.assertEqual((fetched, errors), (1, []))
        self.assertEqual(events[0]["title"], "Morning Rave")
        cached_events, _, _, fetched = meetup_rows(SITE, entries, state, lambda *_: self.fail("refetched"), RAVE.search)
        self.assertEqual((fetched, cached_events), (0, events))
        _, state, _, fetched = meetup_rows(SITE, {}, state, lambda *_: self.fail("refetched"), RAVE.search)
        self.assertEqual((fetched, state), (0, {}))

    def test_editorial_links_use_publish_date_window(self):
        recent = "https://example.org/p/recent"
        older = "https://example.org/p/older"
        entries = {recent: "2026-12-02", older: "2026-11-27"}
        self.assertEqual([entry["sourceUrl"] for entry in newsletter_notices(entries, "gstv", NOW, 72)], [recent])

    def test_weekly_listing_uses_public_day_and_time(self):
        html = '''<time datetime="2026-12-05"></time>
        <article class="ev-row"><a class="ev-title-link" href="/en/events/d4866a4a-30f4-40b7-bbad-bd0d2535da5e">
        <h3>Morning Rave</h3></a><p class="ev-meta">09:00 – 11:30 · Free</p></article>'''.encode()
        rows, scanned = localbody_rows(SITE, lambda *_: html, RAVE.search, NOW.tzinfo)
        self.assertEqual(scanned, 1)
        self.assertEqual(rows[0]["startsAt"], "2026-12-05T09:00:00+09:00")
        self.assertEqual(rows[0]["endsAt"], "2026-12-05T11:30:00+09:00")

    def test_new_events_outside_lookahead_do_not_become_candidates(self):
        observations = {"events": [
            {"title": "Morning Rave", "sourceUrl": URL, "startsAt": "2026-12-12T00:00:00Z"},
        ]}
        nearby = collect({"sources": []}, {"events": []}, NOW.astimezone(timezone.utc), observations, lookahead_days=10)
        outside = collect({"sources": []}, {"events": []}, NOW, observations, lookahead_days=9)
        self.assertEqual(len(nearby["candidates"]), 1)
        self.assertEqual(outside["candidates"], [])
