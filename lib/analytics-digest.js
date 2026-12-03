import { get, list, put } from "@vercel/blob";
import { JWT } from "google-auth-library";

export const reportingZone = "Asia/Seoul";
export const analyticsProperty = "566762884";
export const actionLabels = {
  event_detail_open: "행사 상세 열기",
  official_link_click: "공식 공고 이동",
  event_save: "행사 저장",
};
const dateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: reportingZone, year: "numeric", month: "2-digit", day: "2-digit",
});
const environment = process.env.VERCEL_ENV === "production" ? "production" : "preview";
const digestPrefix = `analytics-digests/${environment}/v1/`;
const totals = ["totalUsers", "sessions", "screenPageViews"];

export function reportDate(time) {
  return dateFormat.format(time);
}

export function shiftReportDate(date, days) {
  const midnight = Date.parse(`${date}T00:00:00Z`);
  return new Date(midnight + days * 86_400_000).toISOString().slice(0, 10);
}

function digestPath(date) {
  return `${digestPrefix}${date}.json`;
}

export async function readDigest(date) {
  const result = await get(digestPath(date), { access: "private", useCache: false });
  return result ? new Response(result.stream).json() : null;
}

export async function readDigests(dates) {
  // There is at most one digest per calendar day, so one list per month is enough.
  const prefixes = new Set(dates.map(date => `${digestPrefix}${date.slice(0, 7)}-`));
  const months = await Promise.all([...prefixes].map(prefix => list({ prefix, limit: 100 })));
  const savedPaths = new Set(months.flatMap(month => month.blobs.map(blob => blob.pathname)));
  const entries = await Promise.all(dates.filter(date => savedPaths.has(digestPath(date)))
    .map(async date => [date, await readDigest(date)]));
  return new Map(entries.filter(([, digest]) => digest));
}

function count(value) {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new Error("Invalid Analytics metric value");
  }
  return Number(value);
}

function rowsForDate(report, date) {
  return (report.rows ?? []).filter(row => row.dimensionValues[0].value === date.replaceAll("-", ""));
}

function missingCount(report) {
  return report.metadata?.subjectToThresholding || report.metadata?.emptyReason ? null : 0;
}

export function composeDigest(date, collectedAt, reports) {
  if (reports?.length !== 3 || reports[0].metadata?.timeZone !== reportingZone) {
    throw new Error("Unexpected Analytics reports or reporting timezone");
  }
  const [traffic, sources, actions] = reports;
  const days = [date, shiftReportDate(date, -1)].map(day => {
    const [trafficRow] = rowsForDate(traffic, day);
    const audience = Object.fromEntries(totals.map((name, index) => [name,
      trafficRow ? count(trafficRow.metricValues[index].value) : missingCount(traffic),
    ]));
    const leadingSources = rowsForDate(sources, day).slice(0, 5).map(row => ({
      source: row.dimensionValues[1].value,
      sessions: count(row.metricValues[0].value),
    }));
    const actionCounts = Object.fromEntries(Object.keys(actionLabels).map(name => [name, missingCount(actions)]));
    for (const row of rowsForDate(actions, day)) {
      const name = row.dimensionValues[1].value;
      if (Object.hasOwn(actionCounts, name)) actionCounts[name] = count(row.metricValues[0].value);
    }
    return { date: day, ...audience, leadingSources, actionCounts };
  });
  return { date, collectedAt: collectedAt.toISOString(), days };
}

async function collectReports(date) {
  let token;
  try {
    const credentials = JSON.parse(process.env.DAYRAVE_GA4_SERVICE_ACCOUNT ?? "null");
    if (!credentials?.client_email || !credentials.private_key) {
      throw new Error("Missing service account");
    }
    const auth = new JWT({
      email: credentials.client_email,
      key: credentials.private_key,
      scopes: ["https://www.googleapis.com/auth/analytics.readonly"],
    });
    ({ token } = await auth.getAccessToken());
    if (!token) throw new Error("Missing access token");
  } catch {
    throw new Error("Analytics read-only authentication failed");
  }

  const dateRanges = [{ startDate: shiftReportDate(date, -1), endDate: date }];
  const day = { name: "date" };
  const requests = [
    { dateRanges, dimensions: [day], metrics: totals.map(name => ({ name })) },
    {
      dateRanges,
      dimensions: [day, { name: "sessionSourceMedium" }],
      metrics: [{ name: "sessions" }],
      orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
    },
    {
      dateRanges,
      dimensions: [day, { name: "eventName" }],
      metrics: [{ name: "eventCount" }],
      dimensionFilter: { filter: { fieldName: "eventName", inListFilter: { values: Object.keys(actionLabels) } } },
    },
  ];
  const response = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${analyticsProperty}:batchRunReports`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ requests }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Analytics Data API returned HTTP ${response.status}`);
  return (await response.json()).reports;
}

export async function saveDigest(scheduledAt) {
  const date = reportDate(scheduledAt);
  if (await readDigest(date)) return date;
  const reports = await collectReports(date);
  const digest = composeDigest(date, new Date(), reports);
  try {
    await put(digestPath(date), JSON.stringify(digest), {
      access: "private", allowOverwrite: false, contentType: "application/json",
    });
  } catch (error) {
    // A second delivery may have saved this date while the reports were being collected.
    if (!(await readDigest(date))) throw error;
  }
  return date;
}
