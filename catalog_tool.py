"""Check the catalog or review approved feeds and public-search observations."""

import argparse
import json
import re
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


ROOT = Path(__file__).resolve().parent
PREFIX = "globalThis.DAYRAVE_CATALOG = "
KST = timezone(timedelta(hours=9))
MAX_FEED_BYTES = 512_000
TAGS = {"morning", "coffee", "running"}
STATES = {"announced", "closed", "unknown", "cancelled", "held"}
REVIEW_FIELDS = ("startsAt", "endsAt", "deadline", "region", "venue", "organizer", "priceKrw", "registration")
FESTIVAL_DATASET = "https://www.data.go.kr/data/15013104/standard.do"
FESTIVAL_DOWNLOAD = "https://www.data.go.kr/download/"
FESTIVAL_COLUMNS = ("FSTVL_NM", "FSTVL_START_DATE", "FSTVL_END_DATE", "FSTVL_CO", "OPAR", "AUSPC_INSTT_NM")
DAYTIME_RAVE = re.compile(r"(?:모닝|커피|러닝|데이\s*타임)\s*[-·]?\s*레이브|(?:morning|coffee|running|daytime)[ -]+rave", re.I)


def read_catalog(path):
    text = path.read_text(encoding="utf-8").strip()
    if not text.startswith(PREFIX) or not text.endswith(";"):
        raise ValueError("events.js must contain a single catalog assignment")
    return json.loads(text[len(PREFIX):-1])


def canonical_url(value):
    address = urlsplit(value)
    if address.scheme != "https" or not address.hostname or address.username or address.password:
        raise ValueError("source URLs must use HTTPS without credentials")
    query = sorted((key, val) for key, val in parse_qsl(address.query, keep_blank_values=True)
                   if not key.lower().startswith("utm_") and key.lower() not in {"fbclid", "gclid"})
    return urlunsplit(("https", address.netloc.lower(), address.path.rstrip("/"), urlencode(query), ""))


def event_time(value, end=False):
    if len(value) == 10:
        parsed = datetime.fromisoformat(value).replace(tzinfo=KST)
        return parsed + timedelta(days=int(end))
    parsed = datetime.fromisoformat(value)
    if parsed.tzinfo is None:
        raise ValueError("event time needs a UTC offset")
    return parsed


def audit(catalog, now):
    last_reviewed = date.fromisoformat(catalog["lastReviewed"])
    ids = set()
    fingerprints = set()
    review = []
    for event in catalog["events"]:
        event_id = event["id"]
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]+", event_id) or event_id in ids:
            raise ValueError(f"invalid or duplicate id: {event_id}")
        ids.add(event_id)
        for field in ("title", "organizer", "region", "venue", "description", "rules", "note",
                      "sourceName", "sourceKind", "theme"):
            if not isinstance(event[field], str) or not event[field].strip():
                raise ValueError(f"{event_id}: missing {field}")
        tags = event["tags"]
        if not isinstance(tags, list) or not tags or not set(tags) <= TAGS or len(tags) != len(set(tags)):
            raise ValueError(f"{event_id}: invalid tags")
        if event["theme"] not in TAGS | {"daytime"} or event["registration"] not in STATES:
            raise ValueError(f"{event_id}: invalid theme or registration")
        price = event["priceKrw"]
        if price is not None and (type(price) is not int or price < 0):
            raise ValueError(f"{event_id}: invalid price")
        start, end = event_time(event["startsAt"]), event_time(event["endsAt"], end=True)
        if end <= start:
            raise ValueError(f"{event_id}: event ends before start")
        if event.get("deadline") and event_time(event["deadline"]) > end:
            raise ValueError(f"{event_id}: registration deadline is past the event")
        source = canonical_url(event["sourceUrl"])
        if event.get("supportUrl"):
            canonical_url(event["supportUrl"])
        fingerprint = (source, start)
        if fingerprint in fingerprints:
            raise ValueError(f"{event_id}: duplicate link and date")
        fingerprints.add(fingerprint)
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
    return {"published_events": len(ids), "needs_manual_recheck": review}


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def load_feed(url, max_bytes=MAX_FEED_BYTES):
    canonical_url(url)
    request = Request(url, headers={"Accept": "application/json", "User-Agent": "DAYRAVE-Editorial/0.1"})
    with build_opener(NoRedirects()).open(request, timeout=8) as response:
        data = response.read(max_bytes + 1)
        if len(data) > max_bytes:
            raise ValueError("feed exceeds max size")
    return json.loads(data)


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
        if not title or not DAYTIME_RAVE.search(f"{title} {description}"):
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


def review_rows(sources, catalog, now):
    published = {(canonical_url(event["sourceUrl"]), event_time(event["startsAt"])): event
                 for event in catalog["events"]}
    by_id = {event["id"]: event for event in catalog["events"]}
    comparable = {"startsAt", "endsAt", "deadline"}
    seen = set()
    candidates, errors = [], []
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
                if not existing and max(start, end) <= now:
                    continue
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
    return candidates, errors


def collect(policy, catalog, now, observations=None, fetch=load_feed):
    sources, errors, skipped, fetched = [], [], [], []
    if observations is not None:
        if not isinstance(observations["events"], list):
            raise ValueError("expected events array in observations")
        sources.append(("public-search", observations["events"]))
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
            else:
                raise ValueError("unknown source mode")
            sources.append((source_id, rows))
            fetched.append({"source": source_id, "scanned_rows": row_count, "matched_rows": len(rows)})
        except (OSError, KeyError, TypeError, ValueError) as error:
            errors.append({"source": source_id, "error": str(error)})
    candidates, row_errors = review_rows(sources, catalog, now)
    return {"checked_at": now.isoformat(), "fetched": fetched, "skipped_manual": skipped,
            "candidates": candidates, "errors": errors + row_errors}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("audit", "collect"))
    parser.add_argument("--catalog", type=Path, default=ROOT / "events.js")
    parser.add_argument("--policy", type=Path, default=ROOT / "source-policy.json")
    parser.add_argument("--observations", type=Path, help="JSON metadata observed in public search")
    parser.add_argument("--as-of", help="ISO time with offset, useful for reproducing a review")
    args = parser.parse_args()
    try:
        now = event_time(args.as_of) if args.as_of else datetime.now(KST)
        catalog = read_catalog(args.catalog)
        if args.action == "audit":
            result = audit(catalog, now)
        else:
            policy = json.loads(args.policy.read_text(encoding="utf-8"))
            observations = json.loads(args.observations.read_text(encoding="utf-8")) if args.observations else None
            result = collect(policy, catalog, now, observations)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return bool(result.get("errors"))
    except (OSError, KeyError, TypeError, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
