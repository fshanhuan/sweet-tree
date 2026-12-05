import {createHash,randomBytes} from 'node:crypto';
import {readJson,writeJson,saveFeedback} from './store.ts';
import {loadArticleTranslation} from './translation.ts';
import {decideBranch} from './branches.ts';
import {shareState} from './share-access.ts';
import {validateCloudSnapshot,type CloudSnapshot,type CloudEvent} from './cloud-protocol.ts';
import type {Digest,Feedback,History,Preferences} from './types.ts';
import {ProxyAgent,fetch as proxyFetch} from 'undici';
import {deliveryHistory} from './delivery-store.ts';
import {enrichEditorial} from './editorial.ts';

export type CloudConfig={version:1;enabled:boolean;origin:string;uploadKey:string;readerKey:string;sessionSecret:string;proxyUrl?:string};
export const newCloudConfig=():CloudConfig=>({version:1,enabled:false,origin:'',uploadKey:randomBytes(32).toString('base64url'),readerKey:randomBytes(32).toString('base64url'),sessionSecret:randomBytes(32).toString('base64url')});
export async function loadCloudConfig(root:string):Promise<CloudConfig|null>{
  let config:CloudConfig;try{config=await readJson(`${root}/.runtime/cloud-config.json`);}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return null;throw error;}
  if(config.version!==1||typeof config.enabled!=='boolean'||![config.uploadKey,config.readerKey,config.sessionSecret].every(key=>/^[A-Za-z0-9_-]{43}$/.test(key??'')))throw new Error('云端同步配置无效');
  if(config.origin){const url=new URL(config.origin);if(url.origin!==config.origin||url.protocol!=='https:'||url.username||url.password)throw new Error('云端地址无效');}return config;
}
async function call(config:CloudConfig,path:string,init:RequestInit={},request=fetch):Promise<any>{
  const proxy=request===fetch&&config.proxyUrl?new ProxyAgent(config.proxyUrl):undefined;
  const perform=proxy?proxyFetch as unknown as typeof fetch:request;
  try{const response=await perform(config.origin+path,{...init,headers:{Authorization:'Bearer '+config.uploadKey,'Content-Type':'application/json'},signal:AbortSignal.timeout(60_000),...(proxy?{dispatcher:proxy}:{})});const payload=await response.json();if(!response.ok)throw new Error(`云端同步失败（${response.status}）：${payload.error??'请检查网络'}`);return payload;}finally{await proxy?.close();}
}
type Cursor={seq:number};
export async function applyRemoteEvent(root:string,event:CloudEvent):Promise<void>{
  if(!Number.isSafeInteger(event.seq)||event.seq<1||!/^[a-f0-9-]{36}$/.test(event.eventId)||!Number.isFinite(Date.parse(event.createdAt)))throw new Error('云端反馈记录无效');
  const value=event.payload;
  if(event.kind==='feedback')await saveFeedback(root,value.id,value.rating,value.reason,value.reasonCodes,value.assessment,{id:event.eventId,createdAt:event.createdAt},value.instruction);
  else if(event.kind==='branch')await decideBranch(root,value.id,value.decision);
  else if(event.kind==='interest'||event.kind==='calibration'){
    const preferences=await readJson<Preferences>(`${root}/data/preferences.json`);
    if(event.kind==='interest'){if(typeof value.topic!=='string'||!value.topic.trim()||value.topic.length>100)throw new Error('云端兴趣记录无效');if(!preferences.interests.some(item=>item.topic===value.topic))preferences.interests.push({topic:value.topic,confidence:'confirmed',related:[]});}
    else {if(!Number.isInteger(value.strength)||value.strength<1||value.strength>5||!['unknown','introductory','intermediate','advanced'].includes(value.level))throw new Error('云端兴趣强度记录无效');const item=preferences.interests.find(item=>item.topic===value.topic);if(!item)throw new Error('云端兴趣节点尚未在本机找到');Object.assign(item,{strength:value.strength,level:value.level,confidence:'confirmed'});}
    await writeJson(`${root}/data/preferences.json`,preferences);
  }else throw new Error('不支持的云端反馈类型');
}
export async function pullCloudEvents(root:string,request=fetch):Promise<number>{
  const config=await loadCloudConfig(root);if(!config?.enabled||!config.origin)return 0;
  let cursor:Cursor;try{cursor=await readJson(`${root}/.runtime/cloud-cursor.json`);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;cursor={seq:0};}let applied=0;
  for(let page=0;page<10;page++){
    const result=await call(config,'/sync/events?after='+cursor.seq+'&protocol=8',{},request);if(!Array.isArray(result.events))throw new Error('云端反馈响应无效');
    for(const event of result.events as CloudEvent[]){if(event.seq<=cursor.seq)throw new Error('云端反馈顺序无效');await applyRemoteEvent(root,event);cursor={seq:event.seq};await writeJson(`${root}/.runtime/cloud-cursor.json`,cursor);applied++;}
    if(!result.hasMore)return applied;
  }throw new Error('云端反馈较多，将在下一次继续同步');
}
export async function buildCloudSnapshot(root:string):Promise<CloudSnapshot>{
  const [digest,preferences,feedback,history,schedule,sourceCatalog]=await Promise.all([readJson<Digest>(`${root}/output/latest.json`),readJson<Preferences>(`${root}/data/preferences.json`),readJson<Feedback[]>(`${root}/data/feedback.json`),readJson<History>(`${root}/data/history.json`),readJson(`${root}/data/schedule.json`),readJson(`${root}/sources.json`)]);
  const hypotheses=await readJson(`${root}/data/branch-hypotheses.json`).catch(()=>[]),discovery=await readJson(`${root}/data/discovery-plan.json`).catch(()=>null);
  const cursor=await readJson<Cursor>(`${root}/.runtime/cloud-cursor.json`).catch(error=>{if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;return {seq:0};});
  const state=shareState({digest,preferences,feedback,hypotheses,discovery,schedule,sourceCatalog,bilibili:{connected:true},xiaohongshu:{connected:true},generating:false,lastError:'',videoPolicy:{weekday:true,sort:'duration_asc'}});
  state.digest.items=digest.items.map(enrichEditorial).map(item=>{const {imageAssets,creatorId,...safe}=item;return {...safe,actualContent:item.actualContent?{sha256:item.actualContent.sha256,kind:item.actualContent.kind,coverage:item.actualContent.coverage}:undefined};});
  state.deliveries=await deliveryHistory(root,history);
  state.editorialVersion=8;
  delete state.preferences.favoriteSignals;delete state.preferences.examples;state.cloud={publishedAt:new Date().toISOString()};const translations:Record<string,any>={};
  for(const item of digest.items.filter(item=>item.translation)){
    const translated=await loadArticleTranslation(root,item);translations[item.id]={title:item.title,titleZh:translated.titleZh,source:item.source,url:item.url,sourceText:item.actualContent!.text,sourceHash:translated.sourceHash,translatedAt:translated.createdAt,coverage:translated.coverage,segments:translated.items};
  }
  const catalog=history.items.map(item=>{const meta=history.recommendationMeta.find(entry=>entry.id===item.id);return {id:item.id,title:item.title,source:item.source,topics:item.topics,path:meta?.path,branch:meta?.branch,relatedTo:meta?.relatedTo};});
  return validateCloudSnapshot({version:1,publishedAt:new Date().toISOString(),cursor:cursor.seq,state,catalog,translations});
}
export async function publishCloudLatest(root:string,request=fetch):Promise<boolean>{
  const config=await loadCloudConfig(root);if(!config?.enabled||!config.origin)return false;
  const snapshot=await buildCloudSnapshot(root);const fingerprint=createHash('sha256').update(JSON.stringify({...snapshot,publishedAt:'',state:{...snapshot.state,cloud:{}}})).digest('hex');
  const previous=await readJson<any>(`${root}/.runtime/cloud-status.json`).catch(()=>null);if(previous?.fingerprint===fingerprint&&previous?.origin===config.origin&&previous?.status==='published')return true;
  const result=await call(config,'/sync/snapshot',{method:'PUT',body:JSON.stringify(snapshot)},request);
  await writeJson(`${root}/.runtime/cloud-status.json`,{status:'published',origin:config.origin,fingerprint,date:result.date,publishedAt:result.publishedAt});console.info('今日精选已同步到固定阅读网站');return true;
}
export async function syncAndPublishCloud(root:string):Promise<void>{try{await pullCloudEvents(root);await publishCloudLatest(root);}catch(error){await recordCloudError(root,error);}}
export async function recordCloudError(root:string,error:unknown){const message=error instanceof Error?error.message:'云端同步失败';console.error(message);await writeJson(`${root}/.runtime/cloud-status.json`,{status:'retry_pending',error:message,attemptedAt:new Date().toISOString()}).catch(()=>{});}
