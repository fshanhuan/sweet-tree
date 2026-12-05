import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { readJson, saveFeedback, writeJson, importCandidate } from "./store.ts";
import { candidateId } from "./sources.ts";
import { buildRecommendationProfile } from "./profile.ts";
import type { Feedback, Preferences } from "./types.ts";

test("archived recommendations accept feedback without refetching; learning requires distinct articles", async () => {
  const base = resolve(".runtime/test-fixtures");
  await mkdir(base, { recursive: true });
  const root = await mkdtemp(`${base}/feedback-`);
  try {
    const preferences: Preferences = { status: "calibrating", interests: [{ topic: "音乐", confidence: "confirmed", related: [] }], exclusions: [], preferredFormats: [], preferredPlatforms: [], qualitySignals: [], examples: { liked: [], disliked: [] } };
    const items = ["a", "b"].map((slug) => ({ id: candidateId(`https://example.com/${slug}`), url: `https://example.com/${slug}`, title: slug, source: "已归档的来源", publishedAt: null, description: "", language: "zh-CN", topics: ["音乐"] }));
    await writeJson(`${root}/data/history.json`, { recommended: items.map((item) => item.id), items, recommendationMeta: items.map(({ id }) => ({ id, path: "exploration", branch: "爵士和声", relatedTo: "音乐" })) });
    await writeJson(`${root}/data/preferences.json`, preferences);
    await writeJson(`${root}/data/feedback.json`, []);
    await writeJson(`${root}/data/manual-candidates.json`, []);
    await saveFeedback(root, items[0].id, "more", "喜欢声部分析",['practical','deep'],{quality:5,relevance:4});
    assert.deepEqual((await readJson<Feedback[]>(`${root}/data/feedback.json`))[0].assessment,{quality:5,relevance:4});
    await saveFeedback(root, items[0].id, "more", "再次点击");
    assert.equal((await readJson<Preferences>(`${root}/data/preferences.json`)).interests.length, 1);
    await saveFeedback(root, items[1].id, "more", "想继续了解");
    assert.equal((await readJson<Preferences>(`${root}/data/preferences.json`)).interests.length, 2);
    const feedback = await readJson<Feedback[]>(`${root}/data/feedback.json`);
    assert.equal(feedback[0].relatedTo, "音乐");
    assert.deepEqual(feedback[0].reasonCodes,['practical','deep']);
    await assert.rejects(()=>saveFeedback(root,items[0].id,'less','',['invented_code']));
    const profile = JSON.parse(await buildRecommendationProfile(`${root}/data/preferences.json`, `${root}/data/feedback.json`));
    assert.equal(profile.observedFeedback[0].branch, "爵士和声");
    const imported = await importCandidate(root, { url: "https://www.bilibili.com/video/BVexample", title: "用户提供的视频", description: "只存简介，不访问页面" });
    assert.equal(imported.source, "B站");
    assert.equal(imported.evidence, "user_supplied");
    await assert.rejects(() => importCandidate(root, { url: "javascript:alert(1)", title: "无效链接" }));
  } finally {
    const resolved = resolve(root);
    if (!resolved.startsWith(`${base}${sep}`)) throw new Error("Unexpected test fixture location");
    await rm(resolved, { recursive: true, force: true });
  }
});
