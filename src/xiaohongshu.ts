import { createHash, randomBytes } from 'node:crypto';
import { readFile, mkdir, writeFile, open, access } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { Candidate, SourceStatus } from './types.ts';
import { readJson, writeJson } from './store.ts';
import { loadDiscoveryPlan, type SearchTask } from './discovery.ts';

const origin='http://127.0.0.1:18060';
let boot:Promise<void>|undefined;
let serialized=Promise.resolve();
let login:{status:string;message:string;expiresAt?:number}={status:'idle',message:'尚未连接'};
let qr:Buffer|undefined;
const references=new Map<string,{feed_id:string;xsec_token:string}>();
const publicError=(error:unknown)=>error instanceof Error && /小红书|连接器/.test(error.message)?error.message:'小红书连接暂不可用，请稍后重试';
async function token(root:string):Promise<string> {
  try {return (await readFile(`${root}/.runtime/xhs/auth-token`,'utf8')).trim();}
  catch {const value=randomBytes(32).toString('hex');await mkdir(`${root}/.runtime/xhs`,{recursive:true});await writeFile(`${root}/.runtime/xhs/auth-token`,value,{mode:0o600});return value;}
}
async function ensureService(root:string):Promise<void> {
  if(!boot) boot=(async()=>{
    const auth=await token(root);
    try {const response=await fetch(origin+'/health',{signal:AbortSignal.timeout(1500)});if(response.ok)return;}catch{}
    const binary=resolve(root,'.runtime/xhs/xiaohongshu-mcp.exe');
    try {await access(binary);}catch {throw new Error('小红书连接器尚未安装完成');}
    let alreadyRunning=false;
    try {const pid=Number(await readFile(`${root}/.runtime/xhs/service.pid`,'utf8'));if(Number.isSafeInteger(pid)&&pid>0){process.kill(pid,0);alreadyRunning=true;}}catch{}
    const out=await open(`${root}/.runtime/xhs/service.log`,'a');
    const env:NodeJS.ProcessEnv={AUTH_TOKEN:auth,COOKIES_PATH:resolve(root,'.runtime/xhs/cookies.json')};
    for(const key of ['PATH','SYSTEMROOT','USERPROFILE','LOCALAPPDATA','APPDATA','TEMP','TMP'])if(process.env[key])env[key]=process.env[key];
    let failed=false;
    if(!alreadyRunning){const child=spawn(binary,['-port','127.0.0.1:18060'],{cwd:resolve(root,'.runtime/xhs'),windowsHide:true,detached:true,stdio:['ignore',out.fd,out.fd],env});child.once('error',()=>{failed=true;});child.unref();if(child.pid)await writeFile(`${root}/.runtime/xhs/service.pid`,String(child.pid));}
    await out.close();
    for(let attempt=0;attempt<60;attempt++) {
      if(failed)throw new Error('小红书连接器启动失败');
      try {const r=await fetch(origin+'/health',{signal:AbortSignal.timeout(1000)});if(r.ok)return;}catch{}
      await delay(1000);
    }
    throw new Error('小红书连接器仍在准备浏览器，请稍后检查连接');
  })().catch(error=>{boot=undefined;throw error;});
  return boot;
}
async function request(root:string,path:string,body?:unknown):Promise<any> {
  // Fixed loopback service and a read-only route allowlist; no posting/account mutation API.
  if(!['/api/v1/login/status','/api/v1/login/qrcode','/api/v1/feeds/search','/api/v1/feeds/detail','/api/v1/user/profile'].includes(path)) throw new Error('不支持的小红书读取操作');
  const job=serialized.then(async()=>{
    await ensureService(root);
    const response=await fetch(origin+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+await token(root),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(80_000)});
    if(!response.ok)throw new Error(`小红书读取失败（HTTP ${response.status}）`);
    const text=await response.text();if(text.length>8_000_000)throw new Error('小红书响应过大');
    const data=JSON.parse(text);if(data.success!==true)throw new Error('小红书读取失败');return data.data;
  });
  serialized=job.then(()=>{},()=>{});return job;
}
export async function checkXiaohongshu(root:string) {
  let status;
  try {const data=await request(root,'/api/v1/login/status');status={connected:data.is_logged_in===true,message:data.is_logged_in?'已连接，可搜索并读取图文':'小红书后台尚未登录，请扫码连接',checkedAt:new Date().toISOString()};}
  catch(error){status={connected:false,message:publicError(error),checkedAt:new Date().toISOString()};}
  await writeJson(`${root}/data/xiaohongshu-status.json`,status);return status;
}
export const xhsLoginState=()=>({...login,qrAvailable:Boolean(qr)});
export const xhsQr=()=>qr;
export async function startXhsLogin(root:string,onSuccess:()=>Promise<void>):Promise<void> {
  if(login.status==='waiting')throw new Error('小红书二维码正在等待扫码');
  const data=await request(root,'/api/v1/login/qrcode');
  if(data.is_logged_in) {login={status:'success',message:'已登录'};await checkXiaohongshu(root);return;}
  if(typeof data.img!=='string')throw new Error('小红书未返回二维码');
  const encoded=data.img.replace(/^data:image\/png;base64,/,'');
  if(!/^[A-Za-z0-9+/=\r\n]+$/.test(encoded)||encoded.length>2_000_000)throw new Error('小红书二维码响应异常');
  qr=Buffer.from(encoded,'base64');login={status:'waiting',message:'请用手机小红书扫码并确认登录',expiresAt:Date.now()+240_000};
  void(async()=>{
    try {
      while(Date.now()<login.expiresAt!) {
        await delay(8000);
        const status=await checkXiaohshuLogin(root);
        if(status) {login={status:'success',message:'登录成功，已保存在本机'};qr=undefined;await checkXiaohongshu(root);await onSuccess();return;}
      }
      login={status:'expired',message:'二维码已过期，请重新连接'};
    }catch{login={status:'error',message:'登录检查失败，请重新检查连接'};}
    finally {qr=undefined;}
  })();
}
async function checkXiaohshuLogin(root:string):Promise<boolean> {
  // The connector saves a session only after its QR browser observes successful login.
  // Avoid opening extra browser windows while that browser may be awaiting a manual check.
  try {
    const saved=await readJson<any>(`${root}/.runtime/xhs/cookies.json`);
    const cookies=Array.isArray(saved)?saved:saved.cookies;
    if(!Array.isArray(cookies)||!cookies.some((cookie:any)=>cookie.name==='web_session'&&typeof cookie.value==='string'&&cookie.value))return false;
  }catch{return false;}
  return (await request(root,'/api/v1/login/status')).is_logged_in===true;
}
const count=(value:unknown):number|undefined=>{
  if(typeof value==='number'&&Number.isFinite(value))return value;
  if(typeof value!=='string')return undefined;const match=/^([\d.]+)(万|千|w|k)?\+?$/i.exec(value.replace(/,/g,''));return match?Math.round(Number(match[1])*({万:10000,千:1000,w:10000,k:1000}[match[2]?.toLowerCase()??'']??1)):undefined;
};
export function normalizeXhsSearch(data:any,task:SearchTask):{candidate:Candidate;reference:{feed_id:string;xsec_token:string}}[] {
  const feeds=data?.feeds??data?.data?.feeds;
  if(!Array.isArray(feeds))throw new Error('小红书搜索没有返回笔记列表');
  return feeds.flatMap((item:any)=>{
    const note=item.noteCard;
    if(!/^[a-f0-9]{24}$/i.test(item.id)||typeof item.xsecToken!=='string'||!note?.displayTitle||note.type!=='normal')return [];
    const url='https://www.xiaohongshu.com/explore/'+item.id;
    const stats=note.interactInfo??{};
    const candidate:Candidate={id:createHash('sha256').update(url).digest('hex').slice(0,16),title:note.displayTitle.slice(0,300),url,source:'小红书',platform:'xiaohongshu',publishedAt:null,description:'',language:'zh-CN',topics:[task.root,task.branch],creator:note.user?.nickname??note.user?.nickName,creatorId:note.user?.userId,savedByUser:stats.collected===true,discovery:task,metrics:{observedAt:new Date().toISOString(),likes:count(stats.likedCount),favorites:count(stats.collectedCount),comments:count(stats.commentCount)}};
    return [{candidate,reference:{feed_id:item.id,xsec_token:item.xsecToken}}];
  });
}
export async function collectXiaohongshu(root:string):Promise<{items:Candidate[];status:SourceStatus}> {
  const config=await readJson<{enabled:boolean;perQuery:number}>(`${root}/xiaohongshu.json`);
  if(!config.enabled)return {items:[],status:{name:'小红书',status:'failed',count:0,error:'已暂停'}};
  const status=await checkXiaohongshu(root);
  if(!status.connected)return {items:[],status:{name:'小红书',status:'failed',count:0,error:status.message}};
  const plan=await loadDiscoveryPlan(root);const unique=new Map<string,Candidate>();const failures:string[]=[];
  const searches=[...plan.filter(task=>task.lane==='core').slice(0,2),...plan.filter(task=>task.lane==='adjacent').slice(0,2),...plan.filter(task=>task.lane==='gem').slice(0,1)];
  for(const task of searches) {
    try {
      const data=await request(root,'/api/v1/feeds/search',{keyword:task.query,filters:{sort_by:task.lane==='core'?'综合':'最新',note_type:'图文'}});
      for(const {candidate,reference} of normalizeXhsSearch(data,task).slice(0,config.perQuery)) {unique.set(candidate.id,candidate);references.set(candidate.id,reference);}
    }catch(error){failures.push(publicError(error));}
  }
  await writeJson(`${root}/.runtime/xhs/references.json`,Object.fromEntries(references));
  return {items:[...unique.values()],status:{name:'小红书',status:unique.size?'ok':'failed',count:unique.size,...(failures.length?{error:[...new Set(failures)].join('；')}:!unique.size?{error:'没有取得新的图文笔记'}:{})}};
}
export function normalizeXhsDetail(candidate:Candidate,response:any):{text:string;images:string[];note:any} {
  const note=response?.data?.note??response?.note;
  if(!note||note.noteId!==new URL(candidate.url).pathname.split('/').pop())throw new Error('小红书正文与候选笔记不对应');
  if(note.type!=='normal')throw new Error('小红书视频尚未取得完整字幕，不以简介代替');
  if(typeof note.desc!=='string'||!Array.isArray(note.imageList))throw new Error('小红书正文或图片列表不完整');
  if(note.imageList.some((image:any)=>image.livePhoto))throw new Error('动态照片尚未完整分析，暂不推荐');
  const images=note.imageList.map((image:any)=>image.urlDefault??image.urlPre);
  if(images.some((url:any)=>typeof url!=='string')||!images.length||images.length>18)throw new Error('小红书图片不完整或超出单条阅读预算');
  const text=note.desc.trim();
  if(text.length<12||text.length>80_000)throw new Error('小红书实际正文不足或过长');
  return {text,images,note};
}
export async function readXiaohongshu(root:string,candidate:Candidate):Promise<Candidate> {
  let reference=references.get(candidate.id);
  if(!reference)try{reference=(await readJson<Record<string,{feed_id:string;xsec_token:string}>>(`${root}/.runtime/xhs/references.json`))[candidate.id];}catch{}
  if(!reference)throw new Error('小红书详情访问凭据已失效，请重新搜索');
  const raw=await request(root,'/api/v1/feeds/detail',{...reference,load_all_comments:false});
  const {text,images,note}=normalizeXhsDetail(candidate,raw);const assets:NonNullable<Candidate['imageAssets']>=[];
  await mkdir(`${root}/.runtime/xhs/images`,{recursive:true});
  let imageBytes=0;
  for(const [index,source] of images.entries()) {
    const url=new URL(source);
    if(!['http:','https:'].includes(url.protocol)||!/(^|\.)xhscdn\.com$/.test(url.hostname)||url.username||url.password)throw new Error('小红书图片地址异常');
    url.protocol='https:';
    const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(15_000)});
    if(!response.ok)throw new Error('小红书部分图片无法读取，未作为完整图文推荐');
    const mimeType=response.headers.get('content-type')?.split(';')[0]??'';
    if(!['image/jpeg','image/png','image/webp'].includes(mimeType))throw new Error('小红书图片格式不支持');
    const reader=response.body!.getReader();const chunks:Uint8Array[]=[];let size=0;
    while(true){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>8_000_000){await reader.cancel();throw new Error('小红书图片超出读取预算');}chunks.push(part.value);}
    const buffer=Buffer.concat(chunks);imageBytes+=buffer.length;if(imageBytes>24_000_000)throw new Error('小红书全部图片超过本轮阅读预算，整条待处理');const path=resolve(root,`.runtime/xhs/images/${candidate.id}-${index}.bin`);await writeFile(path,buffer);
    assets.push({path,mimeType,sha256:createHash('sha256').update(buffer).digest('hex')});
  }
  const observedAt=new Date().toISOString();
  const reviewed:Candidate={...candidate,title:note.title??candidate.title,creator:note.user?.nickname??candidate.creator,publishedAt:typeof note.time==='number'?new Date(note.time>1e12?note.time:note.time*1000).toISOString():null,imageAssets:assets,actualContent:{text,kind:'image_text',coverage:'full_text',url:candidate.url,fetchedAt:observedAt,sha256:createHash('sha256').update(text).digest('hex')},review:{observedAt,method:'connector',kind:'image_note',bodyRead:true,visuals:{reviewed:0,total:assets.length},findings:['已取得笔记完整正文及所有图片文件，等待推荐模型实际阅读。'],limits:['作者的技术与效果主张未经独立核实。']}};
  await writeJson(`${root}/.runtime/xhs/${candidate.id}.json`,reviewed);return reviewed;
}
