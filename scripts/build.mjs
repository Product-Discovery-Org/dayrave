import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import "../events.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = join(root, "dist");
const origin = "https://dayrave.click";
const guidePath = "/guides/first-rave/";
const events = globalThis.DAYRAVE_CATALOG.events;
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

function koreanDate(value) {
  return new Date(value.length === 10 ? `${value}T00:00:00+09:00` : value);
}

function eventTime(event) {
  const start = koreanDate(event.startsAt);
  const end = koreanDate(event.endsAt);
  const first = dayFormat.format(start);
  const last = dayFormat.format(end);
  if (event.timeKnown === false) return first === last ? first : `${first} ~ ${last}`;
  const startLabel = `${first} ${clockFormat.format(start)}`;
  return `${startLabel} ~ ${first === last ? "" : last + " "}${clockFormat.format(end)}`;
}

function page({ title, description, path, body, type = "website" }) {
  const canonical = escapeHtml(origin + path);
  const label = escapeHtml(`${title} | DAYRAVE`);
  const summary = escapeHtml(description);
  return `<!doctype html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#121311">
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
</head>
<body>
  <header class="site-header">
    <div class="wrap header-inner">
      <a class="wordmark" href="/" aria-label="DAYRAVE 처음으로">
        <span class="record-mark" aria-hidden="true"></span><span>DAYRAVE<span class="wordmark-period">.</span></span>
      </a>
      <a class="text-link" href="/#events">행사 목록</a>
    </div>
  </header>
  <main class="wrap info-page">${body}</main>
</body>
</html>
`;
}

function eventPage(event) {
  const source = new URL(event.sourceUrl);
  if (source.protocol !== "https:" || source.username || source.password) {
    throw new Error(`Invalid event source: ${event.id}`);
  }
  const when = eventTime(event);
  const address = event.address?.trim();
  const venue = event.venue?.trim();
  const mapPath = event.kakaoPlaceId ? `map/${event.kakaoPlaceId}` : `search/${encodeURIComponent(address)}`;
  const mapLink = address ? `<a class="detail-map" href="https://map.kakao.com/link/${escapeHtml(mapPath)}" target="_blank" rel="noopener noreferrer">${escapeHtml(address)} <span aria-hidden="true">↗</span><span class="sr-only"> 카카오맵에서 보기 (새 탭)</span></a>` : "";
  const venueLabel = venue && venue !== address ? `<span class="detail-venue">${escapeHtml(venue)}</span>` : "";
  const price = event.priceKrw === null ? "공식 공고에서 확인"
    : event.priceKrw === 0 ? "무료" : `${event.priceKrw.toLocaleString("ko-KR")}원`;
  const fields = [
    ["주최", event.organizer],
    ["참가비", price],
    ["참가 조건", event.rules],
    ["연령 제한", event.agePolicy],
    ["주류 안내", event.alcoholPolicy],
    ["신청 마감", event.deadline && dayFormat.format(koreanDate(event.deadline))
      + (event.deadline.length === 10 ? "" : ` ${clockFormat.format(koreanDate(event.deadline))}`)],
    ["행사 상태", event.registration === "cancelled" ? "취소" : event.registration === "held" ? "개최 확인" : ""],
  ];
  return page({
    title: event.title,
    description: `${when} · ${event.venue}. ${event.description}`,
    path: eventPath(event),
    body: `<article>
    <p class="detail-area">${escapeHtml([event.region, event.district].filter(Boolean).join(" · "))}</p>
    <h1 class="section-title">${escapeHtml(event.title)}</h1>
    <p class="detail-description">${escapeHtml(event.description)}</p>
    <dl class="detail-facts">
      <div><dt>일시</dt><dd>${escapeHtml(when)}</dd></div>
      <div><dt>장소</dt><dd>${mapLink}${venueLabel}</dd></div>
      ${fields.filter(([, value]) => value).map(([label, value]) =>
        `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`).join("\n      ")}
    </dl>
    ${event.note ? `<p class="detail-note">${escapeHtml(event.note)}</p>` : ""}
    <p class="detail-source-credit">출처 · ${escapeHtml(event.sourceName)} · ${escapeHtml(event.sourceKind)}</p>
    <a class="primary-button" href="${escapeHtml(source.href)}" target="_blank" rel="noopener noreferrer" data-official-event="${escapeHtml(event.id)}">공식 공고 보기</a>
    <nav class="event-page-nav" aria-label="DAYRAVE 둘러보기">
      <a class="secondary-button" href="/">DAYRAVE 홈으로</a>
      <a class="text-link" href="${guidePath}">낮 레이브 입문 가이드</a>
    </nav>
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
const now = Date.now();
const archived = event => koreanDate(event.endsAt).getTime() + (event.endsAt.length === 10 ? 86_400_000 : 0) <= now;
const ordered = [...events].sort((a, b) => {
  const archiveOrder = Number(archived(a)) - Number(archived(b));
  if (archiveOrder) return archiveOrder;
  return (koreanDate(a.startsAt) - koreanDate(b.startsAt)) * (archived(a) ? -1 : 1);
});
const links = ordered.map(event =>
  `<li class="static-event"><a href="${eventPath(event)}"><strong>${escapeHtml(event.title)}</strong><time datetime="${escapeHtml(event.startsAt)}">${escapeHtml(eventTime(event))}</time></a></li>`
).join("\n");
if (!home.includes("<!-- catalog-links -->")) throw new Error("Home catalog link placeholder is missing");

await mkdir(output, { recursive: true });
await rm(join(output, "events"), { recursive: true, force: true });
await Promise.all([
  ...["app.js", "analytics.js", "events.js", "styles.css"].map(name => cp(join(root, name), join(output, name))),
  cp(join(root, "assets"), join(output, "assets"), { recursive: true }),
  writePage("/", home.replace("<!-- catalog-links -->", () => links)),
  writePage(guidePath, page({
    title: "모닝 레이브가 처음이라면 · 복장부터 신청까지",
    description: "모닝·커피·러닝 레이브와 낮 DJ 행사 차이, 혼자 가기, 복장과 예매 확인법을 정리했어요.",
    path: guidePath,
    type: "article",
    body: guide,
  })),
  ...events.map(event => writePage(eventPath(event), eventPage(event))),
  writeFile(join(output, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`),
  writeFile(join(output, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  ${["/", guidePath, ...events.map(eventPath)].map(path => `<url><loc>${escapeHtml(origin + path)}</loc></url>`).join("\n  ")}
</urlset>
`),
]);
