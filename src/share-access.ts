import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto';

export type ShareConfig={version:1;enabled:boolean;origins:string[];accessKey:string;sessionSecret:string};
export function newShareConfig():ShareConfig{return {version:1,enabled:true,origins:[],accessKey:randomBytes(32).toString('base64url'),sessionSecret:randomBytes(32).toString('base64url')};}
export function validateShareConfig(value:unknown):ShareConfig {
  const config=value as ShareConfig;
  if(!config||config.version!==1||typeof config.enabled!=='boolean'||!Array.isArray(config.origins)||config.origins.length>4||![config.accessKey,config.sessionSecret].every(key=>typeof key==='string'&&/^[A-Za-z0-9_-]{43}$/.test(key)))throw new Error('网页分享配置无效');
  for(const origin of config.origins){const url=new URL(origin);if(url.protocol!=='https:'||url.origin!==origin||url.username||url.password)throw new Error('分享地址必须是完整的HTTPS来源');}
  return config;
}
const equal=(a:string,b:string)=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);};
export const validAccessKey=(key:unknown,config:ShareConfig)=>config.enabled&&typeof key==='string'&&key.length<100&&equal(key,config.accessKey);
const signature=(value:string,config:ShareConfig)=>createHmac('sha256',config.sessionSecret).update(value).digest('base64url');
export function createShareSession(config:ShareConfig,now=Date.now()):string {const payload=String(now+30*86400_000);return payload+'.'+signature(payload,config);}
export function validShareSession(cookie:string|undefined,config:ShareConfig,now=Date.now()):boolean {
  if(!config.enabled||!cookie||cookie.length>8192)return false;
  const cookies=cookie.split(';').map(value=>value.trim()).filter(value=>value.startsWith('__Host-zhijian-session='));if(cookies.length!==1)return false;
  const value=cookies[0].slice('__Host-zhijian-session='.length);const match=/^(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(value);if(!match)return false;
  const expiry=Number(match[1]);return expiry>now&&expiry<=now+30*86400_000&&equal(match[2],signature(match[1],config));
}
export function shareOriginAllowed(origin:string|undefined,config:ShareConfig,port:number):boolean{return !!origin&&config.enabled&&([...config.origins,`http://127.0.0.1:${port}`,`http://localhost:${port}`]).includes(origin);}
export function shareHostAllowed(host:string|undefined,config:ShareConfig,port:number):boolean{return !!host&&config.enabled&&[...config.origins.map(origin=>new URL(origin).host),`127.0.0.1:${port}`,`localhost:${port}`].includes(host.toLowerCase());}
export function shareState(value:any):any {
  const state=structuredClone(value);state.remote=true;state.keyConfigured=true;state.manual=[];state.library={items:[]};state.xhsLogin={status:'idle'};state.bilibiliLogin={status:'idle'};state.loginWindowOpen=false;
  // The reader has a separate authenticated endpoint; browsing does not need whole source snapshots or local asset paths.
  if(state.digest?.items)for(const item of state.digest.items){if(item.actualContent){const {sha256,kind,coverage}=item.actualContent;item.actualContent={sha256,kind,coverage};}delete item.imageAssets;delete item.creatorId;}
  return state;
}
