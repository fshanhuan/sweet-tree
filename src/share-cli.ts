import {writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import qrcode from 'qrcode-generator';
import {readJson,writeJson} from './store.ts';
import {newShareConfig,validateShareConfig,type ShareConfig} from './share-access.ts';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),path=`${root}/.runtime/share-config.json`;
let config:ShareConfig;try{config=validateShareConfig(await readJson(path));}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;config=newShareConfig();}
const [command,value]=process.argv.slice(2);
if(command==='--close'){config.enabled=false;await writeJson(path,config);console.log('网页分享已关闭，现有手机会话也已失效。');}
else if(command==='--init'){config.enabled=true;await writeJson(path,config);}
else if(command==='--origin'){
  config={...config,enabled:true,origins:[value]};validateShareConfig(config);await writeJson(path,config);
  const link=value+'/#open='+config.accessKey;const qr=qrcode(0,'M');qr.addData(link);qr.make();const svg=qr.createSvgTag({cellSize:5,margin:20,scalable:true});await writeFile(`${root}/.runtime/share-qr.svg`,svg);
  const safe=link.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
  await writeFile(`${root}/.runtime/手机访问.html`,`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>枝间 · 手机打开</title><style>body{font-family:system-ui;background:#f7f5f0;color:#37352f;margin:0;padding:40px 24px}main{max-width:480px;margin:auto}h1{font-family:Georgia,serif;font-weight:400}svg{width:100%;max-width:320px;background:white;border-radius:12px}a{color:#a46e50;overflow-wrap:anywhere;font-size:13px}p{line-height:1.9;font-size:14px;color:#746f66}</style><main><h1>✳ 枝间 · 手机打开</h1><p>用安卓浏览器扫码，或把下面的完整链接发到自己的手机。首次打开后会记住登录状态。</p>${svg}<p><a href="${safe}">${safe}</a></p><p>这是私人访问链接，持有者可以阅读、反馈和调整兴趣。请保留 #open= 后的完整内容。</p><p>每3天21:00开始准备。电脑和分享服务需保持运行；当前临时地址会在隧道重启后改变。</p></main></html>`,'utf8');
  console.log(link);
}else throw new Error('请使用 --init、--close 或 --origin HTTPS地址');
