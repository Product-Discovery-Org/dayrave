import unittest
from datetime import datetime

from icalendar import Calendar

from catalog_tool import collect


def calendar(*lines):
    contents = ["BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", *lines, "END:VEVENT", "END:VCALENDAR"]
    return Calendar.from_ical("\r\n".join(contents) + "\r\n")


NOW = datetime.fromisoformat("2026-12-02T09:00:00+09:00")
SOURCE = {"id": "calendar", "mode": "public-ical", "url": "https://example.org/calendar.ics", "permission": "fixture"}
WATCH = {**SOURCE, "linkedEvent": {"uid": "fixture-watch", "eventId": "known-rave"}}


class CalendarSourcesTest(unittest.TestCase):
    def collect(self, payload, events=(), source=SOURCE, now=NOW):
        return collect({"sources": [source]}, {"events": events}, now, fetch_calendar=lambda _: payload)

    def test_luma_archive_match_ignores_locale_and_tentative(self):
        payload = calendar("UID:fixture", "SUMMARY:Coffee, Rave", "DTSTART:20260502T050000Z",
                           "DTEND:20260502T090000Z", "STATUS:TENTATIVE",
                           "DESCRIPTION:Get up-to-date information at: https://lu.ma/coffee")
        existing = {"id": "coffee-rave", "sourceUrl": "https://luma.com/coffee?locale=ko",
                    "startsAt": "2026-05-02T14:00:00+09:00", "endsAt": "2026-05-02T18:00:00+09:00",
                    "registration": "announced"}
        results = self.collect(payload, [existing])
        self.assertEqual(results["errors"], [])
        self.assertEqual(results["candidates"], [])
        match, = results["calendar_matches"]
        self.assertTrue(match["ended"])
        self.assertEqual(match["catalogEventId"], existing["id"])

    def test_early_cancellation_updates_an_existing_event_but_is_not_a_new_candidate(self):
        known = {"id": "early-rave", "sourceUrl": "https://example.org/event", "registration": "announced",
                 "sourceAliases": ["https://luma.com/early"], "startsAt": "2026-12-05T05:30:00+09:00"}
        payload = calendar("UID:early", "SUMMARY:Morning Rave", "DTSTART:20261204T203000Z",
                           "DESCRIPTION:Get up-to-date information at: https://lu.ma/early?locale=ko",
                           "STATUS:CANCELLED")
        updated = self.collect(payload, [known])
        self.assertEqual(updated["errors"], [])
        change, = updated["candidates"]
        self.assertEqual((change["action"], change["eventId"]), ("review_update", known["id"]))
        self.assertEqual(change["changes"], {"registration": {"from": "announced", "to": "cancelled"}})

        unmatched = self.collect(payload, [{**known, "startsAt": "2026-12-05T05:45:00+09:00"}])
        self.assertEqual(unmatched["errors"], [])
        self.assertEqual(unmatched["candidates"], [])
        self.assertEqual(unmatched["calendar_matches"], [])

    def test_all_day_event_preserves_last_day_and_discovery(self):
        payload = calendar("UID:fixture", "SUMMARY:Run & Rave", "DTSTART;VALUE=DATE:20261203",
                           "DTEND;VALUE=DATE:20261204", "URL:https://example.org/run-rave")
        results = self.collect(payload)
        self.assertEqual(results["errors"], [])
        candidate, = results["candidates"]
        self.assertEqual(candidate["action"], "review_new")
        self.assertEqual(candidate["endsAt"], "2026-12-03")

    def test_watch_requires_uid_and_only_reports_explicit_cancellation(self):
        fields = ("SUMMARY:Morning Rave", "DTSTART;TZID=Asia/Seoul:20261205T090000",
                  "DTEND;TZID=Asia/Seoul:20261205T100000", "URL:https://example.org/event", "STATUS:CANCELLED")
        known = {"id": "known-rave", "sourceUrl": "https://another.example/event", "registration": "announced",
                 "startsAt": "2026-12-05T09:00:00+09:00", "endsAt": "2026-12-05T10:00:00+09:00"}
        correct = self.collect(calendar("UID:fixture-watch", *fields), [known], WATCH)
        change, = correct["candidates"]
        self.assertEqual(change["eventId"], known["id"])
        self.assertEqual(change["changes"], {"registration": {"from": "announced", "to": "cancelled"}})
        wrong = self.collect(calendar("UID:other", *fields), [known], WATCH)
        self.assertEqual(wrong["candidates"], [])
        self.assertEqual(len(wrong["errors"]), 1)
        ended = self.collect(None, [known], WATCH, now=datetime.fromisoformat(known["endsAt"]))
        self.assertEqual(ended["skipped_ended_watches"], [SOURCE["id"]])
        self.assertEqual(ended["errors"], [])

    def test_generic_run_does_not_become_a_candidate(self):
        payload = calendar("UID:fixture", "SUMMARY:Morning Run", "DTSTART:20261203T050000Z",
                           "URL:https://example.org/run")
        results = self.collect(payload)
        self.assertEqual(results["fetched"][0]["scanned_rows"], 1)
        self.assertEqual(results["calendar_matches"], [])
        self.assertEqual(results["candidates"], [])

    def test_program_titles_need_a_daytime_start_in_korea(self):
        cases = (
            ("Objktt presents: Dj Quien", "DTSTART:20261206T060000Z", True),
            ("Coffee & DJ Set", "DTSTART:20261205T210000Z", True),
            ("원두 시음과 DJ 공연", "DTSTART:20261206T060000Z", True),
            ("Coffee & DJ Set", "DTSTART:20261205T205900Z", False),
            ("Coffee & DJ Set", "DTSTART:20261206T090000Z", False),
            ("Coffee & DJ Set", "DTSTART;VALUE=DATE:20261206", False),
            ("Indie Band Live", "DTSTART:20261206T050000Z", False),
        )
        for title, start, expected in cases:
            with self.subTest(title=title, start=start):
                payload = calendar("UID:fixture", f"SUMMARY:{title}", start, "URL:https://example.org/dj")
                results = self.collect(payload)
                self.assertEqual(results["errors"], [])
                self.assertEqual(bool(results["candidates"]), expected)

    def test_dj_sessions_with_explicit_daytime_or_cafe_titles_are_review_candidates(self):
        for title in ("낮 DJ 스테이지", "카페 디제이 셋", "Daytime DJ Stage", "Café DJ Session", "Night DJ"):
            with self.subTest(title=title):
                payload = calendar("UID:fixture", f"SUMMARY:{title}", "DTSTART:20261205T050000Z",
                                   "URL:https://example.org/dj")
                results = self.collect(payload)
                self.assertEqual(results["errors"], [])
                self.assertEqual([row["title"] for row in results["candidates"]],
                                 [] if title == "Night DJ" else [title])
