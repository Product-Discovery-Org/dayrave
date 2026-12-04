"""Extract event facts and new-issue links from public discovery pages."""

import re
from datetime import date, datetime, time, timedelta
from hashlib import sha256
from html.parser import HTMLParser
from urllib.error import HTTPError
from urllib.parse import urljoin, urlsplit
from xml.etree import ElementTree


TIME_RANGE = re.compile(r"\b(\d{2}:\d{2})(?:\s*[–—-]\s*(\d{2}:\d{2}))?")


def sitemap_entries(source, download):
    root = ElementTree.fromstring(download(source["url"], "application/xml"))
    if root.tag.split("}")[-1] != "urlset":
        raise ValueError("expected a sitemap urlset")
    host = urlsplit(source["url"]).hostname
    entries = {}
    for node in root.findall("{*}url"):
        url = node.findtext("{*}loc", "")
        address = urlsplit(url)
        if (address.scheme == "https" and address.netloc == host
                and re.fullmatch(source["pathPattern"], address.path) and not address.query and not address.fragment):
            entries[url] = node.findtext("{*}lastmod", "")
    return entries


def newsletter_notices(entries, source_id, now, lookback_hours):
    notices = []
    for url, updated in entries.items():
        if not updated:
            continue
        published = datetime.fromisoformat(updated)
        if published.tzinfo is None:
            published = datetime.combine(published.date(), time.min, now.tzinfo)
        if now - timedelta(hours=lookback_hours) <= published <= now:
            notices.append({"source": source_id, "action": "review_source_post", "sourceUrl": url,
                            "sitemapDate": updated})
    return sorted(notices, key=lambda notice: notice["sitemapDate"], reverse=True)


class PublicLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
        self.current = None
        self.ignored = False

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style"}:
            self.ignored = True
        if tag == "a":
            self.current = (dict(attrs).get("href", ""), [])

    def handle_data(self, data):
        if self.current is not None and not self.ignored:
            self.current[1].append(data)

    def handle_endtag(self, tag):
        if tag in {"script", "style"}:
            self.ignored = False
        if tag == "a" and self.current is not None:
            href, parts = self.current
            self.links.append((href, " ".join("".join(parts).split())))
            self.current = None


def organizer_ticket_notices(source, previous, download, is_rave, now, lookback_hours):
    """Use only published ticket links, with first observation as the review timestamp."""
    page = PublicLinks()
    page.feed(download(source["url"], "text/html").decode("utf-8"))
    if not page.links:
        raise ValueError("public organizer links are missing")
    notices, current = [], set()
    first_seen_by_url = dict(previous)
    for href, title in page.links:
        address = urlsplit(href)
        if (address.scheme != "https" or address.netloc != source["ticketHost"]
                or not re.fullmatch(source["ticketPathPattern"], address.path) or not is_rave(title)):
            continue
        url = f"https://{address.netloc}{address.path}"
        if url in current:
            continue
        current.add(url)
        first_seen = first_seen_by_url.setdefault(url, now.isoformat())
        if now - timedelta(hours=lookback_hours) <= datetime.fromisoformat(first_seen) <= now:
            notices.append({"source": source["id"], "action": "review_source_post",
                            "title": title[:160], "sourceUrl": url, "firstSeenAt": first_seen})
    return notices, first_seen_by_url, len(page.links), len(current)


class MeetupDetail(HTMLParser):
    def __init__(self):
        super().__init__()
        self.title = ""
        self.starts_at = ""

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "meta" and attrs.get("property") == "og:title":
            self.title = attrs.get("content", "").removesuffix(" | SMCC")
        if tag == "time" and not self.starts_at:
            self.starts_at = attrs.get("datetime", "")


def meetup_rows(source, entries, previous, download, matcher):
    """Revisit changed public pages or entries classified with an older matcher."""
    classifier = sha256(f"{matcher.flags}:{matcher.pattern}".encode("utf-8")).hexdigest()
    current, errors = {}, []
    fetched = 0
    for url, updated in sorted(entries.items(), key=lambda entry: entry[1], reverse=True):
        cached = previous.get(url)
        if cached and updated and cached["lastmod"] == updated and cached.get("classifier") == classifier:
            current[url] = cached
            continue
        if fetched >= source["maxDetailPages"]:
            continue
        fetched += 1
        try:
            page = MeetupDetail()
            page.feed(download(url, "text/html", 1_500_000).decode("utf-8"))
            if not page.title or not page.starts_at:
                raise ValueError("public event title or start missing")
            start = datetime.fromisoformat(page.starts_at)
            event = None
            if matcher.search(page.title):
                if len(page.starts_at) != 10 and start.utcoffset() is None:
                    raise ValueError("public event start needs a UTC offset")
                event = {"title": page.title, "startsAt": page.starts_at, "sourceUrl": url}
            current[url] = {"lastmod": updated, "event": event, "classifier": classifier}
        except HTTPError as error:
            if error.code in {404, 410}:
                current[url] = {"lastmod": updated, "event": None, "classifier": classifier}
            else:
                errors.append({"source": source["id"], "sourceUrl": url, "error": str(error)})
                if error.code in {401, 403, 429}:
                    break
        except (OSError, ValueError) as error:
            errors.append({"source": source["id"], "sourceUrl": url, "error": str(error)})
    # Keep unchanged entries from this matcher after a rate limit.
    for url, cached in previous.items():
        if url not in current and entries.get(url) == cached["lastmod"] and cached.get("classifier") == classifier:
            current[url] = cached
    return [entry["event"] for entry in current.values() if entry["event"]], current, errors, fetched


class LocalBodyIndex(HTMLParser):
    def __init__(self):
        super().__init__()
        self.day = ""
        self.row = None
        self.field = None
        self.entries = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        classes = attrs.get("class", "").split()
        if tag == "time" and re.fullmatch(r"\d{4}-\d{2}-\d{2}", attrs.get("datetime", "")):
            self.day = attrs["datetime"]
        if tag == "article" and "ev-row" in classes:
            self.row = {"day": self.day, "title": "", "timing": ""}
        if self.row is None:
            return
        if tag == "a" and "ev-title-link" in classes:
            self.row["href"] = attrs.get("href", "")
            self.field = "title"
        if tag == "p" and "ev-meta" in classes:
            self.field = "timing"

    def handle_data(self, data):
        if self.row is not None and self.field:
            self.row[self.field] += data

    def handle_endtag(self, tag):
        if tag in {"a", "p"}:
            self.field = None
        if tag == "article" and self.row is not None:
            self.entries.append(self.row)
            self.row = None


def localbody_rows(source, download, is_candidate, timezone):
    parser = LocalBodyIndex()
    parser.feed(download(source["url"], "text/html", 1_500_000).decode("utf-8"))
    if not parser.entries:
        raise ValueError("public weekly event list is missing")
    rows, errors = [], []
    for entry in parser.entries:
        title = entry["title"].strip()
        href = entry.get("href", "")
        if not title or not re.fullmatch(r"/en/events/[a-f0-9-]{36}", href):
            continue
        clock = TIME_RANGE.search(entry["timing"])
        url = urljoin(source["url"], href)
        existing_id = source.get("eventAliases", {}).get(href)
        try:
            if existing_id and not clock:
                raise ValueError("tracked weekly event start time is missing")
            day = date.fromisoformat(entry["day"])
            row = {"title": title, "sourceUrl": url, "startsAt": day.isoformat()}
            if clock:
                start = datetime.combine(day, time.fromisoformat(clock[1]), timezone)
                row["startsAt"] = start.isoformat()
                if clock[2]:
                    end = datetime.combine(day, time.fromisoformat(clock[2]), timezone)
                    row["endsAt"] = (end if end > start else end + timedelta(days=1)).isoformat()
        except (ValueError, OverflowError) as error:
            if existing_id:
                errors.append({"source": source["id"], "sourceUrl": url,
                               "eventId": existing_id, "error": f"invalid tracked weekly event timing: {error}"})
            continue
        if existing_id:
            row["eventId"] = existing_id
        elif not is_candidate(title, row["startsAt"]):
            continue
        rows.append(row)
    return rows, errors, len(parser.entries)
