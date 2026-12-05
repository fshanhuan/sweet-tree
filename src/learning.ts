import type {Assessment, Feedback, History, Interest, Preferences, RecommendedItem} from './types.ts';
import {matchesInterest} from './corrections.ts';
export const latestFeedback=(events:Feedback[])=>[...new Map([...events].sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)).map(event=>[event.id,event])).values()];
export function normalizeAssessment(value:unknown):Assessment {
  if(value===undefined)return {};
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('无效的评估');
  const result:Assessment={};
  for(const [key,rating] of Object.entries(value)){
    if(!['relevance','quality','novelty'].includes(key)||!Number.isInteger(rating)||Number(rating)<1||Number(rating)>5)throw new Error('评估分数须为1至5');
    result[key as keyof Assessment]=Number(rating);
  }
  return result;
}
function related(event:Feedback,interest:Interest){return matchesInterest(event,interest);}
export function calibrateInterests(preferences:Preferences,events:Feedback[]) {
  const latest=latestFeedback(events);
  return preferences.interests.map(interest=>{
    const samples=latest.filter(event=>related(event,interest));
    const topicPositive=samples.filter(event=>event.assessment?.relevance!==undefined?event.assessment.relevance>=4:event.rating==='more'&&!(event.reasonCodes??[]).some(code=>['ad_heavy','off_topic'].includes(code))).length;
    const topicNegative=samples.filter(event=>event.reasonCodes?.includes('off_topic')||(event.assessment?.relevance??5)<=2).length;
    const base=interest.strength??(interest.confidence==='confirmed'?4:interest.confidence==='learned'?3:2);
    const strength=Math.max(1,Math.min(5,base+Math.max(-1,Math.min(1,(topicPositive-topicNegative)*.2))));
    const depthShift=samples.reduce((sum,event)=>sum+(event.reasonCodes?.includes('too_shallow')?1:0)-(event.reasonCodes?.includes('too_hard')?1:0),0);
    return {...interest,strength:Number(strength.toFixed(1)),level:interest.level??'unknown',desiredDepth:depthShift>0?'deeper':depthShift<0?'gentler':'unchanged',samples:samples.length,topicPositive,topicNegative,masteredItems:samples.filter(event=>event.reasonCodes?.includes('mastered')).map(event=>({id:event.id,title:event.title})).slice(-12)};
  });
}
export function evaluationReport(events:Feedback[],history:{recommended:string[];items:{id:string;source:string}[]},now=new Date()) {
  const all=latestFeedback(events);const cutoff=now.getTime()-30*86_400_000;
  const recent=all.filter(event=>Date.parse(event.createdAt)>=cutoff);
  const avg=(items:Feedback[],axis:keyof Assessment)=>{const values=items.flatMap(event=>event.assessment?.[axis]===undefined?[]:[event.assessment[axis]!]);return {count:values.length,average:values.length?Number((values.reduce((a,b)=>a+b,0)/values.length).toFixed(2)):null};};
  const summarize=(items:Feedback[])=>({evaluated:items.length,more:items.filter(event=>event.rating==='more').length,less:items.filter(event=>event.rating==='less').length,skipped:items.filter(event=>event.rating==='skip').length,relevance:avg(items,'relevance'),quality:avg(items,'quality'),novelty:avg(items,'novelty')});
  const sources=new Map(history.items.map(item=>[item.id,item.source]));
  const groups=new Map<string,Feedback[]>();for(const event of recent){const source=sources.get(event.id)??'其他';groups.set(source,[...(groups.get(source)??[]),event]);}
  const reasons=new Map<string,number>();recent.forEach(event=>event.reasonCodes?.forEach(code=>reasons.set(code,(reasons.get(code)??0)+1)));
  return {windowDays:30,totalEvaluated:all.length,...summarize(recent),recommended:history.recommended.length,coverage:history.recommended.length?Number((all.filter(event=>history.recommended.includes(event.id)).length/history.recommended.length).toFixed(3)):0,smallSample:recent.length<10,axes:['relevance','quality','novelty'],bySource:[...groups].map(([source,items])=>({source,...summarize(items)})),reasons:Object.fromEntries(reasons),note:recent.length<10?'反馈少于10条，暂不判断推荐命中率。':'只统计你主动给出的反馈，未评价不等于不喜欢。'};
}
export function learningAdjustment(item:RecommendedItem,preferences?:Preferences,events:Feedback[]=[]):number {
  if(!preferences)return 0;
  const calibrated=calibrateInterests(preferences,events);
  const interest=calibrated.find(root=>matchesInterest(item,root));
  if(!interest)return 0;
  let score=(interest.strength-3)*1.5;
  const desired=interest.level==='unknown'?(interest.desiredDepth==='deeper'?'intermediate':interest.desiredDepth==='gentler'?'introductory':undefined):interest.level;
  const levels=['introductory','intermediate','advanced'];
  if(desired&&item.contentLevel&&item.contentLevel!=='unknown')score-=Math.abs(levels.indexOf(desired)-levels.indexOf(item.contentLevel))*2;
  return score;
}
