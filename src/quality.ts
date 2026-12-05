import type {Candidate,QualityReview} from './types.ts';
import {normalizeEvidence,referenceQuotes} from './text-evidence.ts';
export function commercialSignals(candidate:Candidate) {
  const text=candidate.actualContent?.text??'';
  const expressions=[/私信.{0,12}(领取|咨询|报名|购买)/g,/(加|添加).{0,6}(微信|VX|v信)/gi,/(下单|优惠券|限时抢购|购买链接|扫码报名)/g,/(课程|资料包|训练营).{0,14}(优惠|购买|领取|报名)/g];
  const matches=[...new Set(expressions.flatMap(pattern=>[...text.matchAll(pattern)].map(match=>match[0])))].slice(0,8);
  const methodSignals=(text.match(/例如|步骤|对照|实验|参数|局限|失败|方法|原理|代码|测量/g)??[]).length;
  // Image captions can be brief while the teaching is inside the images.
  const dominant=candidate.actualContent?.kind!=='image_text'&&matches.length>=3&&methodSignals<3;
  return {matches,dominant};
}
export function validateQuality(value:unknown,candidate:Candidate):QualityReview|undefined {
  if(!value||typeof value!=='object')return;
  const review=value as QualityReview;
  if(!['specificity','evidence','originality'].every(key=>Number.isInteger(review[key as keyof QualityReview])&&Number(review[key as keyof QualityReview])>=1&&Number(review[key as keyof QualityReview])<=5))return;
  if(review.specificity<3||review.evidence<3||review.originality<2||review.specificity+review.evidence+review.originality<10)return;
  if(!['none','disclosed'].includes(review.commercial)||commercialSignals(candidate).dominant)return;
  if(typeof review.reason!=='string'||review.reason.trim().length<12)return;
  const normalize=(text:string)=>normalizeEvidence(text,candidate.actualContent?.kind==='transcript');
  const quotes=[...(Array.isArray(review.support)?review.support:[]),...referenceQuotes(review.supportRefs,candidate.actualContent!.text,candidate.actualContent?.kind==='transcript')];
  const support=quotes.filter((quote):quote is string=>typeof quote==='string'&&quote.length>=12&&quote.length<=300&&normalize(candidate.actualContent!.text).includes(normalize(quote))).slice(0,2);
  if(!support.length)return;
  return {...review,reason:review.reason.slice(0,600),support};
}
