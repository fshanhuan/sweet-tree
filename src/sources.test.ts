import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "node:path";
import { buildRecommendationProfile } from "./profile.ts";

test("personalization uses explicit preferences and feedback rather than personal profile data", async () => {
  const profile = await buildRecommendationProfile(resolve("data/preferences.json"), resolve("data/feedback.json"));
  const parsed = JSON.parse(profile) as Record<string, unknown>;
  assert.equal(parsed.calibrationStatus, "calibrating");
  assert.equal("identity" in parsed, false);
  assert.equal("family" in parsed, false);
});
