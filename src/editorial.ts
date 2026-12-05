import type {Candidate,DigestItem,RecommendedItem} from './types.ts';
import {normalizeEvidence} from './text-evidence.ts';

export const DOMAIN_NAMES:Record<string,string>={software:'软件工程',ai:'AI工程',hardware:'硬件与嵌入式',data:'数据与算法',imaging:'摄影与影像技术',audio:'音乐与音频技术'};
export const technicalFamily=(item:DigestItem)=>['imaging','audio'].includes(item.technicalFocus?.domain??'')?item.technicalFocus!.domain:'computing';
export const sourceKey=(item:Candidate)=>{try{return new URL(item.url).hostname.toLowerCase().replace(/^www\./,'');}catch{return item.source;}};
export function validateReadingPurpose(value:unknown,candidate:Candidate):DigestItem['readingPurpose']|undefined {
  const v=value as NonNullable<DigestItem['readingPurpose']>;if(!v||!['news','evergreen'].includes(v.kind)||typeof v.reason!=='string'||v.reason.trim().length<12)return;
  const support=(Array.isArray(v.support)?v.support:[v.support]).find((text:unknown):text is string=>typeof text==='string'&&text.length>=12&&text.length<=300&&normalizeEvidence(candidate.actualContent?.text??'').includes(normalizeEvidence(text)));
  if(!support)return;return {kind:v.kind,reason:v.reason.slice(0,300),support};
}
export function validateContentTraits(value:unknown,candidate:Candidate):DigestItem['contentTraits'] {
  if(!Array.isArray(value))return [];
  return value.flatMap((v:any)=>{if(!v||!['principles','practical','tool_intro','buying'].includes(v.kind))return [];const support=(Array.isArray(v.support)?v.support:[v.support]).find((text:unknown)=>typeof text==='string'&&text.length>=12&&text.length<=300&&normalizeEvidence(candidate.actualContent?.text??'').includes(normalizeEvidence(text)));return support?[{kind:v.kind,support}]:[];}).slice(0,4);
}
export function readingLane(item:Candidate&DigestItem,now=new Date()):'news'|'evergreen'|'archive'|'unknown'{
  const kind=item.readingPurpose?.kind??(item.contentCategory==='news'?'news':undefined);
  if(!kind)return 'unknown';if(kind==='evergreen')return 'evergreen';
  const published=item.publishedAt?Date.parse(item.publishedAt):NaN;const age=now.getTime()-published;
  return Number.isFinite(published)&&age>=0&&age<=7*86400_000?'news':'archive';
}
// Conservative migration of cached, already read content; an unclassified item stays unknown.
export function enrichEditorial<T extends Candidate&DigestItem>(item:T):T {
  if(item.readingPurpose||!item.actualContent?.text)return item;
  if(item.contentCategory==='news')return item;
  const text=item.actualContent.text;const pattern=/(?:原理|教程|参数|算法|配置|曲线|频率|采样|和声|构图|布光|函数|误差|推导|步骤|回溯|protocol|algorithm|configuration|sampling|frequency|tutorial|implementation|def |function )/i;
  if(/发布|宣布|融资|收购|\bwill\b|\bannounc|\blaunch|\bunveil/i.test(item.title)){const passage=text.split(/\n\s*\n/).find(part=>part.length>=20);if(passage)return {...item,readingPurpose:{kind:'news',reason:'标题与正文呈现事件或发布动态；近期与背景消息按来源日期区分，不改写发布时间。',support:passage.slice(0,180)}};}
  const paragraph=text.split(/\n\s*\n/).find(part=>part.length>=20&&pattern.test(part));
  if(!paragraph)return item;
  return {...item,readingPurpose:{kind:'evergreen',reason:'正文包含可反复学习的方法或原理，按长期阅读材料展示；未将其认定为当日新闻。',support:paragraph.slice(0,180)}};
}
export function editorialBalance(items:RecommendedItem[]){
  const articles=items.filter(item=>{try{return !/bilibili\.com|xiaohongshu\.com/.test(new URL(item.url).hostname)&&!item.platform;}catch{return true;}});
  const counts:Record<string,number>={};for(const item of articles)if(item.technicalFocus)counts[item.technicalFocus.domain]=(counts[item.technicalFocus.domain]??0)+1;
  return {domains:counts,sources:new Set(articles.map(sourceKey)).size,note:'文章同一来源最多2篇；同一技术方向最多2篇，计算类合计最多3篇。合格的影像与音频方法优先获得技术席位，不降低质量凑比例。'};
}
