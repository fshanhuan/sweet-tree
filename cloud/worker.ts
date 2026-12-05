import {timingSafeEqual} from 'node:crypto';
import {createShareSession,validAccessKey,validShareSession,type ShareConfig} from '../src/share-access.ts';
import {normalizeCloudMutation,validateCloudSnapshot,cloudView,type CloudSnapshot,type CloudEvent} from '../src/cloud-protocol.ts';
import {parseInstruction,feedbackEffects} from '../src/corrections.ts';
import {normalizeReasonCodes} from '../src/feedback-policy.ts';

type Environment={UPLOAD_KEY:string;READER_KEY:string;SESSION_SECRET:string;ASSETS:{fetch(request:Request):Promise<Response>};READING:{idFromName(name:string):unknown;get(id:unknown):{fetch(request:Request):Promise<Response>}}};
const json=(status:number,value:unknown)=>Response.json(value,{status});
function secretMatch(value:string|null,secret:string){if(!secret||!value)return false;const a=Buffer.from(value),b=Buffer.from(secret);return a.length===b.length&&timingSafeEqual(a,b);}
async function body(request:Request,limit:number){if(Number(request.headers.get('Content-Length'))>limit)throw new Error('提交内容过长');const reader=request.body?.getReader();let size=0;const chunks:Uint8Array[]=[];if(reader)while(true){const result=await reader.read();if(result.done)break;size+=result.value.length;if(size>limit){await reader.cancel();throw new Error('提交内容过长');}chunks.push(result.value);}return JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');}
const harden=(response:Response)=>{const result=new Response(response.body,response);for(const [name,value] of Object.entries({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow, noarchive','Content-Security-Policy':"default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"}))result.headers.set(name,value);return result;};
export default {
  async fetch(request:Request,env:Environment):Promise<Response>{
    try{return harden(await route(request,env));}catch{return harden(json(503,{error:'云端阅读暂时不可用，请稍后重试'}));}
  }
};
async function route(request:Request,env:Environment):Promise<Response>{
  if(![env.UPLOAD_KEY,env.READER_KEY,env.SESSION_SECRET].every(value=>/^[A-Za-z0-9_-]{43}$/.test(value??'')))return json(503,{error:'网站尚未完成首次配置'});
  const url=new URL(request.url),path=url.pathname;const store=()=>env.READING.get(env.READING.idFromName('personal-reading'));
  if(path.startsWith('/sync/')){
    if(!secretMatch(request.headers.get('Authorization'),'Bearer '+env.UPLOAD_KEY))return json(401,{error:'同步认证失败'});
    if(request.method==='PUT'&&path==='/sync/snapshot'){let value;try{value=validateCloudSnapshot(await body(request,8_000_000));}catch(error){return json(400,{error:error instanceof Error?error.message:'简报不完整'});}return store().fetch(new Request('https://reading.internal/snapshot',{method:'PUT',body:JSON.stringify(value)}));}
    if(request.method==='GET'&&path==='/sync/events'){const after=Number(url.searchParams.get('after')||0);if(!Number.isSafeInteger(after)||after<0)return json(400,{error:'同步游标无效'});return store().fetch(new Request('https://reading.internal/events?after='+after+'&protocol='+Number(url.searchParams.get('protocol')||0)));}
    return json(404,{error:'未知同步请求'});
  }
  if(url.search)return json(400,{error:'阅读地址不使用查询参数'});
  const config:ShareConfig={version:1,enabled:true,origins:[url.origin],accessKey:env.READER_KEY,sessionSecret:env.SESSION_SECRET};
  const staticAsset=async(path:string)=>env.ASSETS.fetch(new Request(new URL(path,url.origin),{method:'GET'}));
  if(request.method==='GET'&&['/share-login.js','/share-login.css','/icon.svg','/manifest.webmanifest'].includes(path))return staticAsset(path);
  if(request.method==='POST'&&path==='/api/share/session'){
    if(request.headers.get('Origin')!==url.origin||!request.headers.get('Content-Type')?.startsWith('application/json'))return json(403,{error:'访问来源无效'});let value;try{value=await body(request,2000);}catch{return json(400,{error:'访问码格式无效'});}if(!validAccessKey(value.key,config))return json(401,{error:'请打开完整私人链接'});
    const response=json(200,{ok:true});response.headers.set('Set-Cookie',`__Host-zhijian-session=${createShareSession(config)}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=2592000`);return response;
  }
  if(!validShareSession(request.headers.get('Cookie')??undefined,config))return request.method==='GET'&&(path==='/'||/^\/read\/[a-f0-9]{16}$/.test(path))?staticAsset('/share-login.html'):json(401,{error:'请重新打开你的私人阅读链接'});
  if(request.method==='GET'){
    if(path==='/api/state')return store().fetch(new Request('https://reading.internal/state'));
    if(/^\/api\/translation\/[a-f0-9]{16}$/.test(path))return store().fetch(new Request('https://reading.internal/translation/'+path.split('/').pop()));
    if(/^\/read\/[a-f0-9]{16}$/.test(path))return staticAsset('/reader.html');
    if(['/','/app.js','/style.css','/reader.js','/reader.css'].includes(path))return staticAsset(path==='/'?'/index.html':path);
  }
  if(request.method==='POST'&&['/api/feedback','/api/calibration','/api/interest','/api/branch','/api/feedback-preview'].includes(path)){
    if(request.headers.get('Origin')!==url.origin||!request.headers.get('Content-Type')?.startsWith('application/json'))return json(403,{error:'反馈来源无效'});
    let value;try{value=await body(request,32_000);}catch{return json(400,{error:'反馈内容无效'});}const requestId=request.headers.get('X-Request-Id');if(!requestId||!/^[a-f0-9-]{36}$/.test(requestId))return json(400,{error:'请刷新页面后重新提交'});
    return store().fetch(new Request('https://reading.internal/mutation/'+path.split('/').pop(),{method:'POST',headers:{'X-Request-Id':requestId},body:JSON.stringify(value)}));
  }
  return json(403,{error:'此网站用于阅读、反馈与兴趣设置'});
}

// SQLite keeps the previous complete publication available during uploads and stores feedback while the PC is off.
export class ReadingStore {
  ctx:any;sql:any;
  constructor(ctx:any){this.ctx=ctx;this.sql=ctx.storage.sql;this.sql.exec('CREATE TABLE IF NOT EXISTS snapshot (id INTEGER PRIMARY KEY, payload TEXT NOT NULL)');this.sql.exec('CREATE TABLE IF NOT EXISTS translations (id TEXT PRIMARY KEY, payload TEXT NOT NULL)');this.sql.exec('CREATE TABLE IF NOT EXISTS catalog (id TEXT PRIMARY KEY, payload TEXT NOT NULL)');this.sql.exec('CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT UNIQUE NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL)');}
  rows(sql:string,...values:unknown[]):any[]{return this.sql.exec(sql,...values).toArray();}
  snapshot():CloudSnapshot|null{const value=this.rows('SELECT payload FROM snapshot WHERE id=1')[0];return value?JSON.parse(value.payload):null;}
  events(after:number):CloudEvent[]{return this.rows('SELECT * FROM events WHERE seq>? ORDER BY seq LIMIT 1000',after).map(row=>({seq:row.seq,eventId:row.event_id,kind:row.kind,payload:JSON.parse(row.payload),createdAt:row.created_at}));}
  catalog(){return this.rows('SELECT payload FROM catalog').map(row=>JSON.parse(row.payload));}
  async fetch(request:Request):Promise<Response>{
    const url=new URL(request.url);
    try{
      if(request.method==='PUT'&&url.pathname==='/snapshot'){
        const uploaded=validateCloudSnapshot(await request.json());const current=this.snapshot();if(current&&(current.state.editorialVersion??0)>=8&&(uploaded.state.editorialVersion??0)<8)return json(426,{error:'电脑端服务需重新登录Windows载入新版；云端推荐、偏好与反馈仍保留'});if(current&&(uploaded.cursor<current.cursor||uploaded.state.digest.generatedAt<current.state.digest.generatedAt))return json(409,{error:'上传版本早于当前网站，保留较新简报'});
        const latestSeq=this.rows('SELECT COALESCE(MAX(seq),0) AS value FROM events')[0].value;if(uploaded.cursor>latestSeq)return json(409,{error:'同步记录与云端不对应，禁止覆盖'});
        this.ctx.storage.transactionSync(()=>{for(const item of uploaded.catalog)this.sql.exec('INSERT OR REPLACE INTO catalog (id,payload) VALUES (?,?)',item.id,JSON.stringify(item));for(const [id,translated] of Object.entries(uploaded.translations))this.sql.exec('INSERT OR REPLACE INTO translations (id,payload) VALUES (?,?)',id,JSON.stringify(translated));const slim={...uploaded,translations:{},catalog:[]};this.sql.exec('INSERT OR REPLACE INTO snapshot (id,payload) VALUES (1,?)',JSON.stringify(slim));});return json(200,{ok:true,publishedAt:uploaded.publishedAt,date:uploaded.state.digest.date});
      }
      if(request.method==='GET'&&url.pathname==='/events'){if((this.snapshot()?.state.editorialVersion??0)>=8&&Number(url.searchParams.get('protocol')||0)<8)return json(426,{error:'请重新登录Windows载入新版后再同步；避免旧服务丢失偏好指令'});const after=Number(url.searchParams.get('after'));const events=this.events(after);return json(200,{events,hasMore:events.length===1000});}
      const snapshot=this.snapshot();if(!snapshot)return json(503,{error:'第一份简报尚未上传，请稍后再来'});
      if(request.method==='GET'&&url.pathname.startsWith('/translation/')){const row=this.rows('SELECT payload FROM translations WHERE id=?',url.pathname.split('/').pop())[0];return row?json(200,JSON.parse(row.payload)):json(404,{error:'尚未准备好这篇译文'});}
      const pending=this.events(snapshot.cursor),catalog=this.catalog();const state=cloudView(snapshot,pending,catalog);
      if(request.method==='GET'&&url.pathname==='/state')return json(200,state);
      if(request.method==='POST'&&url.pathname==='/mutation/feedback-preview'){const data=await request.json() as any;const instruction=parseInstruction(data.instruction,state.preferences);return json(200,{instruction,effects:feedbackEffects({instruction,reasonCodes:normalizeReasonCodes(data.reasonCodes)})});}
      if(request.method==='POST'&&url.pathname.startsWith('/mutation/')){
        const eventId=request.headers.get('X-Request-Id')!;const existing=this.rows('SELECT seq FROM events WHERE event_id=?',eventId)[0];if(existing)return json(200,{ok:true,eventId,seq:existing.seq});
        if(pending.length>=1000)return json(409,{error:'反馈积累较多，请先让电脑完成一次同步'});
        const mutation=normalizeCloudMutation(url.pathname.split('/').pop()!,await request.json(),state,catalog);const createdAt=new Date().toISOString();this.sql.exec('INSERT INTO events (event_id,kind,payload,created_at) VALUES (?,?,?,?)',eventId,mutation.kind,JSON.stringify(mutation.payload),createdAt);return json(200,{ok:true,eventId});
      }
      return json(404,{error:'未知请求'});
    }catch(error){return json(400,{error:error instanceof Error?error.message:'请求格式无效'});}
  }
}
