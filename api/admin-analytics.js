import { createHash, timingSafeEqual } from "node:crypto";
import { actionLabels, analyticsProperty, previousDate, readDigest, reportDate, reportingZone } from "../lib/analytics-digest.js";

const formatCount = new Intl.NumberFormat("ko-KR");
const displayTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: reportingZone, dateStyle: "medium", timeStyle: "short",
});

function escapeHtml(value) {
  const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value).replace(/[&<>"']/g, character => entities[character]);
}

function sameAuthorization(value, password) {
  const expected = `Basic ${Buffer.from(`dayrave:${password}`).toString("base64")}`;
  const digest = text => createHash("sha256").update(text).digest();
  return timingSafeEqual(digest(value ?? ""), digest(expected));
}

function validDate(value, today) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value > today) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function metric(value, unit) {
  return value === null ? "조회 제한" : `${formatCount.format(value)}${unit}`;
}

function sourceLabel(source) {
  if (source === "(direct) / (none)") return "출처 미확인 (Direct)";
  if (source === "dayrave_qa / test") return "운영 테스트 (dayrave_qa)";
  return escapeHtml(source);
}

function daySection(day, label) {
  const values = [
    ["사용자", day.totalUsers, "명"], ["세션", day.sessions, "건"], ["페이지 조회", day.screenPageViews, "회"],
    ...Object.entries(actionLabels).map(([name, title]) => [title, day.actionCounts[name], "건"]),
  ];
  const conclusion = day.sessions === null ? "세션 수를 조회할 수 없어요."
    : day.sessions > 0 ? `세션 ${metric(day.sessions, "건")}이 기록됐어요.` : "집계된 세션은 0건이에요.";
  return `<section class="admin-day">
    <h2>${escapeHtml(day.date)} · ${label}</h2>
    <p>${conclusion}</p>
    <dl class="admin-metrics">${values.map(([title, value, unit]) => `<div><dt>${title}</dt><dd>${metric(value, unit)}</dd></div>`).join("")}</dl>
    <h3>주요 유입 경로</h3>
    ${day.leadingSources.length ? `<ul class="admin-sources">${day.leadingSources.map(({ source, sessions }) => `<li><span>${sourceLabel(source)}</span><strong>${metric(sessions, "건")}</strong></li>`).join("")}</ul>` : "<p>표시할 유입 경로가 없어요.</p>"}
  </section>`;
}

function adminPage(date, today, digest) {
  return `<!doctype html>
<html lang="ko"><head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>유입 결산 | DAYRAVE 관리자</title>
  <link rel="stylesheet" href="/styles.css">
</head><body>
  <header class="site-header"><div class="wrap header-inner">
    <a class="wordmark" href="/">DAYRAVE<span class="wordmark-period">.</span></a>
    <a class="text-link" href="/">사이트 홈</a>
  </div></header>
  <main class="wrap info-page admin-page">
    <h1 class="section-title">유입 결산</h1>
    <form class="admin-date-form" action="/admin" method="get">
      <label for="digest-date">결산 날짜</label>
      <input id="digest-date" name="date" type="date" value="${date}" max="${today}" required>
      <button class="secondary-button" type="submit">조회</button>
    </form>
    ${digest ? `<p class="detail-description">${displayTime.format(new Date(digest.collectedAt))} 수집 · 한국 시간 · GA4</p>
      <div class="admin-days">${daySection(digest.days[0], "당일 잠정치")}${daySection(digest.days[1], "전날 하루")}</div>
      <p class="detail-description">테스트 방문이 포함될 수 있어요. 공식 공고 이동은 링크 클릭 건수예요. GA4 집계에는 시간이 걸릴 수 있어요.</p>`
      : `<p class="detail-description">${date}에 저장된 결산이 없어요. 결산이 저장되면 방문과 행사 행동을 여기서 확인할 수 있어요.</p>`}
    <a class="text-link" href="https://analytics.google.com/analytics/web/#/a355519398p${analyticsProperty}/reports/intelligenthome">Google Analytics 원본 보기</a>
  </main>
</body></html>`;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).send("Method not allowed");
  }
  const password = process.env.DAYRAVE_ADMIN_PASSWORD;
  if (!password || password.length < 32) return res.status(503).send("관리자 페이지 설정이 필요해요.");
  if (!sameAuthorization(req.headers.authorization, password)) {
    res.setHeader("WWW-Authenticate", 'Basic realm="DAYRAVE Admin", charset="UTF-8"');
    return res.status(401).send("관리자 인증이 필요해요.");
  }

  const today = reportDate(new Date());
  const selected = req.query?.date;
  if (selected !== undefined && !validDate(selected, today)) return res.status(400).send("올바른 결산 날짜를 선택해 주세요.");
  let date = selected ?? today;
  try {
    let digest = await readDigest(date);
    if (!selected && !digest) {
      const yesterday = previousDate(today);
      digest = await readDigest(yesterday);
      if (digest) date = yesterday;
    }
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.status(200).send(adminPage(date, today, digest));
  } catch (error) {
    console.error("DAYRAVE analytics digest read failed", error.name);
    return res.status(503).send("결산 데이터를 불러오지 못했어요.");
  }
}
