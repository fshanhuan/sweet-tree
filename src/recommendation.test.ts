import assert from "node:assert/strict";
import { test } from "node:test";
import { candidateId, canonicalUrl, parseFeed } from "./sources.ts";
import { validateSelection } from "./selection.ts";
import { updateTree } from "./store.ts";
import type { Candidate, Feedback, Preferences } from "./types.ts";
import { contentHash } from "./reader.ts";
import { DAILY_TARGET, DAILY_DISCOVERY_MAX } from './policy.ts';

const feed = { name: "测试来源", url: "https://example.com/feed", language: "zh-CN", topics: ["摄影"] };
const text = "实际正文介绍如何使用曲线调整中间调，同时保留高光层次。".repeat(12);
const actualContent = {text,kind:"article" as const,fetchedAt:new Date().toISOString(),sha256:contentHash(text),url:"https://example.com/article",coverage:"full_text" as const};
const candidates: Candidate[] = ["one", "two", "three", "four", "five"].map((id) => ({ id, title: id, url: `https://example.com/${id}`, source: "测试", publishedAt: null, description: "", language: "zh-CN", topics: [], actualContent }));

test("Atom alternate links, text nodes and unsafe links are handled", () => {
  const xml = '<feed><entry><title type="text">调色原理</title><link rel="self" href="https://example.com/meta"/><link rel="alternate" href="/article?utm_source=x&amp;part=1"/><summary type="html">色彩科学</summary><updated>2026-12-01T10:00:00Z</updated></entry><entry><title>unsafe</title><link href="javascript:alert(1)"/></entry></feed>';
  const items = parseFeed(xml, feed);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "调色原理");
  assert.equal(items[0].url, "https://example.com/article?part=1");
  assert.equal(items[0].evidence, "feed_excerpt");
  assert.throws(() => parseFeed("<html>login</html>", feed));
  assert.equal(candidateId("https://example.com/a?utm_source=abc"), candidateId("https://example.com/a"));
  assert.throws(() => canonicalUrl("https://user:password@example.com"));
});

test("fabricated IDs, invalid branches, duplicates, quality failures and excess slots cannot enter the digest", () => {
  const valid = { id: "one", summary: "简介", why: "摄影到色彩的连接", kind: "main", path: "exploration", branch: "色彩科学", relatedTo: "摄影", fit: 4, quality: 4,readHash:actualContent.sha256,support:["实际正文介绍如何使用曲线调整中间调，同时保留高光层次。"] };
  const result = validateSelection({ items: [
    { ...valid, id: "fake" }, { ...valid, relatedTo: "未知根" }, { ...valid, fit: 3 }, valid, valid,
    { ...valid, id: "two", kind: "extra", path: "discovery" }, { ...valid, id: "three", kind: "extra", path: "discovery" },
    { ...valid, id: "four", kind: "extra" }, { ...valid, id: "five", kind: "extra" },
  ] }, candidates, new Set(["摄影"]));
  assert.deepEqual(result.items.map((item) => item.id), ["one", "two", "three", "four", "five"]);
  assert.equal(result.rejectedCount, 4);
});

test("unread bodies, wrong fingerprints and fabricated supporting quotes are rejected", () => {
  const proposal = { id:"one", summary:"具体导读", why:"兴趣相关", kind:"main",path:"core",fit:4,quality:4,readHash:actualContent.sha256,support:["实际正文介绍如何使用曲线调整中间调，同时保留高光层次。"] };
  for (const invalid of [{...proposal,readHash:"wrong"},{...proposal,support:["模型捏造的细节不应该作为已经阅读原文的凭据"]},{...proposal,support:[]}]) assert.equal(validateSelection({items:[invalid]},candidates,new Set()).items.length,0);
  for (const invalid of [{...candidates[0],actualContent:undefined},{...candidates[0],actualContent:{...actualContent,coverage:"partial" as const}}]) assert.equal(validateSelection({items:[proposal]},[invalid],new Set()).items.length,0);
});

test("a longer exact quotation is verified before being shortened for display",()=>{
  const proposal={id:'one',summary:'导读',why:'依据',kind:'main',path:'core',fit:4,quality:4,readHash:actualContent.sha256,support:[text.slice(0,160)]};
  const result=validateSelection({items:[proposal]},candidates,new Set());
  assert.equal(result.items.length,1);
  assert.equal(result.items[0].support![0],text.slice(0,100));
});

test("daily selection respects configured total and discovery limits", () => {
  const many = Array.from({length:18},(_,i)=>({...candidates[0],id:String(i)}));
  const proposals = many.map((item,i)=>({id:item.id,summary:"导读",why:"依据",kind:i<4?"main":"extra",path:"core",fit:4,quality:4,readHash:actualContent.sha256,support:[text.slice(0,25)]}));
  assert.equal(validateSelection({items:proposals},many,new Set()).items.length,DAILY_TARGET);
  const discoveries = proposals.map(item=>({...item,kind:"extra",path:"discovery",branch:"新主题"}));
  assert.equal(validateSelection({items:discoveries},many,new Set()).items.length,DAILY_DISCOVERY_MAX);
});

test("high quality discovery may have uncertain interest fit; weak quality never passes",()=>{
  const proposal={id:'one',summary:'导读',why:'高价值新领域试探',kind:'extra',path:'discovery',branch:'新主题',fit:3,quality:5,readHash:actualContent.sha256,support:[text.slice(0,25)]};
  assert.equal(validateSelection({items:[proposal]},candidates,new Set()).items.length,1);
  assert.equal(validateSelection({items:[{...proposal,fit:5,quality:3}]},candidates,new Set()).items.length,0);
});

test("one article or repeated clicks cannot become a lasting interest; skips do not reject topics", () => {
  const preferences: Preferences = { status: "calibrating", interests: [{ topic: "摄影", confidence: "confirmed", related: [] }], exclusions: [], preferredFormats: [], preferredPlatforms: [], qualitySignals: [], examples: { liked: [], disliked: [] } };
  const event: Feedback = { id: "one", rating: "more", title: "A", topics: [], path: "exploration", branch: "色彩科学", relatedTo: "摄影", createdAt: new Date().toISOString() };
  assert.equal(updateTree(preferences, [event, event]).interests.length, 1);
  const updated = updateTree(preferences, [event, { ...event, id: "two" }]);
  assert.equal(updated.interests.length, 2);
  assert.deepEqual(updated.interests[0].related, ["色彩科学"]);
  assert.equal(updateTree(preferences, [event, { ...event, rating: "skip", id: "two" }]).interests.length, 1);
  assert.equal(preferences.interests.length, 1);
  assert.equal(updateTree(preferences,[{...event,assessment:{relevance:1}},{...event,id:'two',assessment:{relevance:1}}]).interests.length,1);
});
