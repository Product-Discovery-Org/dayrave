import { createHash, timingSafeEqual } from "node:crypto";
import { actionLabels, analyticsProperty, readDigests, reportDate, reportingZone, shiftReportDate } from "../lib/analytics-digest.js";

const formatCount = new Intl.NumberFormat("ko-KR");
const compactCount = new Intl.NumberFormat("ko-KR", { notation: "compact", maximumFractionDigits: 1 });
const trendDays = 14;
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

function dayReport(digests, date) {
  const followingDay = digests.get(shiftReportDate(date, 1));
  const snapshot = followingDay ?? digests.get(date);
  const day = snapshot?.days.find(item => item.date === date);
  return day ? { day, collectedAt: snapshot.collectedAt, provisional: !followingDay } : null;
}

function trendChart(dates, reports, selected) {
  const scale = Math.max(1, ...[...reports.values()].map(report => report?.day.sessions ?? 0));
  const bars = dates.map(date => {
    const report = reports.get(date);
    const sessions = report?.day.sessions;
    const count = !report ? "–" : sessions === null ? "제한" : compactCount.format(sessions);
    const state = !report ? "결산 없음" : sessions === null ? "조회 제한" : report.provisional ? "잠정치" : "하루 집계";
    const label = [date, Number.isSafeInteger(sessions) ? `세션 ${metric(sessions, "건")}` : "", state].filter(Boolean).join(" · ");
    const height = Number.isSafeInteger(sessions) ? 100 * sessions / scale : 0;
    const monthDay = `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
    return `<a class="admin-trend-day${report?.provisional ? " is-provisional" : ""}" href="/admin?date=${date}#daily-report" aria-label="${label}"${date === selected ? ' aria-current="date"' : ""}>
      <span class="admin-trend-count" aria-hidden="true">${count}</span>
      <svg viewBox="0 0 20 100" preserveAspectRatio="none" aria-hidden="true" focusable="false"><rect x="1" y="${100 - height}" width="18" height="${height}" rx="2"/></svg>
      <span class="admin-trend-date" aria-hidden="true">${monthDay}</span>
    </a>`;
  });
  return `<section class="admin-trend" aria-labelledby="trend-title">
    <h2 id="trend-title">최근 ${trendDays}일 세션</h2>
    <p class="admin-meta">한국 시간 기준 · 날짜를 누르면 상세 결산을 볼 수 있어요.</p>
    <nav class="admin-trend-grid" aria-label="최근 ${trendDays}일 세션을 날짜별로 보기">
      <div class="admin-trend-week">${bars.slice(0, 7).join("")}</div>
      <div class="admin-trend-week">${bars.slice(7).join("")}</div>
    </nav>
    <p class="admin-trend-key"><span>하루 집계</span><span>잠정치</span><span>– 결산 없음</span><span>제한 · 수치 확인 불가</span></p>
  </section>`;
}

function daySection({ day, collectedAt, provisional }) {
  const values = [
    ["사용자", day.totalUsers, "명"], ["세션", day.sessions, "건"], ["페이지 조회", day.screenPageViews, "회"],
    ...Object.entries(actionLabels).map(([name, title]) => [title, day.actionCounts[name], "건"]),
  ];
  const conclusion = day.sessions === null ? "세션 수를 조회할 수 없어요."
    : day.sessions > 0 ? `세션 ${metric(day.sessions, "건")}이 기록됐어요.` : "집계된 세션은 0건이에요.";
  return `<div class="admin-day">
    <p class="admin-meta">${provisional ? "잠정치" : "하루 집계"} · ${displayTime.format(new Date(collectedAt))} 수집 · GA4</p>
    <p>${conclusion}</p>
    <dl class="admin-metrics">${values.map(([title, value, unit]) => `<div><dt>${title}</dt><dd>${metric(value, unit)}</dd></div>`).join("")}</dl>
    <h3>주요 유입 경로</h3>
    ${day.leadingSources.length ? `<ul class="admin-sources">${day.leadingSources.map(({ source, sessions }) => `<li><span>${sourceLabel(source)}</span><strong>${metric(sessions, "건")}</strong></li>`).join("")}</ul>` : "<p>표시할 유입 경로가 없어요.</p>"}
  </div>`;
}

function adminPage(date, today, dates, reports, selectedReport) {
  return `<!doctype html>
<html lang="ko"><head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
  <meta name="robots" content="noindex, nofollow">
  <title>유입 결산 | DAYRAVE 관리자</title>
  <link rel="stylesheet" href="/styles.css">
</head><body class="dark-surface">
  <header class="site-header"><div class="wrap header-inner">
    <a class="wordmark" href="/" aria-label="DAYRAVE 처음으로"><img class="wordmark-mark" src="/assets/dayrave-mark.png" alt="" width="32" height="32">DAYRAVE.</a>
    <a class="text-link" href="/">사이트 홈</a>
  </div></header>
  <main class="wrap info-page admin-page">
    <h1 class="section-title">유입 결산</h1>
    ${trendChart(dates, reports, date)}
    <section class="admin-details" id="daily-report" aria-labelledby="daily-title">
      <h2 id="daily-title">${date} 결산</h2>
      <form class="admin-date-form" action="/admin#daily-report" method="get">
        <label for="digest-date">다른 날짜</label>
        <input id="digest-date" name="date" type="date" value="${date}" max="${today}" required>
        <button class="secondary-button" type="submit">조회</button>
      </form>
      ${selectedReport ? `${daySection(selectedReport)}
      <p class="detail-description">테스트 방문이 포함될 수 있어요. 공식 공고 이동은 링크 클릭 건수예요. GA4 집계에는 시간이 걸릴 수 있어요.</p>`
      : '<p class="detail-description">이 날짜에 저장된 결산이 없어요.</p>'}
    </section>
    <a class="text-link" href="https://analytics.google.com/analytics/web/#/a355519398p${analyticsProperty}/reports/intelligenthome">Google Analytics 원본 보기</a>
  </main>
</body></html>`;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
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
  try {
    const dates = Array.from({ length: trendDays }, (_, index) => shiftReportDate(today, index - trendDays + 1));
    const neededDates = new Set(dates);
    if (selected && !neededDates.has(selected)) {
      neededDates.add(selected);
      neededDates.add(shiftReportDate(selected, 1));
    }
    const digests = await readDigests([...neededDates]);
    const reports = new Map(dates.map(date => [date, dayReport(digests, date)]));
    const date = selected ?? dates.findLast(candidate => reports.get(candidate)) ?? today;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.status(200).send(adminPage(date, today, dates, reports, dayReport(digests, date)));
  } catch (error) {
    console.error("DAYRAVE analytics digest read failed", error.name);
    return res.status(503).send("결산 데이터를 불러오지 못했어요.");
  }
}
