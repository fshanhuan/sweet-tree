import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { Readability } from "@mozilla/readability";
import { JSDOM } from "jsdom";
import type { Candidate } from "./types.ts";
import { platformOf } from "./evidence.ts";
import { MAX_READING_CHARS, READING_LIMIT } from "./policy.ts";
import { readJson, writeJson } from "./store.ts";
import {access} from 'node:fs/promises';
import { readBilibili, hydrateBilibiliMetadata } from "./bilibili.ts";
import { videoExclusion } from './video-policy.ts';
import { readXiaohongshu } from './xiaohongshu.ts';

export const contentHash = (text: string): string => createHash("sha256").update(text).digest("hex");
export const normalizedText = (text: string): string => text.replace(/\s+/g, " ").trim();
export const ARTICLE_READER_VERSION=3;
export function decodeDocument(bytes:Uint8Array,contentType=''):string {
  const prefix=new TextDecoder().decode(bytes.slice(0,4096));
  const encoding=/charset\s*=\s*["']?\s*([a-z0-9_-]+)/i.exec(contentType)?.[1]??/charset\s*=\s*["']?\s*([a-z0-9_-]+)/i.exec(prefix)?.[1]??'utf-8';
  return new TextDecoder(/gb2312|gbk/i.test(encoding)?'gb18030':encoding).decode(bytes);
}
export function contentLanguage(text: string): string {
  const han=(text.match(/\p{Script=Han}/gu) ?? []).length;
  const letters=(text.match(/\p{L}/gu) ?? []).length;
  return han >= 30 && han / Math.max(1,letters) > 0.15 ? "zh-CN" : "en";
}

export function extractArticleDocument(html: string, url: string):{text:string;codeRanges:NonNullable<Candidate['actualContent']>['codeRanges'];readerVersion:number} {
  const dom = new JSDOM(html, { url });
  try {
    const video=dom.window.document.querySelector('video, iframe[src*="youtube.com/embed/"], iframe[src*="player.vimeo.com"], [data-src*="youtube.com/embed/"], [data-src*="player.vimeo.com"]');
    const article = new Readability(dom.window.document, { charThreshold: 200 }).parse();
    if(!article?.content)throw new Error('正文不足或提取失败');
    const fragment=JSDOM.fragment(article.content);let text='';const codeRanges:NonNullable<NonNullable<Candidate['actualContent']>['codeRanges']>=[];
    const blockBreak=()=>{if(text&&!text.endsWith('\n\n'))text+='\n\n';};
    const walk=(node:Node)=>{
      if(node.nodeType===3){const value=node.textContent?.replace(/\s+/g,' ')??'';if(value.trim())text+=value;else if(value&&text&&!/\s$/.test(text))text+=' ';return;}
      if(node.nodeType!==1&&node.nodeType!==11)return;const element=node as Element;const name=element.tagName??'';
      if(['SCRIPT','STYLE','NAV','BUTTON','FORM','SVG'].includes(name))return;
      if(name==='PRE'||name==='CODE'){
        if(name==='PRE')blockBreak();const start=text.length;text+=node.textContent??'';if(text.length>start)codeRanges.push({start,end:text.length,kind:name==='PRE'?'block':'inline'});if(name==='PRE')blockBreak();return;
      }
      const block=/^(P|DIV|SECTION|H[1-6]|LI|BLOCKQUOTE|TABLE|TR|UL|OL)$/.test(name);if(block)blockBreak();if(name==='BR')text+='\n';
      for(const child of node.childNodes)walk(child);if(name==='TD'||name==='TH')text+='\t';if(block)blockBreak();
    };
    walk(fragment);
    if (text.length < 200) throw new Error("正文不足或提取失败");
    if(text.length<800 && video) throw new Error('此页主要是视频入口，只有简短导语；未取得视频实际内容');
    if (text.length > 80_000) throw new Error("正文超出本轮阅读预算，保留待处理而不截取冒充全文");
    if (/^(请登录|登录后查看|Access denied|Just a moment|验证)/i.test(text) || /enable javascript|checking your browser|verify you are human/i.test(text.slice(0, 700))) throw new Error("登录或验证页面，未获得正文");
    return {text,codeRanges,readerVersion:ARTICLE_READER_VERSION};
  } finally { dom.window.close(); }
}
export const extractArticle=(html:string,url:string)=>extractArticleDocument(html,url).text;

function publicAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const [a, b] = address.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127));
  }
  return !/^(::|fc|fd|fe[89ab])/i.test(address);
}

export async function fetchArticle(url: string): Promise<{ text: string; url: string;readerVersion:number;codeRanges:NonNullable<Candidate['actualContent']>['codeRanges'] }> {
  let target = new URL(url);
  for (let redirects = 0; redirects < 5; redirects++) {
    if (!["https:", "http:"].includes(target.protocol) || target.username || target.password) throw new Error("不支持的正文地址");
    const addresses = await lookup(target.hostname, { all: true });
    if (!addresses.length || addresses.some(({ address }) => !publicAddress(address))) throw new Error("正文地址不在公网");
    const response = await fetch(target, { redirect: "manual", signal: AbortSignal.timeout(12_000), headers: { 'User-Agent': 'DailyCurator/0.2 (personal article reader)', Accept: 'text/html,application/xhtml+xml' } });
    if (response.status >= 300 && response.status < 400 && response.headers.get("location")) { target = new URL(response.headers.get("location")!, target); await response.body?.cancel(); continue; }
    if (!response.ok) throw new Error(`正文 HTTP ${response.status}`);
    if (!/html|xml/.test(response.headers.get("content-type") ?? "")) throw new Error("不是可读取的文章页面");
    const reader = response.body?.getReader();
    if (!reader) throw new Error("正文为空");
    const chunks: Uint8Array[] = []; let length = 0;
    while (true) { const part = await reader.read(); if (part.done) break; length += part.value.length; if (length > 3_000_000) { await reader.cancel(); throw new Error("网页过大"); } chunks.push(part.value); }
    return { ...extractArticleDocument(decodeDocument(Buffer.concat(chunks),response.headers.get('content-type')??''), target.href), url: target.href };
  }
  throw new Error("正文重定向次数过多");
}

export function chooseReadingQueue(candidates: Candidate[], interests: string[]): Candidate[] {
  const terms = [...new Set([...interests, '摄影','调色','和弦','音乐','编曲','开源','AI','人工智能','芯片','机器人','原理','设计','科学','学习','数据','钢琴'])];
  const score = (item: Candidate): number => (item.language.startsWith('zh') ? 30 : 0) + terms.reduce((sum, term) => sum + ((`${item.title} ${item.description}`).toLowerCase().includes(term.toLowerCase()) ? 4 : 0), 0);
  const sorted = candidates.filter(item=>!videoExclusion(item) || (platformOf(item)==='bilibili' && item.durationSeconds===undefined)).sort((a,b) => score(b)-score(a));
  const platformQueue=(platform:string)=>{
    const items=sorted.filter(item=>platformOf(item)===platform);
    const groups=new Map<string,Candidate[]>();for(const item of items){const key=(item.discovery?.root??item.topics[0]??'其他')+'/'+(item.discovery?.lane??'core');groups.set(key,[...(groups.get(key)??[]),item]);}
    const gems=items.filter(item=>item.discovery?.lane==='gem').slice(0,2);
    const queue:Candidate[]=[...gems];for(let i=0;i<8;i++)for(const group of groups.values())if(group[i]&&!queue.some(item=>item.id===group[i].id))queue.push(group[i]);return queue.slice(0,12);
  };
  const technicalGroups=new Map<string,Candidate[]>();for(const item of sorted.filter(item=>item.technicalCandidate&&!platformOf(item))){technicalGroups.set(item.source,[...(technicalGroups.get(item.source)??[]),item]);}
  const technical:Candidate[]=[];for(let i=0;i<3;i++)for(const items of technicalGroups.values())if(items[i]&&technical.length<12)technical.push(items[i]);
  const creativeGroups=['摄影','音乐'].map(topic=>sorted.filter(item=>!platformOf(item)&&item.topics.some(value=>value.includes(topic))));
  const creative:Candidate[]=[];for(let i=0;i<3;i++)for(const items of creativeGroups)if(items[i]&&!creative.some(item=>item.id===items[i].id))creative.push(items[i]);
  const reserved=[...new Map([...platformQueue('bilibili'),...platformQueue('xiaohongshu'),...creative,...technical].map(item=>[item.id,item])).values()];
  const reservedIds=new Set(reserved.map(item=>item.id));
  const groups = new Map<string,Candidate[]>();
  for (const item of sorted.filter(item=>!reservedIds.has(item.id))) {
    const group=groups.get(item.source) ?? [];
    if(group.length<7) group.push(item);
    groups.set(item.source,group);
  }
  const queue: Candidate[]=[...reserved];
  // Give music, photography and less prolific sources a reading opportunity too.
  for(let round=0;round<7 && queue.length<READING_LIMIT;round++) {
    for(const group of groups.values()) {
      if(group[round]) queue.push(group[round]);
      if(queue.length===READING_LIMIT) break;
    }
  }
  return queue;
}

export async function prepareReading(root: string, queue: Candidate[],onProgress?:(current:number,total:number,title:string)=>Promise<void>) {
  const failures: { id: string; title: string; reason: string }[] = [];
  const result: (Candidate | undefined)[] = new Array(queue.length);
  let next = 0,completed=0;
  await Promise.all(Array.from({length:4},async()=>{
    while (next < queue.length) {
      const index = next++; let candidate = queue[index];
      try {
        if(platformOf(candidate)==='bilibili') candidate=await hydrateBilibiliMetadata(root,candidate);
        const excluded=videoExclusion(candidate);
        if(excluded) throw new Error(excluded);
        if (candidate.actualContent?.coverage === 'full_text' && candidate.actualContent.sha256 === contentHash(candidate.actualContent.text)) { result[index]={...candidate,language:contentLanguage(candidate.actualContent.text)}; continue; }
        if (platformOf(candidate)==='bilibili') {
          let reviewed:Candidate|undefined;
          try {
            const cached=await readJson<Candidate>(`${root}/.runtime/bilibili/${candidate.id}.json`);
            if(cached.actualContent?.coverage==='full_text' && cached.actualContent.sha256===contentHash(cached.actualContent.text) && Date.now()-Date.parse(cached.actualContent.fetchedAt)<3*86_400_000) reviewed={...candidate,actualContent:cached.actualContent,review:cached.review};
          } catch {}
          if(!reviewed) { reviewed=await readBilibili(root,candidate); await writeJson(`${root}/.runtime/bilibili/${candidate.id}.json`,reviewed); }
          result[index]=reviewed; continue;
        }
        if (platformOf(candidate)==='xiaohongshu') {
          try{const cached=await readJson<Candidate>(`${root}/.runtime/xhs/${candidate.id}.json`);if(cached.actualContent?.coverage==='full_text'&&cached.actualContent.sha256===contentHash(cached.actualContent.text)&&Date.now()-Date.parse(cached.actualContent.fetchedAt)<3*86_400_000&&cached.imageAssets?.length){await Promise.all(cached.imageAssets.map(asset=>access(asset.path)));result[index]={...candidate,publishedAt:cached.publishedAt,actualContent:cached.actualContent,imageAssets:cached.imageAssets,review:cached.review};continue;}}catch{}
          result[index]=await readXiaohongshu(root,candidate);continue;
        }
        let actualContent: NonNullable<Candidate['actualContent']> | undefined;
        try {
          const cached = await readJson<NonNullable<Candidate['actualContent']>>(`${root}/.runtime/articles/${candidate.id}.json`);
          // Recheck short pages for embedded videos; their introductions are not the video content.
          if (cached.readerVersion===ARTICLE_READER_VERSION&&cached.text.length>=800 && !cached.text.includes('\ufffd') && Date.now()-Date.parse(cached.fetchedAt)<3*86_400_000 && cached.sha256===contentHash(cached.text)) actualContent=cached;
        } catch {}
        if (!actualContent) {
          const article = await fetchArticle(candidate.url);
          actualContent = {text:article.text,kind:'article',fetchedAt:new Date().toISOString(),sha256:contentHash(article.text),url:article.url,coverage:'full_text',readerVersion:article.readerVersion,codeRanges:article.codeRanges};
          await writeJson(`${root}/.runtime/articles/${candidate.id}.json`,actualContent);
        }
        result[index]={...candidate,actualContent,language:contentLanguage(actualContent.text)};
      } catch (error) { failures.push({id:candidate.id,title:candidate.title,reason:error instanceof Error ? error.message : '正文读取失败'}); }
      finally {completed++;try{await onProgress?.(completed,queue.length,candidate.title);}catch{/* Progress is best-effort and cannot invalidate a completed content read. */}}
    }
  }));
  let chars = 0;
  const available = result.filter((item): item is Candidate => Boolean(item));
  const supplied = available.filter((item)=>{
    const length=item.actualContent!.text.length;
    if(chars+length>MAX_READING_CHARS) { failures.push({id:item.id,title:item.title,reason:'本轮总阅读预算不足，未送入推荐模型'}); return false; }
    chars+=length; return true;
  });
  return { candidates:supplied, attempted:queue.length, available:available.length, failures };
}
