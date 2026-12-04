import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import "../events.js";
import "../event-state.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = join(root, "dist");
const origin = "https://dayrave.click";
const guidePath = "/guides/first-rave/";
const morningPath = "/morning-rave/";
const events = globalThis.DAYRAVE_CATALOG.events;
const { asDate, compareMorningUpcoming, hasEnded, isUpcomingMorningEvent, states, statusFor } = globalThis.DAYRAVE_EVENT_STATE;
const now = Date.now();
const zone = { timeZone: "Asia/Seoul" };
const dayFormat = new Intl.DateTimeFormat("ko-KR", {
  ...zone, year: "numeric", month: "long", day: "numeric", weekday: "long",
});
const clockFormat = new Intl.DateTimeFormat("en-GB", {
  ...zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function escapeHtml(value) {
  const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value).replace(/[&<>"']/g, character => entities[character]);
}

function eventPath(event) {
  if (!/^[a-z0-9][a-z0-9-]+$/.test(event.id)) throw new Error(`Invalid event ID: ${event.id}`);
  return `/events/${event.id}/`;
}

function eventTime(event) {
  const start = asDate(event.startsAt);
  const end = asDate(event.endsAt);
  const first = dayFormat.format(start);
  const last = dayFormat.format(end);
  if (event.timeKnown === false) return first === last ? first : `${first} ~ ${last}`;
  const startLabel = `${first} ${clockFormat.format(start)}`;
  return `${startLabel} ~ ${first === last ? "" : last + " "}${clockFormat.format(end)}`;
}

function page({ title, description, path, body, type = "website", hasEventTiming = false }) {
  const canonical = escapeHtml(origin + path);
  const label = escapeHtml(`${title} | DAYRAVE`);
  const summary = escapeHtml(description);
  return `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
  <meta name="theme-color" content="#f4f7fa">
  <title>${label}</title>
  <meta name="description" content="${summary}">
  <link rel="canonical" href="${canonical}">
  <meta property="og:type" content="${type}">
  <meta property="og:title" content="${label}">
  <meta property="og:description" content="${summary}">
  <meta property="og:url" content="${canonical}">
  <meta property="og:site_name" content="DAYRAVE">
  <link rel="stylesheet" href="/styles.css">
  <script defer src="/analytics.js"></script>
  <script defer src="/_vercel/insights/script.js"></script>
  ${hasEventTiming ? '<script defer src="/event-state.js"></script>\n  <script defer src="/public-schedule.js"></script>' : ""}
</head>
<body>
  <header class="site-header">
    <div class="wrap header-inner">
      <a class="wordmark" href="/" aria-label="DAYRAVE 처음으로">
        <img class="wordmark-mark" src="/assets/dayrave-mark.png" alt="" width="32" height="32">
        DAYRAVE.
      </a>
      <a class="text-link" href="/#events">행사 목록</a>
    </div>
  </header>
  <main class="wrap info-page">${body}</main>
</body>
</html>
`;
}

function eventPrice(event) {
  return event.priceKrw === null ? "공식 공고에서 확인"
    : event.priceKrw === 0 ? "무료" : `${event.priceKrw.toLocaleString("ko-KR")}원`;
}

function officialUrl(value) {
  const source = new URL(value);
  if (source.protocol !== "https:" || source.username || source.password) {
    throw new Error("Event source must use HTTPS without credentials");
  }
  return escapeHtml(source.href);
}

function timingAttributes(event) {
  return [["starts-at", event.startsAt], ["ends-at", event.endsAt], ["deadline", event.deadline],
    ["checked-at", event.checkedAt], ["registration", event.registration]]
    .filter(([, value]) => value)
    .map(([name, value]) => `data-${name}="${escapeHtml(value)}"`).join(" ");
}

function statusBadge(status) {
  return `<span class="status-pill" data-state="${status}">${states[status]}</span>`;
}

function eventPage(event) {
  const source = officialUrl(event.sourceUrl);
  const when = eventTime(event);
  const status = statusFor(event, now);
  const area = [event.region, event.district].filter(Boolean).join(" · ");
  const address = event.address?.trim();
  const venue = event.venue?.trim();
  const mapPath = event.kakaoPlaceId ? `map/${event.kakaoPlaceId}` : `search/${encodeURIComponent(address)}`;
  const mapLink = address ? `<a class="detail-map" href="https://map.kakao.com/link/${escapeHtml(mapPath)}" target="_blank" rel="noopener noreferrer">${escapeHtml(address)} <span aria-hidden="true">↗</span><span class="sr-only"> 카카오맵에서 보기 (새 탭)</span></a>` : "";
  const venueLabel = venue && venue !== address ? `<span class="detail-venue">${escapeHtml(venue)}</span>` : "";
  const deadline = event.deadline && asDate(event.deadline);
  const fields = [
    ["주최", event.organizer],
    ["참가 조건", event.rules],
    ["연령 제한", event.agePolicy],
    ["주류 안내", event.alcoholPolicy],
  ];
  const program = event.program?.length ? `<section aria-labelledby="program-title">
      <h2 class="section-title" id="program-title">프로그램</h2>
      <ul class="program-schedule">${event.program.map(({ time, label }) =>
        `<li><span>${escapeHtml(time)}</span><strong>${escapeHtml(label)}</strong></li>`).join("\n")}</ul>
      ${event.supportUrl ? `<a class="text-link guide-link" href="${officialUrl(event.supportUrl)}" target="_blank" rel="noopener noreferrer">프로그램 원문 보기</a>` : ""}
    </section>` : "";
  return page({
    title: event.title,
    description: `${when} · ${area} ${event.venue}. ${event.description}`,
    path: eventPath(event),
    hasEventTiming: true,
    body: `<article class="public-event" ${timingAttributes(event)}>
    <div class="public-event-meta"><p class="detail-area">${escapeHtml(area)}</p>${statusBadge(status)}</div>
    <h1 class="section-title">${escapeHtml(event.title)}</h1>
    <p class="detail-description">${escapeHtml(event.description)}</p>
    <dl class="detail-facts">
      <div><dt>일시</dt><dd>${escapeHtml(when)}</dd></div>
      ${deadline ? `<div><dt>신청 마감</dt><dd><time datetime="${escapeHtml(event.deadline)}">${dayFormat.format(deadline)}${event.deadline.length > 10 ? ` ${clockFormat.format(deadline)}` : ""}</time></dd></div>` : ""}
      <div><dt>장소</dt><dd>${mapLink}${venueLabel}</dd></div>
      <div><dt>참가비</dt><dd>${eventPrice(event)}</dd></div>
    </dl>
    ${event.note ? `<p class="detail-note">${escapeHtml(event.note)}</p>` : ""}
    <div class="public-event-source">
      <a class="${status === "announced" ? "primary-button" : "secondary-button"}" href="${source}" target="_blank" rel="noopener noreferrer" data-official-event="${escapeHtml(event.id)}">${status === "announced" ? "공식 신청 정보 보기" : "공식 공고 보기"}</a>
      <p class="detail-source-credit">출처 · ${escapeHtml(event.sourceName)} · ${escapeHtml(event.sourceKind)}</p>
    </div>
    ${program}
    <section aria-labelledby="participation-title">
      <h2 class="section-title" id="participation-title">참가 안내</h2>
      <dl class="detail-facts">
        ${fields.filter(([, value]) => value).map(([label, value]) =>
          `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`).join("\n        ")}
      </dl>
    </section>
    <nav class="event-page-nav" aria-label="DAYRAVE 둘러보기">
      <a class="secondary-button" href="/">DAYRAVE 홈으로</a>
      ${event.region === "서울" && event.tags.includes("morning")
        ? `<a class="text-link" href="${morningPath}">서울 모닝 레이브 일정</a>`
        : `<a class="text-link" href="${guidePath}">낮 레이브 입문 가이드</a>`}
    </nav>
  </article>`,
  });
}

function morningListItem(event) {
  const area = [event.district, event.venue].filter(Boolean).join(" · ");
  return `<li class="static-event" ${timingAttributes(event)}>
      <a href="${eventPath(event)}">
        <time datetime="${escapeHtml(event.startsAt)}">${escapeHtml(eventTime(event))}</time>
        <h3>${escapeHtml(event.title)}</h3>
        <p class="schedule-location">${escapeHtml(area)}</p>
        <div class="event-facts">${statusBadge(statusFor(event, now))}<span class="event-price">${eventPrice(event)}</span></div>
      </a>
    </li>`;
}

function morningPage() {
  const morningEvents = events.filter(event => event.region === "서울" && event.tags.includes("morning"));
  const upcoming = morningEvents.filter(event => isUpcomingMorningEvent(event, now))
    .sort((a, b) => compareMorningUpcoming(a, b, now));
  const archive = morningEvents.filter(event => !isUpcomingMorningEvent(event, now))
    .sort((a, b) => asDate(b.startsAt) - asDate(a.startsAt));
  return page({
    title: "서울 모닝 레이브 일정 · 참가비와 신청 정보",
    description: "성수·홍대 등 서울에서 열리는 모닝 레이브 일정, 참가비와 접수 상태를 살펴보고 주최자의 공식 신청 정보를 확인하세요.",
    path: morningPath,
    hasEventTiming: true,
    body: `<article class="morning-schedule">
    <h1 class="section-title">서울 모닝 레이브 일정</h1>
    <p class="detail-description">예정된 행사의 시간과 참가비, 접수 상태를 확인하세요.</p>
    <section aria-labelledby="upcoming-title">
      <h2 class="section-title" id="upcoming-title">다가오는 행사</h2>
      <ul class="schedule-list" id="upcoming-morning">${upcoming.map(morningListItem).join("\n")}</ul>
      <div class="empty-state" id="empty-morning"${upcoming.length ? " hidden" : ""}>
        <p>아직 확인된 서울 모닝 레이브 일정이 없어요.</p>
        <a class="text-link guide-link" href="/#weekend">이번 주말 전체 행사 보기</a>
      </div>
    </section>
    <section id="morning-archive"${archive.length ? "" : " hidden"} aria-labelledby="archive-title">
      <h2 class="section-title" id="archive-title">지난 공고</h2>
      <ul class="schedule-list" id="past-morning">${archive.map(morningListItem).join("\n")}</ul>
    </section>
    <section aria-labelledby="morning-channels">
      <h2 class="section-title" id="morning-channels">주최팀 공고 채널</h2>
      <nav class="event-page-nav" aria-label="주최팀 공식 채널">
        <a class="text-link" href="https://www.instagram.com/project120130/" target="_blank" rel="noopener noreferrer">PROJECT120130 인스타그램</a>
        <a class="text-link" href="https://www.instagram.com/sceneshop_seoul/" target="_blank" rel="noopener noreferrer">씬샵서울 인스타그램</a>
      </nav>
    </section>
    <a class="text-link guide-link" href="${guidePath}">모닝 레이브 입문 가이드</a>
  </article>`,
  });
}

async function writePage(path, html) {
  const file = join(output, path.slice(1), "index.html");
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, html);
}

const home = await readFile(join(root, "index.html"), "utf8");
const guide = await readFile(join(root, "content/first-rave.html"), "utf8");
const archived = event => hasEnded(event, now);
const ordered = [...events].sort((a, b) => {
  const archiveOrder = Number(archived(a)) - Number(archived(b));
  if (archiveOrder) return archiveOrder;
  return (asDate(a.startsAt) - asDate(b.startsAt)) * (archived(a) ? -1 : 1);
});
const links = ordered.map(event =>
  `<li class="static-event"><a href="${eventPath(event)}"><strong>${escapeHtml(event.title)}</strong><time datetime="${escapeHtml(event.startsAt)}">${escapeHtml(eventTime(event))}</time></a></li>`
).join("\n");
if (!home.includes("<!-- catalog-links -->")) throw new Error("Home catalog link placeholder is missing");

await mkdir(output, { recursive: true });
await rm(join(output, "events"), { recursive: true, force: true });
await Promise.all([
  ...["app.js", "analytics.js", "events.js", "event-state.js", "public-schedule.js", "styles.css", "favicon.ico"]
    .map(name => cp(join(root, name), join(output, name))),
  cp(join(root, "assets"), join(output, "assets"), { recursive: true }),
  writePage("/", home.replace("<!-- catalog-links -->", () => links)),
  writePage(guidePath, page({
    title: "모닝 레이브가 처음이라면 · 복장부터 신청까지",
    description: "모닝·커피·러닝 레이브와 낮 DJ 행사 차이, 혼자 가기, 복장과 예매 확인법을 정리했어요.",
    path: guidePath,
    type: "article",
    body: guide,
  })),
  writePage(morningPath, morningPage()),
  ...events.map(event => writePage(eventPath(event), eventPage(event))),
  writeFile(join(output, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`),
  writeFile(join(output, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  ${["/", guidePath, morningPath, ...events.map(eventPath)].map(path => `<url><loc>${escapeHtml(origin + path)}</loc></url>`).join("\n  ")}
</urlset>
`),
]);
