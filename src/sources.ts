import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import type { Candidate, Collection, SourceStatus } from "./types.ts";
import { readPlatformLibrary } from "./evidence.ts";
import { collectBilibili } from "./bilibili.ts";
import { collectXiaohongshu } from './xiaohongshu.ts';
import {JSDOM} from 'jsdom';
import {collectFeed} from './feed-reader.ts';

export type FeedConfig = { name: string; url: string; language: string; topics: string[];group?:string;technical?:boolean; format?: "rss" | "newsnow"|'html';selector?:string;fallbacks?:{url:string;format?:'rss'|'newsnow'|'html'}[] };
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_" });

function asArray<T>(value: T | T[] | undefined): T[] {
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}

export function canonicalUrl(value: string): string {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("链接必须是 HTTP(S) URL");
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) if (key.startsWith("utm_")) url.searchParams.delete(key);
  if (/(^|\.)(bilibili|xiaohongshu)\.com$/.test(url.hostname)) {
    for (const key of ["xsec_token", "xsec_source", "spm_id_from", "vd_source", "trackid"]) url.searchParams.delete(key);
  }
  return url.href;
}

export const candidateId = (url: string): string => createHash("sha256").update(canonicalUrl(url)).digest("hex").slice(0, 16);
const textValue = (value: any): string => typeof value === "string" ? value : String(value?.["#text"] ?? "");
const plainText = (value: any): string => textValue(value).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

export function parseFeed(xml: string, feed: FeedConfig): Candidate[] {
  if (XMLValidator.validate(xml) !== true) throw new Error("无效的 XML 来源");
  const document = parser.parse(xml);
  if (!document.rss?.channel && !document.feed) throw new Error("来源不是 RSS 或 Atom");
  const entries = asArray<any>(document.rss?.channel?.item ?? document.feed?.entry);
  const candidates: Candidate[] = [];
  for (const entry of entries.slice(0, 18)) {
    const links = asArray<any>(entry.link);
    const link = links.find((item) => typeof item === "string" || !item?.["@_rel"] || item["@_rel"] === "alternate");
    const rawUrl = typeof link === "string" ? link : link?.["@_href"];
    const title = plainText(entry.title);
    if (!rawUrl || !title) continue;
    try {
      const url = canonicalUrl(new URL(rawUrl, feed.url).href);
      const timestamp = Date.parse(textValue(entry.pubDate ?? entry.published ?? entry.updated));
      candidates.push({
        id: candidateId(url), title: title.slice(0, 300), url, source: feed.name,
        publishedAt: Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null,
        description: plainText(entry.description ?? entry.summary ?? entry["content:encoded"] ?? entry.content).slice(0, 1800),
        language: feed.language, topics: feed.topics, evidence: "feed_excerpt",technicalCandidate:feed.technical,
      });
    } catch { /* Skip malformed item URLs. */ }
  }
  return candidates;
}

function safeNetworkError(error: unknown): string {
  const candidate = error as { name?: string; cause?: { code?: string } };
  return candidate.cause?.code ?? candidate.name ?? "NetworkError";
}

// Aggregators discover links only. The reader must still fetch the original article.
export function parseAggregation(json: string, feed: FeedConfig): Candidate[] {
  const data = JSON.parse(json);
  if (!["success", "cache"].includes(data.status) || !Array.isArray(data.items)) throw new Error("无效的聚合来源");
  return data.items.slice(0, 30).flatMap((entry: any) => {
    if (typeof entry.title !== "string" || typeof entry.url !== "string") return [];
    try {
      const url = canonicalUrl(entry.url);
      const timestamp = Date.parse(entry.extra?.date);
      return [{id:candidateId(url),title:entry.title.slice(0,300),url,source:feed.name,publishedAt:Number.isFinite(timestamp)?new Date(timestamp).toISOString():null,description:"",language:feed.language,topics:feed.topics,evidence:"feed_excerpt" as const}];
    } catch { return []; }
  });
}

export function parseHtmlFeed(html:string,feed:FeedConfig):Candidate[] {
  const dom=new JSDOM(html,{url:feed.url});
  try{
    const found=new Map<string,Candidate>();
    for(const node of dom.window.document.querySelectorAll(feed.selector??'article h2 a, article h3 a')){
      const anchor=node as HTMLAnchorElement;const title=anchor.textContent?.replace(/\s+/g,' ').trim();if(!title||title.length<8||!anchor.href)continue;
      try{const url=canonicalUrl(anchor.href);const parsed=new URL(url);if(parsed.hostname!==new URL(feed.url).hostname||/\/(?:tag|category|author|u)\//.test(parsed.pathname)||parsed.pathname==='/')continue;found.set(url,{id:candidateId(url),url,title:title.slice(0,300),source:feed.name,language:feed.language,topics:feed.topics,publishedAt:null,description:'',evidence:'feed_excerpt'});}catch{}
      if(found.size>=18)break;
    }
    if(!found.size)throw new Error('页面没有可识别的文章链接');return [...found.values()];
  }finally{dom.window.close();}
}

export async function collectCandidates(root: string): Promise<Collection> {
  const configs = JSON.parse(await readFile(`${root}/sources.json`, "utf8")) as FeedConfig[];
  const manual = JSON.parse(await readFile(`${root}/data/manual-candidates.json`, "utf8")) as Candidate[];
  const library = await readPlatformLibrary(root);
  const [results,bilibili,xiaohongshu] = await Promise.all([Promise.all(configs.map(feed=>collectFeed(root,feed))),collectBilibili(root),collectXiaohongshu(root)]);
  await import('./store.ts').then(({writeJson})=>writeJson(`${root}/data/source-health.json`,{checkedAt:new Date().toISOString(),sources:results.map(result=>result.status)}));
  const unique = new Map<string, Candidate>();
  for (const candidate of [...results.flatMap((result) => result.items), ...bilibili.items,...xiaohongshu.items, ...manual, ...library.items]) {
    const url = canonicalUrl(candidate.url);
    unique.set(url, { ...candidate, url, id: candidateId(url) });
  }
  return { candidates: [...unique.values()], sources: [...results.map((result) => result.status),bilibili.status,xiaohongshu.status] };
}

export async function loadCandidates(root: string): Promise<Candidate[]> {
  return (await collectCandidates(root)).candidates;
}
