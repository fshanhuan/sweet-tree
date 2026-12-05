import type { Candidate, DigestItem, PlatformLibrary } from "./types.ts";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { normalizeEvidence } from './text-evidence.ts';

export function platformOf(candidate: Candidate): "bilibili" | "xiaohongshu" | undefined {
  try {
    const host = new URL(candidate.url).hostname;
    if (/(^|\.)bilibili\.com$/.test(host) || host === "b23.tv") return "bilibili";
    if (/(^|\.)xiaohongshu\.com$/.test(host) || host === "xhslink.com") return "xiaohongshu";
  } catch { return undefined; }
  return candidate.platform;
}

export function hasReadEvidence(candidate: Candidate): boolean {
  const content = candidate.actualContent;
  const minimum=platformOf(candidate)==='xiaohongshu'?12:200;
  if (!content || content.coverage !== "full_text" || content.text.length < minimum || content.sha256 !== createHash("sha256").update(content.text).digest("hex")) return false;
  if (!platformOf(candidate)) return content.kind === "article";
  const review = candidate.review;
  if (!review || !review.findings?.length || !review.observedAt || !["browser", "connector"].includes(review.method)) return false;
  if (review.kind === "article") return content.kind === "article" && review.bodyRead;
  if (review.kind === "image_note") return content.kind === "image_text" && review.bodyRead && Boolean(review.visuals && candidate.imageAssets?.length===review.visuals.total && review.visuals.total>0 && candidate.imageAssets.every(asset=>/^[a-f0-9]{64}$/.test(asset.sha256) && Boolean(asset.path)));
  if (review.kind === "video") {
    return content.kind === "transcript" && review.transcript?.coverage === "full" && review.transcript.characters >= 200;
  }
  return false;
}

export function evidenceLabel(candidate: Candidate): string {
  if (candidate.actualContent && hasReadEvidence(candidate)) {
    const selected=candidate as Candidate & Partial<DigestItem>;
    const read=selected.readHash===candidate.actualContent.sha256 && selected.support?.some(quote=>normalizeEvidence(candidate.actualContent!.text,candidate.actualContent!.kind==='transcript').includes(normalizeEvidence(quote,candidate.actualContent!.kind==='transcript')));
    return `${read ? "推荐AI已读" : "已获取"}${candidate.actualContent.kind === "transcript" ? "字幕（未完整分析画面）" : candidate.actualContent.kind === "image_text" ? `正文与${candidate.visualEvidence?.length??candidate.imageAssets?.length??0}张${read?'实际图片':'待读图片'}` : "提取正文"} · 内容指纹 ${candidate.actualContent.sha256.slice(0,8)}`;
  }
  if (!candidate.review) return candidate.evidence === "user_supplied" ? "仅用户简介 · 尚未核验实际内容" : "订阅摘要 · 尚未通读全文";
  const review = candidate.review;
  const parts = [review.bodyRead ? "正文已读" : "正文/全片尚未读全"];
  if (review.visuals) parts.push(`图片 ${review.visuals.reviewed}/${review.visuals.total}`);
  if (review.transcript) parts.push(review.transcript.coverage === "full" ? "已读字幕" : "部分字幕");
  if (review.videoSamples?.length) parts.push(`视频抽样 ${review.videoSamples.length} 处 · 非完整观看`);
  return parts.join(" · ");
}

export async function readPlatformLibrary(root: string): Promise<PlatformLibrary> {
  try { return JSON.parse(await readFile(`${root}/data/platform-library.json`, "utf8")); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { observedAt: "", scope: "尚未读取收藏", platforms: [], items: [] };
    throw error;
  }
}
