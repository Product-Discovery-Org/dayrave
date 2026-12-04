"""Check the catalog or review approved feeds and public-search observations."""

import argparse
import json
import re
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from xml.etree.ElementTree import ParseError

from discovery_sources import localbody_rows, meetup_rows, newsletter_notices, organizer_ticket_notices, sitemap_entries


ROOT = Path(__file__).resolve().parent
PREFIX = "globalThis.DAYRAVE_CATALOG = "
KST = timezone(timedelta(hours=9))
MAX_FEED_BYTES = 512_000
THEMES = {"morning", "coffee", "running", "daytime"}
TAGS = {"morning", "coffee", "running", "daytime-dj", "cafe-dj"}
STATES = {"announced", "closed", "unknown", "cancelled", "held"}
REVIEW_FIELDS = ("startsAt", "endsAt", "deadline", "region", "venue", "organizer", "priceKrw", "registration")
FESTIVAL_DATASET = "https://www.data.go.kr/data/15013104/standard.do"
FESTIVAL_DOWNLOAD = "https://www.data.go.kr/download/"
FESTIVAL_COLUMNS = ("FSTVL_NM", "FSTVL_START_DATE", "FSTVL_END_DATE", "FSTVL_CO", "OPAR", "AUSPC_INSTT_NM")
DAYTIME_EVENT = re.compile(
    r"(?:모닝(?:\s*가든)?|커피|러닝|데이\s*타임)[\s,·-]*레이브|런\s*(?:앤|[&+])\s*레이브|"
    r"\b(?:morning(?:\s+garden)?|coffee|running|daytime)[\s,·-]+rave\b|\brun\s*(?:and|[&+])\s*rave\b|"
    r"(?:낮|데이\s*타임|카페)\s*(?:DJ\b|디제이)|\b(?:daytime|caf[eé])[\s-]+DJ\b",
    re.I,
)
SMCC_EVENT = re.compile(rf"{DAYTIME_EVENT.pattern}|모닝\s*콘|\bmorning[\s-]+con\b", re.I)
DJ_PROGRAM = re.compile(
    r"\bDJ[\s-]+(?:sets?|sessions?)\b|디제잉|(?:\bDJ|디제이)\s*(?:셋|세트|세션|공연|라이브)|"
    r"\b(?:presents|invites)\s*:?\s*DJ\s+\w",
    re.I,
)
LUMA_HOSTS = {"luma.com", "lu.ma"}
LUMA_EVENT_LINK = re.compile(r"^Get up-to-date information at:\s*(https://\S+)", re.MULTILINE)


def read_catalog(path):
    text = path.read_text(encoding="utf-8").strip()
    if not text.startswith(PREFIX) or not text.endswith(";"):
        raise ValueError("events.js must contain a single catalog assignment")
    return json.loads(text[len(PREFIX):-1])


def canonical_url(value):
    address = urlsplit(value)
    if address.scheme != "https" or not address.hostname or address.username or address.password:
        raise ValueError("source URLs must use HTTPS without credentials")
    ignored = {"fbclid", "gclid"}
    host = address.netloc.lower()
    if host in LUMA_HOSTS:
        host = "luma.com"
        ignored.add("locale")
    query = sorted((key, val) for key, val in parse_qsl(address.query, keep_blank_values=True)
                   if not key.lower().startswith("utm_") and key.lower() not in ignored)
    return urlunsplit(("https", host, address.path.rstrip("/"), urlencode(query), ""))


def event_time(value, end=False):
    if len(value) == 10:
        parsed = datetime.fromisoformat(value).replace(tzinfo=KST)
        return parsed + timedelta(days=int(end))
    parsed = datetime.fromisoformat(value)
    if parsed.tzinfo is None:
        raise ValueError("event time needs a UTC offset")
    return parsed


def index_event_sources(events):
    indexed = {}
    for event in events:
        aliases = event.get("sourceAliases", [])
        if not isinstance(aliases, list) or not all(isinstance(alias, str) for alias in aliases):
            raise ValueError(f'{event["id"]}: sourceAliases must be a list of URLs')
        start = event_time(event["startsAt"])
        for url in (event["sourceUrl"], *aliases):
            key = (canonical_url(url), start)
            if key in indexed:
                raise ValueError(f'{event["id"]}: duplicate link and date')
            indexed[key] = event
    return indexed


def read_discovery_state(path, policy):
    state = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(state, dict) or not all(isinstance(entries, dict) for entries in state.values()):
        raise ValueError("discovery state must map source IDs to entries")
    for source in policy["sources"]:
        source_id = source["id"]
        entries = state.get(source_id, {})
        if source["mode"] == "public-organizer-ticket-links":
            for first_seen in entries.values():
                try:
                    if datetime.fromisoformat(first_seen).utcoffset() is None:
                        raise ValueError("missing UTC offset")
                except (TypeError, ValueError) as error:
                    raise ValueError(f"{source_id}: invalid first-seen timestamp") from error
        elif source["mode"] == "public-meetup-sitemap":
            for entry in entries.values():
                if not isinstance(entry, dict) or not isinstance(entry.get("lastmod"), str) or "event" not in entry:
                    raise ValueError(f"{source_id}: invalid cached meetup entry")
                event = entry["event"]
                if event is not None and (not isinstance(event, dict) or not all(
                        isinstance(event.get(field), str) and event[field].strip()
                        for field in ("title", "startsAt", "sourceUrl"))):
                    raise ValueError(f"{source_id}: invalid cached meetup event")
                if event is not None:
                    try:
                        event_time(event["startsAt"])
                    except ValueError as error:
                        raise ValueError(f"{source_id}: invalid cached meetup start") from error
    return state


def audit(catalog, now):
    last_reviewed = date.fromisoformat(catalog["lastReviewed"])
    ids = set()
    review = []
    for event in catalog["events"]:
        event_id = event["id"]
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]+", event_id) or event_id in ids:
            raise ValueError(f"invalid or duplicate id: {event_id}")
        ids.add(event_id)
        for field in ("title", "organizer", "region", "venue", "description", "rules",
                      "sourceName", "sourceKind", "theme"):
            if not isinstance(event[field], str) or not event[field].strip():
                raise ValueError(f"{event_id}: missing {field}")
        tags = event["tags"]
        if not isinstance(tags, list) or not tags or not set(tags) <= TAGS or len(tags) != len(set(tags)):
            raise ValueError(f"{event_id}: invalid tags")
        if event["theme"] not in THEMES or event["registration"] not in STATES:
            raise ValueError(f"{event_id}: invalid theme or registration")
        for field in ("agePolicy", "alcoholPolicy"):
            if field in event and (not isinstance(event[field], str) or not event[field].strip()):
                raise ValueError(f"{event_id}: invalid {field}")
        if "program" in event:
            rows = event["program"]
            if not isinstance(rows, list) or not rows or not all(
                    isinstance(row, dict) and all(isinstance(row.get(key), str) and row[key].strip()
                                                 for key in ("time", "label")) for row in rows):
                raise ValueError(f"{event_id}: invalid program")
        price = event["priceKrw"]
        if price is not None and (type(price) is not int or price < 0):
            raise ValueError(f"{event_id}: invalid price")
        start, end = event_time(event["startsAt"]), event_time(event["endsAt"], end=True)
        if end <= start:
            raise ValueError(f"{event_id}: event ends before start")
        if event.get("deadline") and event_time(event["deadline"]) > end:
            raise ValueError(f"{event_id}: registration deadline is past the event")
        if "kakaoPlaceId" in event:
            place_id = event["kakaoPlaceId"]
            address = event.get("address")
            if not isinstance(place_id, str) or not re.fullmatch(r"[0-9]+", place_id):
                raise ValueError(f"{event_id}: invalid Kakao Map place ID")
            if not isinstance(address, str) or not address.strip():
                raise ValueError(f"{event_id}: Kakao Map place ID requires a public address")
        if event.get("supportUrl"):
            canonical_url(event["supportUrl"])
        checked = date.fromisoformat(event["checkedAt"])
        if checked > last_reviewed or checked > now.astimezone(KST).date():
            raise ValueError(f"{event_id}: inconsistent source check date")
        if end > now and event["registration"] in {"announced", "unknown"}:
            deadline = event.get("deadline")
            if deadline and event_time(deadline) <= now:
                continue
            if checked <= now.astimezone(KST).date() - timedelta(days=2) or start - now < timedelta(days=2):
                review.append({"title": event["title"], "sourceUrl": event["sourceUrl"],
                               "reason": "행사 임박 또는 확인일 경과"})
    index_event_sources(catalog["events"])
    return {"published_events": len(ids), "needs_manual_recheck": review}


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def download(url, accept, max_bytes=MAX_FEED_BYTES):
    canonical_url(url)
    request = Request(url, headers={"Accept": accept, "User-Agent": "DAYRAVE-Editorial/0.1"})
    with build_opener(NoRedirects()).open(request, timeout=8) as response:
        data = response.read(max_bytes + 1)
        if len(data) > max_bytes:
            raise ValueError("feed exceeds max size")
    return data


def load_feed(url, max_bytes=MAX_FEED_BYTES):
    return json.loads(download(url, "application/json", max_bytes))


def load_calendar(url):
    from icalendar import Calendar

    return Calendar.from_ical(download(url, "text/calendar"))


def calendar_date(value, end=False):
    if isinstance(value, datetime):
        if value.utcoffset() is None:
            raise ValueError("calendar datetime needs a timezone")
        return value.astimezone(KST).isoformat()
    if isinstance(value, date):
        # iCal all-day DTEND is exclusive. The catalog stores the last event day.
        return (value - timedelta(days=int(end))).isoformat()
    raise ValueError("invalid calendar date")


def is_daytime_candidate(title, starts_at):
    explicit = bool(DAYTIME_EVENT.search(title))
    if len(starts_at) == 10:
        # Date-only records with explicit names still need their session time verified.
        return explicit
    hour = event_time(starts_at).astimezone(KST).hour
    return 6 <= hour < 18 and (explicit or bool(DJ_PROGRAM.search(title)))


def calendar_rows(calendar, source, published):
    components = calendar.walk("VEVENT")
    rows, errors = [], []
    linked = source.get("linkedEvent")
    matched_uid = False
    for index, component in enumerate(components, start=1):
        title = str(component.get("SUMMARY", "")).strip()
        is_linked = linked and str(component.get("UID")) == linked["uid"]
        matched_uid = matched_uid or bool(is_linked)
        if not is_linked and (linked or not (DAYTIME_EVENT.search(title) or DJ_PROGRAM.search(title))):
            continue
        try:
            starts_at = calendar_date(component.decoded("DTSTART"))
            source_url = str(component.get("URL", ""))
            if not source_url:
                # Luma exports the event detail URL in a standard description header.
                link = LUMA_EVENT_LINK.search(str(component.get("DESCRIPTION", "")))
                if link and urlsplit(link[1]).hostname in LUMA_HOSTS:
                    source_url = link[1]
            if not is_linked:
                try:
                    existing = (canonical_url(source_url), event_time(starts_at)) in published
                except ValueError:
                    existing = False
                if not existing and not is_daytime_candidate(title, starts_at):
                    continue
            row = {"title": title, "sourceUrl": source_url, "startsAt": starts_at}
            if "DTEND" in component:
                row["endsAt"] = calendar_date(component.decoded("DTEND"), end=True)
            if str(component.get("STATUS", "")).upper() == "CANCELLED":
                row["registration"] = "cancelled"
            if is_linked:
                row["eventId"] = linked["eventId"]
            rows.append(row)
        except (KeyError, TypeError, ValueError) as error:
            errors.append({"source": source["id"], "row": index, "error": str(error)})
    if linked and not matched_uid:
        errors.append({"source": source["id"], "error": "tracked event UID missing from public calendar"})
    return rows, errors, len(components)


def public_festival_rows(fetch, now):
    metadata = fetch(FESTIVAL_DOWNLOAD + "columList.json?pk=15013104&ext=JSON")
    total = metadata["totalCount"]
    table = metadata["tableVO"]
    if type(total) is not int or not 0 < total <= 10_000:
        raise ValueError("unexpected national festival dataset size")
    if not set(FESTIVAL_COLUMNS) <= set(table["colNmList"]):
        raise ValueError("national festival dataset columns changed")
    query = urlencode({"publicDataPk": "15013104", "colNmList": FESTIVAL_COLUMNS, "totalCount": total,
                       "svcTableNm": table["svcTableNm"], "perPage": 10_000, "page": 1}, doseq=True)
    rows = fetch(FESTIVAL_DOWNLOAD + "standard.json?" + query, max_bytes=6_000_000)
    if not isinstance(rows, list) or len(rows) != total:
        raise ValueError("national festival download is incomplete")
    candidates = []
    for row in rows:
        title = row.get("FSTVL_NM") or ""
        description = row.get("FSTVL_CO") or ""
        if not title or not DAYTIME_EVENT.search(f"{title} {description}"):
            continue
        if row["FSTVL_END_DATE"] < now.astimezone(KST).date().isoformat():
            continue
        candidate = {"title": title, "sourceUrl": FESTIVAL_DATASET, "startsAt": row["FSTVL_START_DATE"],
                     "endsAt": row["FSTVL_END_DATE"]}
        for target, field in (("venue", "OPAR"), ("organizer", "AUSPC_INSTT_NM")):
            if row.get(field):
                candidate[target] = row[field]
        candidates.append(candidate)
    return candidates, total


def review_rows(sources, published, by_id, now, observed_sources, lookahead_days):
    comparable = {"startsAt", "endsAt", "deadline"}
    seen = set()
    last_day = now.astimezone(KST).date() + timedelta(days=lookahead_days)
    candidates, errors, calendar_matches = [], [], []
    for source_id, rows in sources:
        for index, row in enumerate(rows, start=1):
            try:
                title = row["title"].strip()
                url = canonical_url(row["sourceUrl"])
                start = event_time(row["startsAt"])
                if not title:
                    raise ValueError("missing title")
                existing = by_id[row["eventId"]] if "eventId" in row else published.get((url, start))
                end = event_time(row.get("endsAt", row["startsAt"]), end=True)
                fields = {field: row[field] for field in REVIEW_FIELDS if field in row}
                for field in comparable.intersection(fields):
                    event_time(fields[field], end=(field == "endsAt"))
                if "endsAt" in fields and event_time(fields["endsAt"], end=True) <= start:
                    raise ValueError("event ends before start")
                if "registration" in fields and fields["registration"] not in STATES:
                    raise ValueError("invalid registration state")
                if "priceKrw" in fields and fields["priceKrw"] is not None:
                    if type(fields["priceKrw"]) is not int or fields["priceKrw"] < 0:
                        raise ValueError("invalid price")
                for field in {"region", "venue", "organizer"}.intersection(fields):
                    if not isinstance(fields[field], str) or not fields[field].strip():
                        raise ValueError(f"invalid {field}")
                candidate = {"source": source_id, "title": title[:160], "sourceUrl": row["sourceUrl"]}
                ended = max(start, end) <= now
                if source_id in observed_sources:
                    calendar_matches.append({**candidate, **fields, "ended": ended,
                                             "catalogEventId": existing["id"] if existing else None})
                if not existing and (ended or start.astimezone(KST).date() > last_day):
                    continue
                if existing:
                    changes = {}
                    for field, proposed in fields.items():
                        current = existing.get(field)
                        if field in comparable and current and proposed:
                            if event_time(current, end=(field == "endsAt")) == event_time(proposed, end=(field == "endsAt")):
                                continue
                        if field == "registration" and current == "announced" and existing.get("deadline"):
                            effective_deadline = fields.get("deadline", existing["deadline"])
                            if event_time(effective_deadline) <= now:
                                current = "closed"
                        if current != proposed:
                            changes[field] = {"from": current, "to": proposed}
                    updates = tuple((field, event_time(change["to"], end=(field == "endsAt"))
                                     if field in comparable else change["to"]) for field, change in changes.items())
                    fingerprint = (existing["id"], updates)
                    if changes and fingerprint not in seen:
                        seen.add(fingerprint)
                        candidates.append({**candidate, "action": "review_update", "eventId": existing["id"], "changes": changes})
                else:
                    fingerprint = (url, start, title.casefold()) if url == FESTIVAL_DATASET else (url, start)
                    if fingerprint not in seen:
                        seen.add(fingerprint)
                        candidates.append({**candidate, "action": "review_new", **fields})
            except (KeyError, TypeError, ValueError, AttributeError) as error:
                errors.append({"source": source_id, "row": index, "error": str(error)})
    return candidates, errors, calendar_matches


def collect(policy, catalog, now, observations=None, fetch=load_feed, fetch_calendar=load_calendar,
            *, fetch_public=download, discovery_state=None, lookahead_days=45, notice_lookback_hours=72):
    sources, errors, skipped, fetched = [], [], [], []
    calendar_sources = set()
    page_sources = set()
    ended_watches = []
    discovery_leads = []
    discovery_state = dict(discovery_state or {})
    events_by_id = {event["id"]: event for event in catalog["events"]}
    published = index_event_sources(catalog["events"])
    if observations is not None:
        if not isinstance(observations["events"], list):
            raise ValueError("expected events array in observations")
        sources.append(("editor-reviewed", observations["events"]))
    for source in policy["sources"]:
        source_id = source["id"]
        if source["mode"] == "manual":
            skipped.append(source_id)
            continue
        try:
            if not source.get("permission", "").strip():
                raise ValueError("source has no approved feed or recorded terms")
            if source["mode"] == "public-festival-dataset" and source["url"] == FESTIVAL_DATASET:
                rows, row_count = public_festival_rows(fetch, now)
            elif source["mode"] == "approved-json":
                rows = fetch(source["url"])["events"]
                if not isinstance(rows, list):
                    raise ValueError("expected events array")
                row_count = len(rows)
            elif source["mode"] == "public-ical":
                if source.get("linkedEvent"):
                    known = events_by_id[source["linkedEvent"]["eventId"]]
                    if event_time(known["endsAt"], end=True) <= now:
                        ended_watches.append(source_id)
                        continue
                calendar = fetch_calendar(source["url"])
                rows, calendar_errors, row_count = calendar_rows(calendar, source, published)
                errors.extend(calendar_errors)
                calendar_sources.add(source_id)
            elif source["mode"] == "public-meetup-sitemap":
                entries = sitemap_entries(source, fetch_public)
                rows, state, page_errors, requested = meetup_rows(
                    source, entries, discovery_state.get(source_id, {}), fetch_public, SMCC_EVENT)
                discovery_state[source_id] = state
                errors.extend(page_errors)
                page_sources.add(source_id)
                fetched.append({"source": source_id, "scanned_rows": len(entries), "matched_rows": len(rows),
                                "details_fetched": requested, "details_pending": len(entries) - len(state),
                                "publicPage": source["publicPage"]})
                sources.append((source_id, rows))
                continue
            elif source["mode"] == "public-newsletter-sitemap":
                entries = sitemap_entries(source, fetch_public)
                notices = newsletter_notices(entries, source_id, now.astimezone(KST), notice_lookback_hours)
                discovery_leads.extend(notices)
                fetched.append({"source": source_id, "scanned_rows": len(entries), "matched_rows": 0,
                                "recent_posts": len(notices), "publicPage": source["publicPage"]})
                continue
            elif source["mode"] == "public-organizer-ticket-links":
                notices, state, row_count, matched_rows = organizer_ticket_notices(
                    source, discovery_state.get(source_id, {}), fetch_public, DAYTIME_EVENT.search,
                    now.astimezone(KST), notice_lookback_hours)
                discovery_state[source_id] = state
                discovery_leads.extend(notices)
                fetched.append({"source": source_id, "scanned_rows": row_count, "matched_rows": matched_rows,
                                "recent_posts": len(notices), "publicPage": source["url"]})
                continue
            elif source["mode"] == "public-weekly-list":
                rows, weekly_errors, row_count = localbody_rows(source, fetch_public, is_daytime_candidate, KST)
                errors.extend(weekly_errors)
                page_sources.add(source_id)
            else:
                raise ValueError("unknown source mode")
            sources.append((source_id, rows))
            stats = {"source": source_id, "scanned_rows": row_count, "matched_rows": len(rows)}
            if source.get("publicPage"):
                stats["publicPage"] = source["publicPage"]
            fetched.append(stats)
        except (OSError, KeyError, TypeError, ValueError, ImportError, ParseError) as error:
            errors.append({"source": source_id, "error": str(error)})
    candidates, row_errors, observed = review_rows(
        sources, published, events_by_id, now, calendar_sources | page_sources, lookahead_days)
    return {"checked_at": now.isoformat(), "fetched": fetched, "skipped_manual": skipped,
            "lookahead_days": lookahead_days, "notice_lookback_hours": notice_lookback_hours,
            "skipped_ended_watches": ended_watches, "calendar_matches": [row for row in observed if row["source"] in calendar_sources],
            "event_page_matches": [row for row in observed if row["source"] in page_sources],
            "discovery_leads": discovery_leads, "discovery_state": discovery_state,
            "candidates": candidates, "errors": errors + row_errors}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("audit", "collect", "check-discovery-state"))
    parser.add_argument("--catalog", type=Path, default=ROOT / "events.js")
    parser.add_argument("--policy", type=Path, default=ROOT / "source-policy.json")
    parser.add_argument("--observations", type=Path, help="JSON metadata observed in public search")
    parser.add_argument("--discovery-state", type=Path, help="Reusable state for public event discovery")
    parser.add_argument("--lookahead-days", type=int, default=45, help="Days ahead for new event candidates")
    parser.add_argument("--notice-lookback-hours", type=int, default=72, help="Hours back for recent editorial links")
    parser.add_argument("--as-of", help="ISO time with offset, useful for reproducing a review")
    args = parser.parse_args()
    try:
        if args.action == "check-discovery-state":
            if args.discovery_state is None:
                parser.error("check-discovery-state requires --discovery-state")
            policy = json.loads(args.policy.read_text(encoding="utf-8"))
            read_discovery_state(args.discovery_state, policy)
            return 0
        now = event_time(args.as_of) if args.as_of else datetime.now(KST)
        catalog = read_catalog(args.catalog)
        if args.action == "audit":
            result = audit(catalog, now)
        else:
            if args.lookahead_days <= 0 or args.notice_lookback_hours <= 0:
                raise ValueError("collection windows must be positive")
            policy = json.loads(args.policy.read_text(encoding="utf-8"))
            observations = json.loads(args.observations.read_text(encoding="utf-8")) if args.observations else None
            state_path = args.discovery_state
            state = read_discovery_state(state_path, policy) if state_path and state_path.exists() else {}
            result = collect(policy, catalog, now, observations, discovery_state=state,
                             lookahead_days=args.lookahead_days, notice_lookback_hours=args.notice_lookback_hours)
            updated = result.pop("discovery_state")
            if state_path:
                temporary = state_path.with_suffix(".tmp")
                temporary.write_text(json.dumps(updated, ensure_ascii=False), encoding="utf-8")
                temporary.replace(state_path)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return bool(result.get("errors"))
    except (OSError, KeyError, TypeError, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
