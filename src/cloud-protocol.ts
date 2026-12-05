import {normalizeReasonCodes} from './feedback-policy.ts';
import {normalizeAssessment,calibrateInterests,evaluationReport} from './learning.ts';
import type {Feedback} from './types.ts';
import {parseInstruction,feedbackEffects,activeInstructions,RULE_LABELS} from './corrections.ts';
import {weeklyEvaluation} from './evaluation.ts';
import {enrichEditorial,editorialBalance} from './editorial.ts';

export type CloudKind='feedback'|'calibration'|'interest'|'branch';
export type CloudEvent={seq:number;eventId:string;kind:CloudKind;payload:any;createdAt:string};
export type CloudCatalogItem={id:string;title:string;source:string;topics:string[];path?:string;branch?:string;relatedTo?:string};
export type CloudSnapshot={version:1;publishedAt:string;cursor:number;state:any;catalog:CloudCatalogItem[];translations:Record<string,any>};
export function validateCloudSnapshot(value:unknown):CloudSnapshot {
  const data=value as CloudSnapshot;
  if(!data||data.version!==1||!Number.isSafeInteger(data.cursor)||data.cursor<0||!data.state?.digest||!Array.isArray(data.state.digest.items)||data.state.digest.items.length>100||!Array.isArray(data.catalog)||!data.translations||typeof data.translations!=='object'||!Array.isArray(data.state.feedback)||!Array.isArray(data.state.preferences?.interests)||!Number.isFinite(Date.parse(data.publishedAt)))throw new Error('上传的简报格式不完整');
  for(const item of data.state.digest.items){if(!/^[a-f0-9]{16}$/.test(item.id)||typeof item.title!=='string'||item.actualContent?.text||item.imageAssets)throw new Error('上传内容包含无效条目或本地阅读材料');if(item.translation){const translated=data.translations[item.id];if(!translated||translated.sourceHash!==item.translation.sourceHash||translated.coverage!=='full_extracted_text'||!Array.isArray(translated.segments))throw new Error('中文译文缺失，保留上一份云端简报');}}
  for(const [id,translation] of Object.entries(data.translations)){if(!/^[a-f0-9]{16}$/.test(id)||typeof translation.sourceText!=='string'||!Array.isArray(translation.segments)||translation.segments.length>2000||!translation.segments.length)throw new Error('译文格式不完整');let end=0;for(const segment of translation.segments){if(segment.start!==end||!Number.isSafeInteger(segment.end)||segment.end<=end||segment.end>translation.sourceText.length||typeof segment.text!=='string')throw new Error('译文正文覆盖不完整');end=segment.end;}if(end!==translation.sourceText.length)throw new Error('译文未完整覆盖正文');}
  return data;
}
export function normalizeCloudMutation(kind:string,value:any,state:any,catalog:CloudCatalogItem[]):{kind:CloudKind;payload:any} {
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('提交内容无效');
  if(kind==='feedback'){
    const item=catalog.find(item=>item.id===value.id);if(!item)throw new Error('未找到这条推荐');if(!['more','less','skip'].includes(value.rating))throw new Error('反馈类型无效');
    return {kind,payload:{id:item.id,rating:value.rating,reason:typeof value.reason==='string'?value.reason.slice(0,1000):'',reasonCodes:normalizeReasonCodes(value.reasonCodes),assessment:normalizeAssessment(value.assessment),instruction:parseInstruction(value.instruction,state.preferences),title:item.title,topics:item.topics,path:item.path,branch:item.branch,relatedTo:item.relatedTo}};
  }
  if(kind==='calibration'){
    if(!state.preferences.interests.some((item:any)=>item.topic===value.topic)||!Number.isInteger(value.strength)||value.strength<1||value.strength>5||!['unknown','introductory','intermediate','advanced'].includes(value.level))throw new Error('兴趣设置无效');return {kind,payload:{topic:value.topic,strength:value.strength,level:value.level}};
  }
  if(kind==='interest'){
    if(typeof value.topic!=='string'||!value.topic.trim()||value.topic.trim().length>100)throw new Error('请输入1至100字的兴趣');return {kind,payload:{topic:value.topic.trim()}};
  }
  if(kind==='branch'){
    if(!state.hypotheses.some((item:any)=>item.id===value.id)||!['accept','dismiss'].includes(value.decision))throw new Error('探索分支无效');return {kind,payload:{id:value.id,decision:value.decision}};
  }
  throw new Error('手机端未开放该操作');
}
export function applyCloudEvent(state:any,event:CloudEvent):void {
  const value=event.payload;
  if(event.kind==='feedback'){if(!state.feedback.some((item:Feedback)=>item.syncId===event.eventId))state.feedback.push({...value,createdAt:event.createdAt,syncId:event.eventId});}
  if(event.kind==='calibration'){const interest=state.preferences.interests.find((item:any)=>item.topic===value.topic);if(interest)Object.assign(interest,{strength:value.strength,level:value.level,confidence:'confirmed'});}
  if(event.kind==='interest'&&!state.preferences.interests.some((item:any)=>item.topic===value.topic))state.preferences.interests.push({topic:value.topic,confidence:'confirmed',related:[]});
  if(event.kind==='branch'){
    const branch=state.hypotheses.find((item:any)=>item.id===value.id);if(branch){branch.status=value.decision==='accept'?'accepted':'dismissed';branch.updatedAt=event.createdAt;if(value.decision==='accept'){const parent=state.preferences.interests.find((item:any)=>item.topic===branch.parent);if(parent&&!parent.related.includes(branch.topic))parent.related.push(branch.topic);if(!state.preferences.interests.some((item:any)=>item.topic===branch.topic))state.preferences.interests.push({topic:branch.topic,confidence:'learned',related:[],strength:3,level:'unknown'});}}
  }
}
export function cloudView(snapshot:CloudSnapshot,events:CloudEvent[],catalog:CloudCatalogItem[]):any {
  const state=structuredClone(snapshot.state);for(const event of events)applyCloudEvent(state,event);
  state.feedbackPreviewAvailable=true;
  const day=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Shanghai',weekday:'short'}).format(new Date());const weekday=!['Sat','Sun'].includes(day);state.videoPolicy={weekday,maxSeconds:weekday?3600:null,timezone:'Asia/Shanghai',sort:'duration_asc'};
  if(weekday)state.digest.items=state.digest.items.filter((item:any)=>{const video=item.platform==='bilibili'||/^https?:\/\/(?:[^/]+\.)?bilibili\.com\//.test(item.url??'')||item.review?.kind==='video'||item.actualContent?.kind==='transcript';return !video||(Number.isFinite(item.durationSeconds)&&item.durationSeconds>0&&item.durationSeconds<=3600);});
  state.remote=true;state.cloud={publishedAt:snapshot.publishedAt,pendingFeedback:events.length};state.generating=false;state.lastError='';state.calibration=calibrateInterests(state.preferences,state.feedback);
  state.evaluation=evaluationReport(state.feedback,{recommended:catalog.map(item=>item.id),items:catalog});state.weeklyEvaluation=weeklyEvaluation(state.feedback,state.deliveries??[]);state.feedbackEffects=state.feedback.map((event:Feedback)=>({id:event.id,createdAt:event.createdAt,effects:feedbackEffects(event)}));state.preferenceRules=activeInstructions(state.feedback).map(entry=>({...entry,effect:RULE_LABELS[entry.rule.axis+':'+entry.rule.value]}));state.editorialBalance=editorialBalance(state.digest.items);return state;
}
