import { createServer, type IncomingMessage } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generateDigest, latestDigest, localDate,retryFailedBatches } from "./engine.ts";
import { importCandidate, readJson, saveFeedback, writeJson } from "./store.ts";
import type { Candidate, Feedback, Preferences } from "./types.ts";
import { evidenceLabel, hasReadEvidence, readPlatformLibrary } from "./evidence.ts";
import { checkBilibili, closeBilibili } from "./bilibili.ts";
import { bilibiliLoginState, bilibiliLoginSvg, startBilibiliLogin } from './bilibili-login.ts';
import { isWeekday, WEEKDAY_VIDEO_LIMIT_SECONDS } from './video-policy.ts';
import { checkXiaohongshu, startXhsLogin, xhsLoginState, xhsQr } from './xiaohongshu.ts';
import {calibrateInterests,evaluationReport} from './learning.ts';
import {loadHypotheses,decideBranch,recordBranchHypotheses} from './branches.ts';
import type {History} from './types.ts';
import {loadArticleTranslation} from './translation.ts';
import {syncAndPublishCloud} from './cloud-sync.ts';
import {parseInstruction,feedbackEffects,activeInstructions,RULE_LABELS} from './corrections.ts';
import {normalizeReasonCodes} from './feedback-policy.ts';
import {deliveryHistory} from './delivery-store.ts';
import {weeklyEvaluation} from './evaluation.ts';
import {enrichEditorial,editorialBalance} from './editorial.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.DAILY_AGENT_PORT || "4783");
const origins = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]);
let generating = false;
let lastError = "";
let mutations = Promise.resolve();
let lastAttempt = 0;
let loginWindowOpen = false;
let lastCloudAttempt=0;

async function body(request: IncomingMessage): Promise<any> {
  let length = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 32_000) throw new Error("提交内容过长");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

function beginGeneration(force: boolean,retry=false,refreshPublication=false): void {
  if (generating) return;
  generating = true; lastError = ""; lastAttempt = Date.now();
  // Serialize all persistent writes against feedback/import requests.
  const job = mutations.then(async () => { if(retry)await retryFailedBatches(root,refreshPublication);else await generateDigest(root, force); });
  mutations = job.catch(() => {});
  void job.catch((error) => { lastError = error instanceof Error ? error.message : "生成失败"; console.error(lastError); }).finally(() => { generating = false; });
}

const staticFiles: Record<string, [string, string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
  '/reader.js':['reader.js','text/javascript; charset=utf-8'],
  '/reader.css':['reader.css','text/css; charset=utf-8'],
  '/manifest.webmanifest':['manifest.webmanifest','application/manifest+json'],
  '/icon.svg':['icon.svg','image/svg+xml'],
};

const server = createServer(async (request, response) => {
  const reply = (status: number, value: unknown): void => { response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); response.end(JSON.stringify(value)); };
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'");
  try {
    if (!origins.has(`http://${request.headers.host}`)) { reply(403, { error: "仅限本机访问" }); return; }
    const url = new URL(request.url || "/", `http://127.0.0.1:${port}`);
    if(request.method==='GET'&&/^\/read\/[a-f0-9]{16}$/.test(url.pathname)){response.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'});response.end(await readFile(`${root}/web/reader.html`));return;}
    if(request.method==='GET'&&/^\/api\/translation\/[a-f0-9]{16}$/.test(url.pathname)){
      const id=url.pathname.split('/').pop()!;const history=await readJson<History>(`${root}/data/history.json`);const item=history.items.find(candidate=>candidate.id===id);if(!item){reply(404,{error:'没有找到这篇文章'});return;}
      try{const translated=await loadArticleTranslation(root,item);reply(200,{title:item.title,titleZh:translated.titleZh,source:item.source,url:item.url,sourceText:item.actualContent!.text,sourceHash:translated.sourceHash,translatedAt:translated.createdAt,coverage:translated.coverage,segments:translated.items});}catch{reply(404,{error:'这篇文章尚无与当前正文匹配的完整译文，请等待下一轮精选准备完成'});}return;
    }
    if(request.method==='GET' && url.pathname==='/api/bilibili/qr.svg') {
      const svg=bilibiliLoginSvg();
      if(!svg) {reply(404,{error:'当前没有有效二维码'});return;}
      response.writeHead(200,{'Content-Type':'image/svg+xml','Cache-Control':'no-store'});response.end(svg);return;
    }
    if(request.method==='GET' && url.pathname==='/api/xiaohongshu/qr.png') {
      const qr=xhsQr();if(!qr){reply(404,{error:'当前没有有效二维码'});return;}
      response.writeHead(200,{'Content-Type':'image/png','Cache-Control':'no-store'});response.end(qr);return;
    }
    if (request.method === "GET" && staticFiles[url.pathname]) {
      const [file, type] = staticFiles[url.pathname];
      response.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" }); response.end(await readFile(`${root}/web/${file}`)); return;
    }
    if (request.method === "GET" && url.pathname === "/api/state") {
      const [digest, preferences, feedback, manual, schedule, library] = await Promise.all([
        latestDigest(root), readJson<Preferences>(`${root}/data/preferences.json`), readJson<Feedback[]>(`${root}/data/feedback.json`),
        readJson<Candidate[]>(`${root}/data/manual-candidates.json`), readJson(`${root}/data/schedule.json`), readPlatformLibrary(root),
      ]);
      const bilibili=await readJson(`${root}/data/bilibili-status.json`).catch(()=>({connected:false,message:'尚未检查后台连接'}));
      const xiaohongshu=await readJson(`${root}/data/xiaohongshu-status.json`).catch(()=>({connected:false,message:'小红书后台尚未连接'}));
      const discovery=await readJson(`${root}/data/discovery-plan.json`).catch(()=>null);
      const [history,hypotheses,progress,sourceCatalog,cloudStatus]=await Promise.all([readJson<History>(`${root}/data/history.json`),loadHypotheses(root),readJson(`${root}/.runtime/progress.json`).catch(()=>null),readJson(`${root}/sources.json`),readJson(`${root}/.runtime/cloud-status.json`).catch(()=>null)]);
      const deliveries=await deliveryHistory(root,history);const displayDigest=digest?{...digest,items:digest.items.map(enrichEditorial)}:null;
      response.setHeader('X-Zhijian-Feedback-Preview','1');
      reply(200, { digest:displayDigest, preferences, feedback, manual, schedule, bilibili, xiaohongshu,xhsLogin:xhsLoginState(),discovery,hypotheses,calibration:calibrateInterests(preferences,feedback),evaluation:evaluationReport(feedback,history),weeklyEvaluation:weeklyEvaluation(feedback,deliveries),editorialBalance:digest?editorialBalance(digest.items):null,feedbackEffects:feedback.map(event=>({id:event.id,createdAt:event.createdAt,effects:feedbackEffects(event)})),preferenceRules:activeInstructions(feedback).map(entry=>({...entry,effect:RULE_LABELS[entry.rule.axis+':'+entry.rule.value]})),progress:generating?progress:null,sourceCatalog,cloudStatus,loginWindowOpen, bilibiliLogin:bilibiliLoginState(), videoPolicy:{weekday:isWeekday(),maxSeconds:isWeekday()?WEEKDAY_VIDEO_LIMIT_SECONDS:null,timezone:'Asia/Shanghai',sort:'duration_asc'}, library: { ...library, items: library.items.map((item) => ({ ...item, evidenceLabel: evidenceLabel(item), contentReady: hasReadEvidence(item) })) }, generating, lastError, keyConfigured: Boolean(process.env.DEEPSEEK_API_KEY) }); return;
    }
    if (request.method === "POST") {
      if (!origins.has(String(request.headers.origin)) || !String(request.headers["content-type"]).startsWith("application/json")) { reply(403, { error: "请求来源不被允许" }); return; }
      const data = await body(request);
      if(url.pathname==='/api/feedback-preview'){const preferences=await readJson<Preferences>(`${root}/data/preferences.json`);const instruction=parseInstruction(data.instruction,preferences);reply(200,{instruction,effects:feedbackEffects({reasonCodes:normalizeReasonCodes(data.reasonCodes),instruction})});return;}
      if(url.pathname==='/api/xiaohongshu/check'){if(generating){reply(409,{error:'请等待本轮生成完成'});return;}reply(200,await checkXiaohongshu(root));return;}
      if(url.pathname==='/api/xiaohongshu/login'){if(generating){reply(409,{error:'请等待本轮生成完成'});return;}await startXhsLogin(root,async()=>{if(!generating)beginGeneration(true);});reply(202,{ok:true});return;}
      if(url.pathname === '/api/bilibili/login') {
        if(loginWindowOpen || generating) { reply(409,{error:generating?'请等待本轮生成完成':'二维码正在等待扫码'}); return; }
        loginWindowOpen=true;lastError='';
        try {
          await startBilibiliLogin(async(success)=>{
            loginWindowOpen=false;
            if(success) {await closeBilibili();const status=await checkBilibili(root);if(status.connected && !generating) beginGeneration(true);}
          });
        } catch(error) {loginWindowOpen=false;throw error;}
        reply(202,{ok:true});return;
      }
      if(url.pathname === '/api/bilibili/check') {
        if(generating) {reply(409,{error:'请等待本轮生成完成'});return;}
        await closeBilibili(); const status=await checkBilibili(root); reply(200,status); return;
      }
      if (url.pathname === "/api/generate") {
        if (generating) { reply(409, { error: "正在生成中" }); return; }
        beginGeneration(data.force === true); reply(202, { ok: true }); return;
      }
      if(url.pathname==='/api/retry'){if(generating){reply(409,{error:'正在阅读中'});return;}if(data.translations!==undefined&&typeof data.translations!=='boolean')throw new Error('无效的译文准备选项');beginGeneration(true,true,data.translations===true);reply(202,{ok:true});return;}
      const change = async (): Promise<void> => {
        if (url.pathname === "/api/feedback") {
          if (typeof data.id !== "string") throw new Error("缺少反馈 ID");
          await saveFeedback(root, data.id, data.rating, typeof data.reason === "string" ? data.reason : "",data.reasonCodes,data.assessment,undefined,data.instruction);
          await recordBranchHypotheses(root,[]);
        } else if(url.pathname==='/api/calibration') {
          if(typeof data.topic!=='string'||!Number.isInteger(data.strength)||data.strength<1||data.strength>5||!['unknown','introductory','intermediate','advanced'].includes(data.level))throw new Error('无效的兴趣强度或学习程度');
          const preferences=await readJson<Preferences>(`${root}/data/preferences.json`);const interest=preferences.interests.find(item=>item.topic===data.topic);if(!interest)throw new Error('没有找到这个兴趣');interest.strength=data.strength;interest.level=data.level;interest.confidence='confirmed';await writeJson(`${root}/data/preferences.json`,preferences);
        } else if(url.pathname==='/api/branch') {
          if(typeof data.id!=='string'||!['accept','dismiss'].includes(data.decision))throw new Error('无效的分支决定');await decideBranch(root,data.id,data.decision);
        } else if (url.pathname === "/api/import") {
          await importCandidate(root, data);
        } else if (url.pathname === "/api/interest") {
          if (typeof data.topic !== "string" || !data.topic.trim() || data.topic.length > 100) throw new Error("请输入 1–100 字的兴趣主题");
          const preferences = await readJson<Preferences>(`${root}/data/preferences.json`);
          if (!preferences.interests.some((item) => item.topic === data.topic.trim())) preferences.interests.push({ topic: data.topic.trim(), confidence: "confirmed", related: [] });
          await writeJson(`${root}/data/preferences.json`, preferences);
        } else if (url.pathname === "/api/schedule") {
          if (typeof data.enabled !== "boolean") throw new Error("无效的定时设置");
          const schedule:{time?:string;timezone?:string}=await readJson<{time?:string;timezone?:string}>(`${root}/data/schedule.json`).catch(()=>({}));
          const time=typeof schedule.time==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule.time)?schedule.time:'21:00';
          await writeJson(`${root}/data/schedule.json`, { enabled: data.enabled, time, timezone: "Asia/Shanghai" });
        } else throw new Error("未知请求");
      };
      const job = mutations.then(change); mutations = job.catch(() => {}); await job;
      reply(200, { ok: true }); return;
    }
    reply(404, { error: "未找到页面" });
  } catch (error) { reply(400, { error: error instanceof Error ? error.message : "请求失败" }); }
});

const scheduler = setInterval(async () => {
  if(generating)return;
  if(Date.now()-lastCloudAttempt>=300_000){lastCloudAttempt=Date.now();const sync=mutations.then(()=>syncAndPublishCloud(root));mutations=sync.catch(()=>{});await sync.catch(()=>{});}
  if (Date.now() - lastAttempt < 3_600_000) return;
  try {
    const schedule = await readJson<{ enabled: boolean; time: string }>(`${root}/data/schedule.json`);
    const clock = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
    if (schedule.enabled && clock >= schedule.time && (await latestDigest(root))?.date !== localDate()) beginGeneration(false);
  } catch { console.error("定时检查失败，请检查本地配置"); }
}, 60_000);

server.on("close", () => {clearInterval(scheduler);void closeBilibili();});
server.listen(port, "127.0.0.1", () => console.log(`每日精选：http://127.0.0.1:${port}（仅本机；每日21:00按上海时区，需服务持续运行）`));
