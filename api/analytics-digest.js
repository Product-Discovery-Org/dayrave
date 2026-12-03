import { handleSchedule } from "@vercel/schedules";
import { saveDigest } from "../lib/analytics-digest.js";

export const POST = handleSchedule(async ({ scheduledAt }) => {
  const date = await saveDigest(scheduledAt);
  console.info("DAYRAVE analytics digest available", date);
});
