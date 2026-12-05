import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { Candidate, SourceStatus, History, Feedback } from './types.ts';
import { readJson, writeJson } from './store.ts';
import { videoExclusion } from './video-policy.ts';
import { loadDiscoveryPlan } from './discovery.ts';
import { searchRecentBilibili } from './bilibili-discovery.ts';

type BiliStatus = { connected: boolean; configured: boolean; checkedAt: string; message: string };
type BiliConfig = { enabled: boolean; queries: string[]; perQuery: number };
type ToolReply = { isError?: boolean; structuredContent?: unknown; content?: {type:string;text?:string}[] };
let clientPromise: Promise<Client> | undefined;
let calls = Promise.resolve();

export function unwrapBilibiliReply(reply: ToolReply): any {
  const data = reply.structuredContent ?? JSON.parse(reply.content?.find(part=>part.type==='text')?.text ?? '{}');
  if (reply.isError || data?.error) {
    const code = typeof data?.code === 'string' ? data.code.replace(/[^A-Z_]/g,'').slice(0,60) : 'CONNECTOR_ERROR';
    const reasons: Record<string,string> = {COOKIE_EXPIRED:'B站后台登录已失效，请重新扫码',SUBTITLE_UNAVAILABLE:'视频没有可用的完整字幕',ACCESS_DENIED:'B站拒绝访问此内容',API_RATE_LIMITED:'B站暂时限流，稍后重试',NETWORK_ERROR:'B站网络请求失败',NETWORK_TIMEOUT:'B站请求超时'};
    throw new Error(reasons[code] ?? `B站连接器错误（${code}）`);
  }
  return data;
}

async function getClient(root: string): Promise<Client> {
  if(!clientPromise) clientPromise=(async()=>{
    // Only the connector's own local login is available to this process.
    const env=getDefaultEnvironment();
    for(const key of ['SYSTEMROOT','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP']) if(process.env[key]) env[key]=process.env[key]!;
    const transport=new StdioClientTransport({command:process.execPath,args:[resolve(root,'node_modules/@xzxzzx/bilibili-mcp/dist/cli.js')],cwd:root,env,stderr:'ignore'});
    const client=new Client({name:'daily-curator',version:'0.2.0'});
    await client.connect(transport);
    return client;
  })().catch(error=>{clientPromise=undefined;throw error;});
  return clientPromise;
}

export async function closeBilibili(): Promise<void> {
  const pending=clientPromise; clientPromise=undefined;
  if(pending) await (await pending).close();
}

async function call(root:string,name:string,args:Record<string,unknown>={}):Promise<any> {
  const result=calls.then(async()=>{
    const client=await getClient(root);
    const reply=await client.callTool({name,arguments:args},undefined,{timeout:60_000});
    return unwrapBilibiliReply(reply as ToolReply);
  });
  calls=result.then(()=>{},()=>{});
  return result;
}

export async function checkBilibili(root:string):Promise<BiliStatus> {
  let status:BiliStatus;
  try {
    const data=await call(root,'check_bilibili_credentials');
    status={connected:data.configured===true && data.logged_in===true,configured:data.configured===true,checkedAt:new Date().toISOString(),message:data.logged_in===true?'已连接，可搜索并读取字幕':data.configured===true?'后台登录已失效，请重新扫码':'后台尚未登录，请点击连接B站并扫码'};
  } catch(error) { status={connected:false,configured:false,checkedAt:new Date().toISOString(),message:error instanceof Error?error.message:'B站连接失败'}; }
  await writeJson(`${root}/data/bilibili-status.json`,status);
  return status;
}

export function normalizeBilibiliSearch(data:any,query:string):Candidate[] {
  if(!Array.isArray(data?.results)) throw new Error('B站搜索未返回视频列表');
  return data.results.flatMap((item:any)=>{
    if(!/^BV[A-Za-z0-9]{10}$/.test(item.bvid) || typeof item.title!=='string' || !item.title.trim()) return [];
    const url=`https://www.bilibili.com/video/${item.bvid}`;
    const published=Date.parse(item.published_at);
    const duration=typeof item.duration_seconds==='number' && Number.isFinite(item.duration_seconds) && item.duration_seconds>0 ? item.duration_seconds : undefined;
    return [{id:createHash('sha256').update(url).digest('hex').slice(0,16),title:item.title.slice(0,300),url,source:'B站',platform:'bilibili' as const,publishedAt:Number.isFinite(published)?new Date(published).toISOString():null,description:typeof item.description==='string'?item.description.slice(0,1800):'',language:'zh-CN',topics:[query],creator:typeof item.author==='string'?item.author:undefined,creatorId:/^[1-9]\d*$/.test(item.creator_id)?item.creator_id:undefined,evidence:'feed_excerpt' as const,durationSeconds:duration,durationScope:'video' as const,durationSource:'search' as const,metrics:{observedAt:new Date().toISOString(),...(typeof item.view_count==='number' && Number.isFinite(item.view_count) && item.view_count>=0 ? {views:item.view_count}:{})}}];
  });
}

export async function collectBilibili(root:string):Promise<{items:Candidate[];status:SourceStatus}> {
  const config=await readJson<BiliConfig>(`${root}/bilibili.json`);
  if(!config.enabled) return {items:[],status:{name:'B站',status:'failed',count:0,error:'已暂停'}};
  const login=await checkBilibili(root);
  if(!login.connected) return {items:[],status:{name:'B站',status:'failed',count:0,error:login.message}};
  const batches:Candidate[][]=[]; const errors:string[]=[];
  const plan=await loadDiscoveryPlan(root);
  for(const task of plan) {
    const {query}=task;
    try {const data=task.lane==='core'?await call(root,'search_bilibili_videos',{query,limit:Math.min(10,Math.max(1,config.perQuery))}):await searchRecentBilibili(query,config.perQuery);batches.push(normalizeBilibiliSearch(data,query).map(item=>({...item,topics:[task.root,task.branch],discovery:{...task,lane:task.lane==='adjacent'?'recent':task.lane}})));}
    catch(error){errors.push(error instanceof Error?error.message:'搜索失败');}
  }
  const [history,feedback]=await Promise.all([readJson<History>(`${root}/data/history.json`),readJson<Feedback[]>(`${root}/data/feedback.json`)]);
  const rejected=new Set(feedback.filter(item=>item.rating==='less' && item.reasonCodes?.some(code=>['ad_heavy','off_topic'].includes(code))).map(item=>item.id));
  const creators=[...new Map(history.items.filter(item=>item.platform==='bilibili' && item.creatorId && !rejected.has(item.id)).slice(-20).map(item=>[item.creatorId!,item])).values()].slice(-2);
  for(const creator of creators) {
    try {const page=await call(root,'get_bilibili_creator_content',{mid:Number(creator.creatorId),section:'videos'});batches.push(normalizeBilibiliSearch({results:page.videos?.slice(0,4).map((item:any)=>({...item,author:item.author??creator.creator,creator_id:creator.creatorId}))},creator.topics[0]??'作者新作').map(item=>({...item,discovery:{query:creator.creator??'作者新作',root:creator.topics[0]??'作者新作',branch:'作者新作',lane:'creator'}})));}
    catch {errors.push('部分已入选作者的新作暂时无法读取');}
  }
  const unique=new Map<string,Candidate>();
  // Interleave subjects; search counts and popularity do not decide final quality.
  for(let i=0;i<10;i++) for(const batch of batches) if(batch[i]) unique.set(batch[i].id,batch[i]);
  const items=[...unique.values()];
  return {items,status:{name:'B站',status:items.length?'ok':'failed',count:items.length,...(errors.length?{error:[...new Set(errors)].join('；')}:!items.length?{error:'暂无搜索结果'}:{})}};
}

export function attachBilibiliTranscript(candidate:Candidate,data:any):Candidate {
  if(!['subtitle','ai_subtitle','asr'].includes(data?.data_source) || data.truncated===true || typeof data.transcript!=='string') throw new Error('没有取得完整字幕，不使用简介代替');
  const expected=/\/video\/(BV[A-Za-z0-9]{10})/.exec(candidate.url)?.[1];
  if(!expected || data.bvid!==expected) throw new Error('字幕与候选视频不对应');
  const text=data.transcript.replace(/\s+/g,' ').trim();
  if(text.length<200 || text.length>80_000) throw new Error('字幕文字不足或超出阅读预算');
  const observedAt=new Date().toISOString();
  return {...candidate,evidence:'platform_review',actualContent:{text,kind:'transcript',fetchedAt:observedAt,url:candidate.url,coverage:'full_text',sha256:createHash('sha256').update(text).digest('hex')},review:{observedAt,method:'connector',kind:'video',bodyRead:false,transcript:{characters:text.length,coverage:'full'},findings:['已取得此视频当前分集的完整可用字幕，原始字幕文字交给推荐AI阅读。'],limits:[...(data.data_source==='ai_subtitle'?['B站自动识别字幕可能有误，未人工校对。']:[]),'仅阅读字幕，尚未完整分析视频画面。','多分P视频只读取链接指定分集（默认P1），不代表看完全部分集。']}};
}

export async function readBilibili(root:string,candidate:Candidate):Promise<Candidate> {
  candidate=await hydrateBilibiliMetadata(root,candidate);
  const excluded=videoExclusion(candidate);
  if(excluded) throw new Error(excluded);
  const page=Number(new URL(candidate.url).searchParams.get('p')??'1');
  if(!Number.isSafeInteger(page) || page<1) throw new Error('视频分集编号无效');
  const data=await call(root,'get_video_transcript',{bvid_or_url:candidate.url,page,include_timestamps:true,fallback_to_description:false,fallback_to_asr:false});
  return attachBilibiliTranscript(candidate,data);
}

export function attachBilibiliMetadata<T extends Candidate>(candidate:T,data:any):T {
  const expected=/\/video\/(BV[A-Za-z0-9]{10})/.exec(candidate.url)?.[1];
  if(!expected || data?.bvid!==expected) throw new Error('视频时长元数据与候选不对应');
  const requestedPart=new URL(candidate.url).searchParams.get('p');
  const part=requestedPart ? data.pages?.find((item:any)=>item.page===Number(requestedPart)) : undefined;
  const sum=Array.isArray(data.pages) && data.pages.length && data.pages.every((item:any)=>typeof item.duration==='number' && Number.isFinite(item.duration) && item.duration>0) ? data.pages.reduce((total:number,item:any)=>total+item.duration,0) : undefined;
  const duration=requestedPart ? part?.duration : data.duration ?? sum;
  if(typeof duration!=='number' || !Number.isFinite(duration) || duration<=0) throw new Error('未取得可靠的视频时长');
  return {...candidate,durationSeconds:duration,durationScope:requestedPart?'part':'video',durationSource:'metadata'};
}

export async function hydrateBilibiliMetadata<T extends Candidate>(root:string,candidate:T):Promise<T> {
  if(candidate.durationSource==='metadata' && candidate.durationSeconds && candidate.durationSeconds>0) return candidate;
  return attachBilibiliMetadata(candidate,await call(root,'get_video_metadata',{bvid_or_url:candidate.url}));
}
