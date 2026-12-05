import qrcode from 'qrcode-generator';
import { setTimeout as delay } from 'node:timers/promises';
import { credentialManager, type BilibiliCredentials } from '@xzxzzx/bilibili-mcp/dist/utils/credentials.js';
import { checkLoginStatus } from '@xzxzzx/bilibili-mcp/dist/bilibili/http.js';

type LoginState = {status:'idle'|'waiting'|'scanned'|'success'|'expired'|'error';message:string;expiresAt?:number};
let state:LoginState={status:'idle',message:'尚未开始扫码'};
let svg:string|undefined;
let starting=false;
export const bilibiliLoginState=()=>({...state,qrAvailable:Boolean(svg)});
export const bilibiliLoginSvg=()=>svg;

export function credentialsFromQrCookies(headers:Headers):BilibiliCredentials {
  const values=new Map<string,string>();
  let expiresAt=Date.now()+30*86_400_000;
  const cookies=headers.getSetCookie();
  if(cookies.join('').length>16_384) throw new Error('登录响应过大');
  for(const cookie of cookies) {
    const [pair,...attributes]=cookie.split(';');
    const separator=pair.indexOf('=');
    const name=pair.slice(0,separator).trim();
    if(!['SESSDATA','bili_jct','DedeUserID'].includes(name)) continue;
    const value=pair.slice(separator+1);
    if(values.has(name) || !/^[\x21\x23-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]+$/.test(value)) throw new Error('登录凭据响应异常');
    values.set(name,value);
    let durable=false;
    for(const attribute of attributes) {
      const match=/^\s*(max-age|expires)=(.+)$/i.exec(attribute);
      if(!match) continue;
      const expiry=match[1].toLowerCase()==='max-age' ? (/^\d+$/.test(match[2].trim()) ? Date.now()+Number(match[2])*1000 : NaN) : Date.parse(match[2]);
      if(!Number.isFinite(expiry) || expiry<=Date.now()) throw new Error('登录响应已过期');
      expiresAt=Math.min(expiresAt,expiry);durable=true;
    }
    if(!durable) expiresAt=Math.min(expiresAt,Date.now()+86_400_000);
  }
  const sessdata=values.get('SESSDATA'),bili_jct=values.get('bili_jct'),dedeuserid=values.get('DedeUserID');
  if(!sessdata || !bili_jct || !dedeuserid || !/^[1-9]\d*$/.test(dedeuserid)) throw new Error('登录响应不完整');
  return {sessdata,bili_jct,dedeuserid,expiresAt};
}

async function request(path:string) {
  const response=await fetch(`https://passport.bilibili.com${path}`,{signal:AbortSignal.timeout(15_000),redirect:'error',headers:{Accept:'application/json'}});
  if(!response.ok) throw new Error('B站登录请求失败');
  const text=await response.text();
  if(text.length>65_536) throw new Error('B站登录响应过大');
  const data=JSON.parse(text);
  if(data.code!==0 || !data.data) throw new Error('B站登录响应异常');
  return {data:data.data,headers:response.headers};
}

export async function startBilibiliLogin(onDone:(success:boolean)=>Promise<void>):Promise<void> {
  if(starting || ['waiting','scanned'].includes(state.status)) throw new Error('已有二维码正在等待扫码');
  starting=true;
  try {
    const {data}=await request('/x/passport-login/web/qrcode/generate');
    if(typeof data.qrcode_key!=='string' || !/^[A-Za-z0-9_-]{1,256}$/.test(data.qrcode_key)) throw new Error('二维码响应异常');
    const url=new URL(data.url);
    if(url.protocol!=='https:' || url.hostname!=='account.bilibili.com' || url.pathname!=='/h5/account-h5/auth/scan-web' || url.username || url.password || url.port || url.hash) throw new Error('二维码地址异常');
    const qr=qrcode(0,'M');qr.addData(url.href,'Byte');qr.make();
    svg=qr.createSvgTag({cellSize:5,margin:20,scalable:true});
    state={status:'waiting',message:'请用手机B站App扫码，并在手机上确认登录',expiresAt:Date.now()+180_000};
    void (async()=>{
      let success=false;
      try {
        while(Date.now()<state.expiresAt!) {
          await delay(3000);
          const result=await request(`/x/passport-login/web/qrcode/poll?qrcode_key=${encodeURIComponent(data.qrcode_key)}`);
          if(result.data.code===0) {
            const candidate=credentialsFromQrCookies(result.headers);
            if(!(await checkLoginStatus(candidate,AbortSignal.timeout(15_000))).isLogin) throw new Error('登录验证未通过');
            credentialManager.saveToFile(candidate);credentialManager.setCredentials(candidate);
            state={status:'success',message:'登录成功，已保存在本机，正在准备B站推荐'};success=true;break;
          }
          if(result.data.code===86038) break;
          if(![86101,86090].includes(result.data.code)) throw new Error('扫码响应异常');
          if(result.data.code===86090) state={...state,status:'scanned',message:'已扫码，请在手机B站App确认登录'};
        }
        if(!success) state={status:'expired',message:'二维码已过期，请点击连接B站重新生成'};
      } catch {state={status:'error',message:'扫码或登录验证失败，请重新连接B站'};}
      finally {svg=undefined;await onDone(success);}
    })().catch(()=>{});
  } catch {state={status:'error',message:'无法生成B站二维码，请稍后重试'};svg=undefined;throw new Error(state.message);}
  finally {starting=false;}
}
