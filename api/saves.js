import { createHash } from "node:crypto";
import { BlobPreconditionFailedError, get, put } from "@vercel/blob";
import "../events.js";

const eventIds = new Set(globalThis.DAYRAVE_CATALOG.events.map(event => event.id));
const browserIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const path = `saves/${process.env.VERCEL_ENV === "production" ? "production" : "preview"}/v1.json`;

async function readSnapshot() {
  const snapshot = await get(path, { access: "private", useCache: false });
  if (!snapshot) return { members: {}, etag: null };
  return {
    members: await new Response(snapshot.stream).json(),
    etag: snapshot.blob.etag,
  };
}

function totals(members) {
  return Object.fromEntries([...eventIds].map(id => [id, Object.keys(members[id] ?? {}).length]));
}

async function updateSaves(browserId, changes) {
  const memberKey = createHash("sha256").update(browserId.toLowerCase()).digest("hex");
  for (let attempt = 0; attempt < 5; attempt++) {
    const { members, etag } = await readSnapshot();
    let changed = false;
    for (const [id, save] of changes) {
      const eventMembers = members[id] ?? {};
      if (Object.hasOwn(eventMembers, memberKey) === save) continue;
      if (save) eventMembers[memberKey] = true;
      else delete eventMembers[memberKey];
      if (Object.keys(eventMembers).length) members[id] = eventMembers;
      else delete members[id];
      changed = true;
    }
    if (!changed) return totals(members);

    try {
      await put(path, JSON.stringify(members), {
        access: "private",
        contentType: "application/json",
        ...(etag ? { allowOverwrite: true, ifMatch: etag } : { allowOverwrite: false }),
      });
      return totals(members);
    } catch (error) {
      // A concurrent request can replace this snapshot or create the first one.
      if (!(error instanceof BlobPreconditionFailedError) && (etag || !(await readSnapshot()).etag)) throw error;
      await new Promise(resolve => setTimeout(resolve, 20 + Math.random() * 60));
    }
  }
  throw new Error("Concurrent saves exceeded the retry limit");
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET" && req.method !== "PUT") {
    res.setHeader("Allow", "GET, PUT");
    return res.status(405).json({ error: "Method not allowed" });
  }

  let browserId;
  let changes;
  if (req.method === "PUT") {
    const { origin, host } = req.headers;
    if (req.headers["sec-fetch-site"] === "cross-site" || (origin && origin !== `https://${host}` && origin !== `http://${host}`)) {
      return res.status(403).json({ error: "Invalid origin" });
    }
    if (typeof req.body?.browserId !== "string" || !browserIdPattern.test(req.body.browserId)
        || !req.body.changes || typeof req.body.changes !== "object" || Array.isArray(req.body.changes)) {
      return res.status(400).json({ error: "Invalid save request" });
    }
    browserId = req.body.browserId;
    changes = Object.entries(req.body.changes);
    if (!changes.length || changes.length > eventIds.size
        || changes.some(([id, save]) => !eventIds.has(id) || typeof save !== "boolean")) {
      return res.status(400).json({ error: "Invalid event or save state" });
    }
  }

  try {
    const counts = changes ? await updateSaves(browserId, changes) : totals((await readSnapshot()).members);
    return res.status(200).json({ counts });
  } catch (error) {
    console.error("Save count storage failed", error.name);
    return res.status(503).json({ error: "Save counts temporarily unavailable" });
  }
}
