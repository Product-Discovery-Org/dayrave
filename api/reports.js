import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { head, put } from "@vercel/blob";

const environment = process.env.VERCEL_ENV === "production" ? "production" : "preview";

function normalizeReportUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  const url = URL.parse(value.trim());
  if (!url || url.protocol !== "https:" || url.username || url.password || url.port) return null;

  const host = url.hostname.replace(/\.$/, "");
  if (!host.includes(".") || isIP(host) || /\.(localhost|local|internal|test|invalid)$/.test(host)) return null;
  url.hostname = host;
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|(?:fbclid|gclid|igsh)$)/i.test(key)) url.searchParams.delete(key);
  }

  // Keep the supplied path and query intact for review. Normalize the key separately.
  const submittedUrl = url.href;
  url.pathname = url.pathname.replace(/\/+$/, "") || "/";
  url.searchParams.sort();
  return { submittedUrl, key: createHash("sha256").update(url.href).digest("hex") };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const { origin, host } = req.headers;
  if (req.headers["sec-fetch-site"] === "cross-site" || !origin || (origin !== `https://${host}` && origin !== `http://${host}`)) {
    return res.status(403).json({ error: "Invalid origin" });
  }

  const report = normalizeReportUrl(req.body?.url);
  if (!report) return res.status(400).json({ error: "Invalid public link" });

  const path = `reports/${environment}/${report.key}.json`;
  try {
    await put(path, JSON.stringify({ url: report.submittedUrl, submittedAt: new Date().toISOString() }), {
      access: "private",
      allowOverwrite: false,
      contentType: "application/json",
    });
    return res.status(201).json({ status: "received" });
  } catch (writeError) {
    try {
      await head(path);
      return res.status(200).json({ status: "duplicate" });
    } catch {
      console.error("Event report storage failed", writeError.name);
      return res.status(503).json({ error: "Report storage temporarily unavailable" });
    }
  }
}
