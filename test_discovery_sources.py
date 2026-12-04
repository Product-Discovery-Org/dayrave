import json
import re
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError

from catalog_tool import ROOT, audit, collect, is_daytime_candidate, read_catalog, read_discovery_state
from discovery_sources import localbody_rows, meetup_rows, newsletter_notices, sitemap_entries


URL = "https://example.org/events/new-rave"
NOW = datetime.fromisoformat("2026-12-02T20:30:00+09:00")
SITE = {"id": "meetup", "url": "https://example.org/sitemap.xml", "pathPattern": "/events/[a-z-]+",
        "maxDetailPages": 1}
RAVE = re.compile("rave", re.I)
GARDEN_ID = "morning-garden-2026-12-13"
GARDEN_TINDER_URL = "https://events.tinder.com/ko/events/seoul/seoul/moring-garden-rave-41631545-54dc-4a4d-8e24-f5efdaf7834d/"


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
        events, state, errors, fetched = meetup_rows(SITE, entries, {}, lambda *_: html, RAVE)
        self.assertEqual((fetched, errors), (1, []))
        self.assertEqual(events[0]["title"], "Morning Rave")
        cached_events, _, _, fetched = meetup_rows(SITE, entries, state, lambda *_: self.fail("refetched"), RAVE)
        self.assertEqual((fetched, cached_events), (0, events))
        _, state, _, fetched = meetup_rows(SITE, {}, state, lambda *_: self.fail("refetched"), RAVE)
        self.assertEqual((fetched, state), (0, {}))

    def test_legacy_meetup_exclusions_are_reclassified_within_the_fetch_limit(self):
        second_url = "https://example.org/events/another-dj"
        sitemap = f"""<urlset>
          <url><loc>{URL}</loc><lastmod>2026-12-02</lastmod></url>
          <url><loc>{second_url}</loc><lastmod>2026-12-01</lastmod></url>
        </urlset>""".encode()
        source = {**SITE, "mode": "public-meetup-sitemap", "permission": "fixture",
                  "publicPage": SITE["url"]}

        def download(url, *_):
            if url == source["url"]:
                return sitemap
            return '<meta property="og:title" content="카페 DJ 세션"><time datetime="2026-12-07T09:00:00+09:00">'.encode()

        previous = {"meetup": {
            URL: {"lastmod": "2026-12-02", "event": None},
            second_url: {"lastmod": "2026-12-01", "event": None},
        }}
        options = {"policy": {"sources": [source]}, "catalog": {"events": []}, "now": NOW, "fetch_public": download}
        first = collect(**options, discovery_state=previous)
        self.assertEqual(first["errors"], [])
        self.assertEqual([row["sourceUrl"] for row in first["candidates"]], [URL])
        self.assertEqual(first["fetched"][0]["details_fetched"], 1)
        self.assertEqual(first["fetched"][0]["details_pending"], 1)

        second = collect(**options, discovery_state=first["discovery_state"])
        self.assertEqual({row["sourceUrl"] for row in second["candidates"]}, {URL, second_url})
        self.assertEqual(second["fetched"][0]["details_fetched"], 1)
        self.assertEqual(second["fetched"][0]["details_pending"], 0)

    def test_meetup_without_offset_is_not_cached_and_can_be_retried(self):
        entries = {URL: "2026-12-02"}
        html = b'<meta property="og:title" content="Morning Rave"><time datetime="2026-12-07T09:00:00">'
        events, state, errors, fetched = meetup_rows(SITE, entries, {}, lambda *_: html, RAVE)
        self.assertEqual((events, state, fetched), ([], {}, 1))
        self.assertIn("UTC offset", errors[0]["error"])

        corrected = html.replace(b'09:00:00"', b'09:00:00+09:00"')
        events, _, errors, fetched = meetup_rows(SITE, entries, state, lambda *_: corrected, RAVE)
        self.assertEqual((fetched, errors), (1, []))
        self.assertEqual(events[0]["startsAt"], "2026-12-07T09:00:00+09:00")

    def test_meetup_matcher_change_discards_stale_candidates_even_after_rate_limit(self):
        html = b'<meta property="og:title" content="Morning Rave"><time datetime="2026-12-07T09:00:00+09:00">'
        later = "https://example.org/events/later"
        entries = {URL: "2026-12-02", later: "2026-12-01"}
        _, old_state, _, _ = meetup_rows(SITE, entries, {}, lambda *_: html, RAVE)
        narrowed = re.compile("coffee", re.I)

        def rate_limited(url, *_):
            self.assertEqual(url, URL)
            raise HTTPError(url, 429, "Too Many Requests", None, None)

        events, state, errors, fetched = meetup_rows(SITE, entries, old_state, rate_limited, narrowed)
        self.assertEqual((events, state, fetched), ([], {}, 1))
        self.assertEqual(errors[0]["sourceUrl"], URL)
        self.assertIn("429", errors[0]["error"])
        events, state, errors, fetched = meetup_rows(SITE, entries, old_state, lambda *_: html, narrowed)
        self.assertEqual((events, errors, fetched), ([], [], 1))
        self.assertIsNone(state[URL]["event"])

        def resume(url, *_):
            self.assertEqual(url, later)
            return html

        _, state, errors, fetched = meetup_rows(SITE, entries, state, resume, narrowed)
        self.assertEqual((set(state), errors, fetched), ({URL, later}, [], 1))

    def test_editorial_links_use_publish_date_window(self):
        recent = "https://example.org/p/recent"
        older = "https://example.org/p/older"
        entries = {recent: "2026-12-02", older: "2026-11-27"}
        self.assertEqual([entry["sourceUrl"] for entry in newsletter_notices(entries, "gstv", NOW, 72)], [recent])

    def test_organizer_ticket_links_preserve_first_seen_and_detect_new_links(self):
        source = {"id": "organizer", "mode": "public-organizer-ticket-links",
                  "url": "https://organizer.example/links", "ticketHost": "tickets.example",
                  "ticketPathPattern": "/work/[a-z-]+", "permission": "public organizer page"}
        first, second = ("https://tickets.example/work/garden", "https://tickets.example/work/coffee")
        links = (f'<a href="{first}?utm_source=ig"><style>span {{color:red}}</style>'
                 '<span>Morning Garden Rave</span> Ticket</a>')
        ignored = '<a href="https://different.example/work/garden">Coffee Rave</a>'
        ignored += '<a href="https://tickets.example/work/radio">House radio</a>'
        options = {"policy": {"sources": [source]}, "catalog": {"events": []}, "notice_lookback_hours": 72}
        initial = collect(**options, now=NOW, fetch_public=lambda *_: (links + ignored).encode())
        self.assertEqual([lead["sourceUrl"] for lead in initial["discovery_leads"]], [first])
        self.assertEqual(initial["discovery_leads"][0]["title"], "Morning Garden Rave Ticket")
        self.assertEqual(initial["candidates"], [])

        gap = collect(**options, now=NOW + timedelta(hours=1), discovery_state=initial["discovery_state"],
                      fetch_public=lambda *_: ignored.encode())
        self.assertEqual(gap["discovery_leads"], [])
        self.assertEqual(gap["fetched"][0]["matched_rows"], 0)

        links += f'<a href="{second}">Coffee Rave</a>'
        review_time = NOW + timedelta(hours=73)
        replay = collect(**options, now=review_time, discovery_state=gap["discovery_state"],
                         fetch_public=lambda *_: (links + ignored).encode())
        self.assertEqual([lead["sourceUrl"] for lead in replay["discovery_leads"]], [second])
        self.assertEqual(replay["discovery_state"]["organizer"][first], NOW.isoformat())

    def test_discovery_state_rejects_unusable_source_entries(self):
        policy = {"sources": [
            {"id": "organizer", "mode": "public-organizer-ticket-links"},
            {"id": "meetup", "mode": "public-meetup-sitemap"},
        ]}
        with TemporaryDirectory() as directory:
            state_file = Path(directory) / "state.json"
            valid = {"organizer": {URL: NOW.isoformat()}, "meetup": {URL: {"lastmod": "", "event": None}}}
            state_file.write_text(json.dumps(valid), encoding="utf-8")
            self.assertEqual(read_discovery_state(state_file, policy), valid)
            for first_seen in ("invalid-first-seen", NOW.replace(tzinfo=None).isoformat(), {}):
                with self.subTest(first_seen=first_seen):
                    state_file.write_text(json.dumps({**valid, "organizer": {URL: first_seen}}), encoding="utf-8")
                    with self.assertRaisesRegex(ValueError, "organizer: invalid first-seen timestamp"):
                        read_discovery_state(state_file, policy)
            state_file.write_text(json.dumps({**valid, "meetup": {URL: {"lastmod": ""}}}), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "meetup: invalid cached meetup entry"):
                read_discovery_state(state_file, policy)
            cached = {"lastmod": "", "event": {"title": "Morning Rave", "startsAt": "2026-12-07T09:00:00",
                                                   "sourceUrl": URL}}
            state_file.write_text(json.dumps({**valid, "meetup": {URL: cached}}), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "meetup: invalid cached meetup start"):
                read_discovery_state(state_file, policy)

    def test_weekly_listing_uses_public_day_and_time(self):
        html = '''<time datetime="2026-12-05"></time>
        <article class="ev-row"><a class="ev-title-link" href="/en/events/d4866a4a-30f4-40b7-bbad-bd0d2535da5e">
        <h3>Morning Rave</h3></a><p class="ev-meta">09:00 – 11:30 · Free</p></article>'''.encode()
        rows, errors, scanned = localbody_rows(SITE, lambda *_: html, is_daytime_candidate, NOW.tzinfo)
        self.assertEqual(errors, [])
        self.assertEqual(scanned, 1)
        self.assertEqual(rows[0]["startsAt"], "2026-12-05T09:00:00+09:00")
        self.assertEqual(rows[0]["endsAt"], "2026-12-05T11:30:00+09:00")

    def test_weekly_listing_distinguishes_dj_programs_and_live_bands(self):
        rows = (
            ("Objktt presents: Dj Quien", "15:00"),
            ("DJ Set", "22:00"),
            ("Indie Band Live", "14:00"),
        )
        html = '<time datetime="2026-12-06"></time>' + "".join(
            f'<article class="ev-row"><a class="ev-title-link" href="/en/events/00000000-0000-0000-0000-{i:012d}">'
            f'{title}</a><p class="ev-meta">{clock}</p></article>'
            for i, (title, clock) in enumerate(rows)
        )
        candidates, errors, scanned = localbody_rows(SITE, lambda *_: html.encode(), is_daytime_candidate, NOW.tzinfo)
        self.assertEqual(errors, [])
        self.assertEqual(scanned, 3)
        self.assertEqual([row["title"] for row in candidates], ["Objktt presents: Dj Quien"])

    def test_known_weekly_event_remains_linked_if_its_title_changes(self):
        path = "/en/events/d4866a4a-30f4-40b7-bbad-bd0d2535da5e"
        source = {**SITE, "eventAliases": {path: "known"}}
        html = f'<time datetime="2026-12-05"></time><article class="ev-row"><a class="ev-title-link" href="{path}">Updated title</a><p class="ev-meta">22:00</p></article>'.encode()
        rows, errors, _ = localbody_rows(source, lambda *_: html, is_daytime_candidate, NOW.tzinfo)
        self.assertEqual(errors, [])
        self.assertEqual(rows[0]["eventId"], "known")

    def test_weekly_listing_keeps_other_events_when_a_date_or_time_is_invalid(self):
        source = {**SITE, "mode": "public-weekly-list", "permission": "fixture"}
        tracked = "/en/events/00000000-0000-0000-0000-000000000002"
        source["eventAliases"] = {tracked: "known"}
        entries = (
            ("2026-12-06", "Objktt presents: DJ Quien", "15:00"),
            ("2026-12-06", "Indie Band Live", "24:00"),
            ("2026-12-99", "Morning Rave", "10:00"),
            ("2026-12-06", "DJ Set", "12:00"),
        )
        html = "".join(
            f'<time datetime="{day}"></time><article class="ev-row">'
            f'<a class="ev-title-link" href="/en/events/00000000-0000-0000-0000-{i:012d}">{title}</a>'
            f'<p class="ev-meta">{clock}</p></article>'
            for i, (day, title, clock) in enumerate(entries)
        )
        result = collect({"sources": [source]}, {"events": []}, NOW, fetch_public=lambda *_: html.encode())
        error, = result["errors"]
        self.assertEqual(error["eventId"], "known")
        self.assertEqual(error["sourceUrl"], "https://example.org" + tracked)
        self.assertIn("invalid tracked weekly event timing", error["error"])
        self.assertEqual(result["fetched"][0]["scanned_rows"], 4)
        self.assertEqual([row["title"] for row in result["candidates"]], [entries[0][1], entries[3][1]])

    def test_smcc_morning_con_is_reviewed_without_generic_breakfast_parties(self):
        source = {**SITE, "mode": "public-meetup-sitemap", "permission": "fixture",
                  "publicPage": SITE["url"], "maxDetailPages": 2}
        breakfast = "https://example.org/events/breakfast-party"
        sitemap = f"""<urlset><url><loc>{URL}</loc></url><url><loc>{breakfast}</loc></url></urlset>""".encode()

        def download(url, *_):
            if url == source["url"]:
                return sitemap
            title = "MORNING-CON KIDS" if url == URL else "BREAKFAST PARTY"
            return f'<meta property="og:title" content="{title} | SMCC"><time datetime="2026-12-07T10:00:00+09:00">'.encode()

        results = collect({"sources": [source]}, {"events": []}, NOW, fetch_public=download)
        self.assertEqual(results["errors"], [])
        self.assertEqual([row["title"] for row in results["candidates"]], ["MORNING-CON KIDS"])

    def test_new_events_outside_lookahead_do_not_become_candidates(self):
        observations = {"events": [
            {"title": "Morning Rave", "sourceUrl": URL, "startsAt": "2026-12-12T00:00:00Z"},
        ]}
        nearby = collect({"sources": []}, {"events": []}, NOW.astimezone(timezone.utc), observations, lookahead_days=10)
        outside = collect({"sources": []}, {"events": []}, NOW, observations, lookahead_days=9)
        self.assertEqual(len(nearby["candidates"]), 1)
        self.assertEqual(outside["candidates"], [])

    def test_garden_observations_from_old_and_current_links_match_one_event(self):
        catalog = read_catalog(ROOT / "events.js")
        event = next(event for event in catalog["events"] if event["id"] == GARDEN_ID)
        row = {"title": event["title"], "startsAt": event["startsAt"]}
        observations = {"events": [
            {**row, "sourceUrl": GARDEN_TINDER_URL + "?utm_source=instagram"},
            {**row, "sourceUrl": event["sourceUrl"]},
        ]}
        unchanged = collect({"sources": []}, catalog, NOW, observations)
        self.assertEqual(unchanged["errors"], [])
        self.assertEqual(unchanged["candidates"], [])
        for observation in observations["events"]:
            observation["registration"] = "closed"
        changed = collect({"sources": []}, catalog, NOW, observations)
        candidate, = changed["candidates"]
        self.assertEqual((candidate["action"], candidate["eventId"]), ("review_update", GARDEN_ID))
        self.assertEqual(candidate["changes"], {"registration": {"from": "announced", "to": "closed"}})

    def test_catalog_rejects_a_previous_url_used_as_another_events_primary_url(self):
        catalog = read_catalog(ROOT / "events.js")
        event = next(event for event in catalog["events"] if event["id"] == GARDEN_ID)
        event["sourceAliases"] = [GARDEN_TINDER_URL]
        duplicate = {**event, "id": "duplicate-garden", "sourceUrl": GARDEN_TINDER_URL,
                     "sourceAliases": []}
        catalog["events"] = [event, duplicate]
        with self.assertRaisesRegex(ValueError, "duplicate link and date"):
            audit(catalog, NOW + timedelta(days=1))
        with self.assertRaisesRegex(ValueError, "duplicate link and date"):
            collect({"sources": []}, catalog, NOW)
