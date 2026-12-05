import type { Candidate, Digest, DigestItem, RecommendedItem, SelectionOutcome,Preferences,Feedback } from './types.ts';
import {learningAdjustment} from './learning.ts';
import { BATCH_READING_CHARS, SECTION_TARGETS, DAILY_MAIN_MAX, DAILY_DISCOVERY_MAX } from './policy.ts';
import { platformOf } from './evidence.ts';
import {isTechnical} from './technical.ts';
import {technicalFamily,sourceKey,enrichEditorial,readingLane} from './editorial.ts';
import {instructionAdjustment} from './corrections.ts';
export const sectionOf=(item:Candidate):keyof typeof SECTION_TARGETS=>platformOf(item)==='bilibili'?'bilibili':platformOf(item)==='xiaohongshu'?'xiaohongshu':'articles';
export function splitReadingBatches(candidates:Candidate[]):Candidate[][] {
  const batches:Candidate[][]=[];let current:Candidate[]=[];let chars=0;
  for(const candidate of candidates) {
    const length=candidate.actualContent?.text.length??0;
    if(candidate.imageAssets?.length) {if(current.length)batches.push(current);current=[];chars=0;batches.push([candidate]);continue;}
    if(current.length && (chars+length>BATCH_READING_CHARS||current.length>=8)) {batches.push(current);current=[];chars=0;}
    current.push(candidate);chars+=length;
  }
  if(current.length)batches.push(current);return batches;
}
export function mergeSelections(outcomes:SelectionOutcome[],candidates:Candidate[],preferences?:Preferences,feedback:Feedback[]=[]):RecommendedItem[] {
  const candidateMap=new Map(candidates.map(item=>[item.id,item]));const pool=new Map<string,RecommendedItem>();
  for(const outcome of outcomes)for(const item of outcome.items){const original=candidateMap.get(item.id);if(original)pool.set(item.id,{...original,...item,review:original.review?.visuals?{...original.review,findings:['推荐模型已收到完整正文及全部静态图片，并返回逐图阅读依据。'],visuals:{...original.review.visuals,reviewed:item.visualEvidence?.length??0}}:original.review});}
  const score=(item:RecommendedItem)=>(item.quality??0)*10+(item.fit??0)*2+(item.language.startsWith('zh')?3:0)+(item.path==='exploration'?1:0)+learningAdjustment(item,preferences,feedback)+instructionAdjustment(item,feedback,preferences);
  const sorted=[...pool.values()].sort((a,b)=>score(b)-score(a));
  const result:RecommendedItem[]=[];const counts={articles:0,xiaohongshu:0,bilibili:0};const creators=new Map<string,number>();const seenTitles=new Set<string>();let discoveries=0;
  const technicalTarget=Math.max(0,Math.min(SECTION_TARGETS.articles,preferences?.editorial?.technicalArticles??0));
  const diversify=preferences?.editorial?.diversify===true;
  // Round-robin the sections and cap authors, so a prolific source cannot fill the whole digest.
  for(let round=0;round<6;round++)for(const section of ['articles','xiaohongshu','bilibili'] as const) {
    if(counts[section]>=SECTION_TARGETS[section])continue;
    const eligible=sorted.filter(item=>{
      const creator=item.creator??item.source;
      const title=item.title.toLowerCase().replace(/[\p{P}\s]/gu,'');
      const nonTechnical=result.filter(chosen=>sectionOf(chosen)==='articles'&&!isTechnical(chosen)).length;
      if(diversify&&section==='articles'){
        const articles=result.filter(chosen=>sectionOf(chosen)==='articles');
        if(articles.filter(chosen=>sourceKey(chosen)===sourceKey(item)).length>=2)return false;
        if(isTechnical(item)&&articles.filter(chosen=>isTechnical(chosen)&&chosen.technicalFocus?.domain===item.technicalFocus?.domain).length>=2)return false;
        if(isTechnical(item)&&technicalFamily(item)==='computing'&&articles.filter(chosen=>isTechnical(chosen)&&technicalFamily(chosen)==='computing').length>=3)return false;
      }
      return sectionOf(item)===section && !(section==='articles'&&!isTechnical(item)&&nonTechnical>=SECTION_TARGETS.articles-technicalTarget) && !result.some(chosen=>chosen.id===item.id) && !seenTitles.has(title) && (creators.get(creator)??0)<(section==='articles'?3:2) && (item.path!=='discovery'||discoveries<DAILY_DISCOVERY_MAX);
    });
    // Offer a qualified recent-channel item a slot without relaxing the quality validator.
    const needTechnical=section==='articles'&&result.filter(item=>sectionOf(item)==='articles'&&isTechnical(item)).length<technicalTarget;
    const technical=eligible.filter(isTechnical);
    const balanced=diversify?[...technical].sort((a,b)=>{
      const count=(item:RecommendedItem)=>result.filter(chosen=>sectionOf(chosen)==='articles'&&isTechnical(chosen)&&chosen.technicalFocus?.domain===item.technicalFocus?.domain).length;
      const creative=(item:RecommendedItem)=>['imaging','audio'].includes(item.technicalFocus?.domain??'');
      return Number(!creative(a))-Number(!creative(b))||count(a)-count(b)||score(b)-score(a);
    }):technical;
    const recentNews=diversify&&section==='articles'&&!result.some(item=>sectionOf(item)==='articles'&&readingLane(item)==='news')?eligible.find(item=>readingLane(item)==='news'):undefined;
    const next=(needTechnical?balanced[0]:undefined)??recentNews??(round===1?eligible.find(item=>['gem','recent','adjacent'].includes(item.discovery?.lane??'')&&(item.quality??0)>=(eligible[0]?.quality??0)):undefined)??eligible[0];
    if(!next)continue;
    result.push(next);counts[section]++;creators.set(next.creator??next.source,(creators.get(next.creator??next.source)??0)+1);seenTitles.add(next.title.toLowerCase().replace(/[\p{P}\s]/gu,''));if(next.path==='discovery')discoveries++;
  }
  let mains=0;return result.map(item=>enrichEditorial({...item,kind:sectionOf(item)==='articles'&&mains++<DAILY_MAIN_MAX?'main':'extra'}));
}
export function sectionStats(items:Candidate[],sources:Digest['sources'],batches:NonNullable<Digest['batches']> = []):NonNullable<Digest['sections']> {
  return (Object.keys(SECTION_TARGETS) as (keyof typeof SECTION_TARGETS)[]).map(key=>{
    const actual=items.filter(item=>sectionOf(item)===key).length,target=SECTION_TARGETS[key];
    const platform=key==='xiaohongshu'?'小红书':key==='bilibili'?'B站':undefined;
    const failed=platform?sources.find(source=>source.name===platform && source.status==='failed'):undefined;
    return {key,target,actual,shortfall:Math.max(0,target-actual),reason:actual>=target?'已达到本栏目标':failed?.error??(batches.some(batch=>batch.status==='failed')?'部分阅读批次失败，保留已通过校验的内容':'本次读到并通过质量、兴趣、去重和时长要求的内容不足，不凑数')};
  });
}
