import {spawn} from 'node:child_process';
import {writeFile,readFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadCloudConfig,newCloudConfig,syncAndPublishCloud} from './cloud-sync.ts';
import {writeJson} from './store.ts';
import qrcode from 'qrcode-generator';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');const localCli=resolve(root,'node_modules/wrangler/bin/wrangler.js');const cli=await readFile(localCli).then(()=>localCli).catch(()=>resolve(root,'.runtime/cloud-tools/node_modules/wrangler/bin/wrangler.js'));
const run=(args:string[],input?:string,echo=true)=>new Promise<string>((done,reject)=>{const child=spawn(process.execPath,[cli,...args],{cwd:root,windowsHide:true,env:{...process.env,WRANGLER_SEND_METRICS:'false'},stdio:['pipe','pipe','pipe']});let result='';child.stdout.on('data',chunk=>{result+=chunk;if(echo)process.stdout.write(chunk);});child.stderr.on('data',chunk=>{result+=chunk;if(echo)process.stderr.write(chunk);});child.on('error',reject);child.on('exit',code=>code===0?done(result):reject(new Error(`托管配置未完成（退出码${code}），请查看上面的说明`)));child.stdin.end(input);});
const mode=process.argv[2]??'deploy';const configFile=resolve(root,'.runtime/cloud-config.json');let config=await loadCloudConfig(root);if(!config){config=newCloudConfig();await writeJson(configFile,config);}
async function enableAutoStart(){
  const startup=resolve(process.env.APPDATA!,'Microsoft/Windows/Start Menu/Programs/Startup/zhijian-daily.lnk');
  const launcher=resolve(root,'.runtime/start-background.vbs');const command=`"${process.execPath}" --experimental-strip-types "${resolve(root,'src/server.ts')}"`;
  const vbQuote=(value:string)=>'"'+value.replaceAll('"','""')+'"';
  const source=`Set shell = CreateObject("WScript.Shell")\r\nshell.CurrentDirectory = ${vbQuote(root)}\r\nshell.Run ${vbQuote(command)}, 0, False\r\n`;
  await writeFile(launcher,Buffer.concat([Buffer.from([255,254]),Buffer.from(source,'utf16le')]));
  const program=`$w=New-Object -ComObject WScript.Shell;$s=$w.CreateShortcut($env:ZHIJIAN_STARTUP);$s.TargetPath=$env:ZHIJIAN_NODE;$s.Arguments=$env:ZHIJIAN_LAUNCHER;$s.WorkingDirectory=$env:ZHIJIAN_ROOT;$s.WindowStyle=7;$s.Description='Zhijian daily generation and cloud publishing';$s.Save()`;
  await new Promise<void>((done,reject)=>{const child=spawn('powershell.exe',['-NoProfile','-Command',program],{windowsHide:true,env:{...process.env,ZHIJIAN_STARTUP:startup,ZHIJIAN_NODE:resolve(process.env.SystemRoot!,'System32/wscript.exe'),ZHIJIAN_LAUNCHER:`"${launcher}"`,ZHIJIAN_ROOT:root},stdio:'ignore'});child.on('error',reject);child.on('exit',code=>code===0?done():reject(new Error('登录自启动配置失败，请在本机网页检查启动方式')));});
}
if(mode==='login')await run(['login','--browser=false','--scopes','account:read','user:read','workers:write','workers_scripts:write','workers_kv:write','workers_routes:write']);
else if(mode==='prepare')console.log('云端配置已生成；尚未部署或上传。');
else if(mode==='deploy'||mode==='finish'){
  if(mode==='deploy'){
    const output=await run(['deploy','--config','cloud/wrangler.jsonc']);const match=output.match(/https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev/i);if(!match)throw new Error('未找到固定网站地址，请检查Cloudflare的workers.dev设置');
    await run(['secret','bulk','--config','cloud/wrangler.jsonc'],JSON.stringify({UPLOAD_KEY:config.uploadKey,READER_KEY:config.readerKey,SESSION_SECRET:config.sessionSecret}),false);
    config={...config,origin:match[0],enabled:true};await writeJson(configFile,config);
  }
  if(!config.enabled||!config.origin)throw new Error('网站尚未完成部署');await syncAndPublishCloud(root);
  const status=JSON.parse(await readFile(`${root}/.runtime/cloud-status.json`,'utf8'));if(status.status!=='published')throw new Error('网站已部署，但首次上传未完成。电脑端会自动重试。');
  await enableAutoStart();
  const privateLink=config.origin+'/#open='+config.readerKey;const qr=qrcode(0,'M');qr.addData(privateLink);qr.make();const svg=qr.createSvgTag({cellSize:5,margin:20,scalable:true});await writeFile(`${root}/.runtime/cloud-qr.svg`,svg);
  await writeFile(`${root}/.runtime/固定手机入口.html`,`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>枝间 · 固定手机入口</title><style>body{font-family:system-ui;background:#f7f5f0;color:#37352f;margin:0;padding:40px 24px}main{max-width:480px;margin:auto}h1{font-weight:400}svg{width:100%;max-width:320px}a{color:#a46e50;overflow-wrap:anywhere}p{line-height:1.9;color:#746f66}</style><main><h1>✳ 枝间 · 固定手机入口</h1><p>扫码或把完整链接发到自己的安卓手机，添加到浏览器收藏或主屏幕。以后每天用这个地址。</p>${svg}<p><a href="${privateLink}">${privateLink}</a></p><p>电脑早上生成后自动上传；上传成功后电脑可关机。手机反馈保存在网站，下次生成前自动同步。此链接是私人访问凭证，请保管。</p></main></html>`,'utf8');
  console.log('固定阅读网站已部署；二维码和私人入口已保存到 .runtime/固定手机入口.html。');
}else if(mode==='publish')await syncAndPublishCloud(root);else throw new Error('支持 login、prepare、deploy、publish');
