import {createServer,type IncomingMessage} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readJson,writeJson} from './store.ts';
import {newShareConfig,validateShareConfig,validAccessKey,validShareSession,createShareSession,shareOriginAllowed,shareHostAllowed,shareState} from './share-access.ts';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');const port=Number(process.env.DAILY_AGENT_SHARE_PORT||4784);const upstream='http://127.0.0.1:4783';const configPath=`${root}/.runtime/share-config.json`;
try{await readFile(configPath);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;await writeJson(configPath,newShareConfig());}
const staticFiles:Record<string,[string,string]>={'/':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8'],'/reader.js':['reader.js','text/javascript; charset=utf-8'],'/reader.css':['reader.css','text/css; charset=utf-8'],'/manifest.webmanifest':['manifest.webmanifest','application/manifest+json'],'/icon.svg':['icon.svg','image/svg+xml']};
const writable=new Set(['/api/feedback','/api/calibration','/api/branch','/api/interest','/api/feedback-preview']);
async function readBody(request:IncomingMessage){let size=0;const chunks:Buffer[]=[];for await(const chunk of request){size+=chunk.length;if(size>32_000)throw new Error('提交内容过长');chunks.push(chunk);}return Buffer.concat(chunks).toString('utf8');}

const server=createServer(async(request,response)=>{
  const json=(status:number,value:unknown)=>{response.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});response.end(JSON.stringify(value));};
  const file=async(name:string,type:string)=>{response.writeHead(200,{'Content-Type':type});response.end(await readFile(`${root}/web/${name}`));};
  response.setHeader('Cache-Control','no-store');response.setHeader('Referrer-Policy','no-referrer');response.setHeader('X-Content-Type-Options','nosniff');response.setHeader('X-Robots-Tag','noindex, nofollow, noarchive');response.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  try{
    const config=validateShareConfig(await readJson(configPath));if(!shareHostAllowed(request.headers.host,config,port)){json(403,{error:'网页分享未开启或访问地址不匹配'});return;}
    const url=new URL(request.url||'/',`http://127.0.0.1:${port}`);if(url.search){json(400,{error:'请使用不带查询参数的阅读地址'});return;}
    if(request.method==='GET'&&['/share-login.js','/share-login.css','/icon.svg','/manifest.webmanifest'].includes(url.pathname)){const name=url.pathname.slice(1);await file(name,name.endsWith('.js')?'text/javascript; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':name.endsWith('.svg')?'image/svg+xml':'application/manifest+json');return;}
    if(request.method==='POST'&&url.pathname==='/api/share/session'){
      if(!shareOriginAllowed(request.headers.origin,config,port)||!String(request.headers['content-type']).startsWith('application/json')){json(403,{error:'访问来源不正确'});return;}
      const body=JSON.parse(await readBody(request));if(!validAccessKey(body.key,config)){json(401,{error:'访问码不正确，或分享链接已经更新'});return;}
      response.setHeader('Set-Cookie',`__Host-zhijian-session=${createShareSession(config)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000`);json(200,{ok:true});return;
    }
    if(!validShareSession(request.headers.cookie,config)){
      if(request.method==='GET'&&(url.pathname==='/'||/^\/read\/[a-f0-9]{16}$/.test(url.pathname))){await file('share-login.html','text/html; charset=utf-8');return;}json(401,{error:'请重新打开你的私人分享链接'});return;
    }
    if(request.method==='GET'&&staticFiles[url.pathname]){const [name,type]=staticFiles[url.pathname];await file(name,type);return;}
    if(request.method==='GET'&&/^\/read\/[a-f0-9]{16}$/.test(url.pathname)){await file('reader.html','text/html; charset=utf-8');return;}
    if(request.method==='GET'&&(url.pathname==='/api/state'||/^\/api\/translation\/[a-f0-9]{16}$/.test(url.pathname))){
      const result=await fetch(upstream+url.pathname,{signal:AbortSignal.timeout(20_000)});const value=await result.json();json(result.status,url.pathname==='/api/state'&&result.ok?shareState(value):value);return;
    }
    if(request.method==='POST'&&writable.has(url.pathname)){
      if(!shareOriginAllowed(request.headers.origin,config,port)||!String(request.headers['content-type']).startsWith('application/json')){json(403,{error:'反馈来源不正确'});return;}
      const body=await readBody(request);JSON.parse(body);const result=await fetch(upstream+url.pathname,{method:'POST',headers:{Origin:upstream,'Content-Type':'application/json'},body,signal:AbortSignal.timeout(30_000)});json(result.status,await result.json());return;
    }
    json(403,{error:'手机分享页仅开放阅读、反馈和兴趣调整；生成与平台登录请在电脑端操作'});
  }catch(error){console.error(error instanceof Error?error.message:'网页分享请求失败');json(503,{error:'暂时无法连接阅读服务，请稍后再试'});}
});
server.listen(port,'127.0.0.1',()=>console.log(`网页分享入口已就绪：http://127.0.0.1:${port}（需HTTPS隧道与私人访问链接）`));
