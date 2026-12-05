import { mkdir, readFile, rename, writeFile,unlink } from "node:fs/promises";
import {setTimeout as delay} from 'node:timers/promises';
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { candidateId, canonicalUrl } from "./sources.ts";
import type { Candidate, Feedback, History, Preferences } from "./types.ts";
import { readPlatformLibrary } from "./evidence.ts";
import { normalizeReasonCodes } from './feedback-policy.ts';
import { normalizeAssessment,latestFeedback } from './learning.ts';
import {parseInstruction} from './corrections.ts';

export const readJson = async <T>(path: string): Promise<T> => JSON.parse(await readFile(path, "utf8"));

const writes=new Map<string,Promise<void>>();
export async function writeJson(path: string, value: unknown): Promise<void> {
  const payload=`${JSON.stringify(value,null,2)}\n`;
  const job=(writes.get(path)??Promise.resolve()).then(async()=>{
    await mkdir(dirname(path),{recursive:true});const temporary=`${path}.${randomUUID()}.tmp`;
    try{await writeFile(temporary,payload,'utf8');for(let attempt=0;;attempt++){
      try{await rename(temporary,path);break;}catch(error){if(attempt>=6||!['EPERM','EACCES','EBUSY'].includes((error as NodeJS.ErrnoException).code??''))throw error;await delay(15*2**attempt);}
    }}finally{await unlink(temporary).catch(()=>{});}
  });
  const settled=job.catch(()=>{});writes.set(path,settled);
  try{await job;}finally{if(writes.get(path)===settled)writes.delete(path);}
}

export function updateTree(preferences: Preferences, feedback: Feedback[]): Preferences {
  const result = structuredClone(preferences);
  // Two distinct liked items are needed: liking one article does not prove a lasting topic interest.
  const positives = new Map<string, Feedback[]>();
  for (const event of latestFeedback(feedback)) {
    if (event.rating !== "more" || !event.branch || event.reasonCodes?.includes('off_topic') || (event.assessment?.relevance??5)<=2) continue;
    const key = `${event.relatedTo ?? ""}\u0000${event.branch}`;
    positives.set(key, [...(positives.get(key) ?? []), event]);
  }
  for (const events of positives.values()) {
    if (events.length < 2) continue;
    const { branch, relatedTo } = events[0];
    if (!branch) continue;
    const parent = result.interests.find((interest) => interest.topic === relatedTo || interest.related.includes(relatedTo ?? ""));
    if (relatedTo && !parent) continue;
    if (parent && !parent.related.includes(branch)) parent.related.push(branch);
    if (!result.interests.some((interest) => interest.topic === branch)) result.interests.push({ topic: branch, confidence: "learned", related: [] });
  }
  return result;
}

export async function saveFeedback(root: string, id: string, rating: Feedback["rating"], reason = "", reasonCodes:unknown=[],assessment:unknown=undefined,sync?:{id:string;createdAt:string},instructionInput?:unknown): Promise<void> {
  const codes=normalizeReasonCodes(reasonCodes);
  const evaluated=normalizeAssessment(assessment);
  if (!["more", "less", "skip"].includes(rating)) throw new Error("无效的反馈类型");
  const history = await readJson<History>(`${root}/data/history.json`);
  const manual = await readJson<Candidate[]>(`${root}/data/manual-candidates.json`);
  const library = await readPlatformLibrary(root);
  const candidate = [...history.items, ...manual, ...library.items].find((item) => item.id === id || item.url === id);
  if (!candidate) throw new Error("未找到该条内容");
  const meta = history.recommendationMeta.find((item) => item.id === candidate.id);
  const feedback = await readJson<Feedback[]>(`${root}/data/feedback.json`);
  const preferences = await readJson<Preferences>(`${root}/data/preferences.json`);
  const instruction=parseInstruction(instructionInput,preferences);
  if(!sync||!feedback.some(event=>event.syncId===sync.id))feedback.push({ id: candidate.id, rating, title: candidate.title, topics: candidate.topics, reason: reason.slice(0, 1000), reasonCodes:codes, assessment:evaluated,instruction,path: meta?.path, branch: meta?.branch, relatedTo: meta?.relatedTo, createdAt: sync?.createdAt??new Date().toISOString(),...(sync?{syncId:sync.id}:{}) });
  await writeJson(`${root}/data/feedback.json`, feedback);
  await writeJson(`${root}/data/preferences.json`, updateTree(preferences, feedback));
}

export async function importCandidate(root: string, input: { url: string; title: string; description?: string; topics?: string[] }): Promise<Candidate> {
  if (typeof input.url !== "string" || typeof input.title !== "string" || !input.title.trim()) throw new Error("请填写链接与标题");
  const url = canonicalUrl(input.url);
  const host = new URL(url).hostname;
  const source = /(^|\.)bilibili\.com$/.test(host) || host === "b23.tv" ? "B站" : /(^|\.)xiaohongshu\.com$/.test(host) || host === "xhslink.com" ? "小红书" : host === "mp.weixin.qq.com" ? "微信公众号" : host;
  const candidate: Candidate = { id: candidateId(url), title: input.title.trim().slice(0, 300), url, source, publishedAt: null, description: String(input.description ?? "").slice(0, 5000), language: "zh-CN", topics: Array.isArray(input.topics) ? input.topics.filter((topic) => typeof topic === "string").slice(0, 8) : [], evidence: "user_supplied" };
  const manual = await readJson<Candidate[]>(`${root}/data/manual-candidates.json`);
  await writeJson(`${root}/data/manual-candidates.json`, [...manual.filter((item) => item.url !== url), candidate]);
  return candidate;
}
