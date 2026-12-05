import { mkdir, open, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { buildRecommendationProfile } from "./profile.ts";
import { selectRecommendations } from "./pi.ts";
import { collectCandidates } from "./sources.ts";
import { readJson, writeJson } from "./store.ts";
import type { Digest, History } from "./types.ts";
import { evidenceLabel, hasReadEvidence } from "./evidence.ts";
import { chooseReadingQueue, prepareReading } from "./reader.ts";
import type { Preferences } from "./types.ts";
import { PIPELINE_VERSION } from "./policy.ts";
import { videoExclusion, orderRecommendations, durationLabel } from './video-policy.ts';
import { platformOf } from './evidence.ts';
import { splitReadingBatches, mergeSelections, sectionStats } from './batches.ts';
import type { SelectionOutcome } from './types.ts';
import type {Feedback} from './types.ts';
import {recordBranchHypotheses} from './branches.ts';
import {commercialSignals} from './quality.ts';
import {preparePublication} from './publication.ts';
import {pullCloudEvents,publishCloudLatest,recordCloudError} from './cloud-sync.ts';
import {deliveryOf,mergeDeliveries} from './evaluation.ts';

export const localDate = (): string => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date());

async function acquireLock(path: string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try { return await open(path, "wx"); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const owner = Number(await readFile(path, "utf8"));
      let stale = false;
      if (Number.isSafeInteger(owner) && owner > 0) {
        try { process.kill(owner, 0); } catch (checkError) { stale = (checkError as NodeJS.ErrnoException).code === "ESRCH"; }
      } else stale = Date.now() - (await stat(path)).mtimeMs > 300_000;
      if (!stale) throw new Error("已有简报正在生成，请稍候");
      await unlink(path);
    }
  }
  throw new Error("无法获取生成锁，请稍后重试");
}

export async function latestDigest(root: string): Promise<Digest | null> {
  try {
    const digest=await readJson<Digest>(`${root}/output/latest.json`);
    const items=orderRecommendations(digest.items.filter(item=>!videoExclusion(item)));
    return {...digest,items,sections:sectionStats(items,digest.sources,digest.batches)};
  } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
}

export function renderDigest(digest: Digest): string {
  const lines = [`# ${digest.date} · 今日精选`, ""];
  if (!digest.items.length) {
    const messages = {
      source_failure: "今天暂时无法获取内容来源，请稍后重试。",
      reading_failure: "发现了候选，但暂未取得符合要求的实际内容；没有根据简介生成推荐。",
      no_new: "候选中暂时没有新的内容。",
      no_match: "今天没有筛选出足够值得推荐的内容。",
      validation_failure: "模型返回内容没有通过校验，请重试。",
      recommended: "今天没有新的推荐。",
    };
    lines.push(messages[digest.status], "");
  }
  let group='';
  for (const item of orderRecommendations(digest.items)) {
    const nextGroup=platformOf(item)==='bilibili'?'B站视频 · 按时长从短到长':platformOf(item)==='xiaohongshu'?'小红书图文':'文章与消息';
    if(nextGroup!==group) {lines.push(`## ${nextGroup}`, '');group=nextGroup;}
    const category = item.path === "exploration" ? `${item.relatedTo} → ${item.branch}` : item.path === "discovery" ? `试着发现：${item.branch}` : "核心兴趣";
    const duration=platformOf(item)==='bilibili'?` · ${durationLabel(item.durationSeconds)}${item.durationScope==='part'?'（当前分集）':''}`:'';
    const translated=item.translation?.status==='ready'&&item.translation.sourceHash===item.actualContent?.sha256;
    lines.push(`### ${translated?item.translation!.titleZh:item.title}`, "", `${item.source} · ${category}${duration}${item.contentCategory==='technical'?' · 技术文章':''}`, "", item.summary, "", `为什么给你：${item.why}`, "", ...(translated?[`[阅读中文译文](http://127.0.0.1:4783/read/${item.id}) · [英文原文](${item.url})`]:[`[查看原文](${item.url})`]), "", `反馈 ID：${item.id} · ${evidenceLabel(item)}`, "");
    for(const quote of item.support ?? []) lines.push(`> 正文依据：${quote}`, "");
  }
  lines.push(`候选 ${digest.candidateCount} 条 · 来源成功 ${digest.sources.filter((source) => source.status === "ok").length}/${digest.sources.length} 个`);
  return lines.join("\n");
}

export async function generateDigest(root: string, force = false): Promise<Digest> {
  await pullCloudEvents(root).catch(error=>recordCloudError(root,error));
  const date = localDate();
  const cached = await latestDigest(root);
  if (!force && cached?.pipelineVersion === PIPELINE_VERSION && cached?.date === date && !["source_failure", "reading_failure", "validation_failure"].includes(cached.status)){await publishCloudLatest(root).catch(error=>recordCloudError(root,error));return cached;}
  if (!process.env.DEEPSEEK_API_KEY) throw new Error("请先设置 Windows 用户环境变量 DEEPSEEK_API_KEY，再重启服务");
  await mkdir(`${root}/.runtime`, { recursive: true });
  const lockPath = `${root}/.runtime/generate.lock`;
  const lock = await acquireLock(lockPath);
  try {
    await lock.writeFile(String(process.pid));
    await writeJson(`${root}/.runtime/progress.json`,{stage:'寻找新的内容',current:0,total:0});
    const collection = await collectCandidates(root);
    await writeJson(`${root}/data/last-candidates.json`, collection.candidates);
    const history = await readJson<History>(`${root}/data/history.json`);
    const seen = new Set(history.recommended);
    const previouslyShownToday = new Set(cached?.date === date ? cached.items.map((item) => item.id) : []);
    const unseen = collection.candidates.filter((candidate) => !candidate.savedByUser && (!seen.has(candidate.id) || previouslyShownToday.has(candidate.id)) && (!candidate.publishedAt || Date.parse(candidate.publishedAt) <= Date.now() + 86_400_000));
    const preferences = await readJson<Preferences>(`${root}/data/preferences.json`);
    const queue = chooseReadingQueue(unseen,preferences.interests.flatMap(interest=>[interest.topic,...interest.related]));
    console.info(`读取实际内容：${queue.length} 条候选；简介不会直接进入最终推荐。`);
    await writeJson(`${root}/.runtime/progress.json`,{stage:'获取正文、字幕与图片',current:0,total:queue.length});
    const reading = await prepareReading(root,queue,async(current,total,title)=>{await writeJson(`${root}/.runtime/progress.json`,{stage:'获取正文、字幕与图片',current,total,title});});
    const candidates = reading.candidates.filter(candidate=>hasReadEvidence(candidate) && !videoExclusion(candidate));
    await writeJson(`${root}/data/last-reading.json`,{discovered:unseen.length,attempted:reading.attempted,available:reading.available,suppliedToAI:candidates.length,failures:reading.failures});
    const profile = await buildRecommendationProfile(`${root}/data/preferences.json`, `${root}/data/feedback.json`);
    const groups=splitReadingBatches(candidates);
    const outcomes:SelectionOutcome[]=[];const batches:NonNullable<Digest['batches']>=[];let nextBatch=0;
    console.info(`分为${groups.length}批完整阅读，不再因单次总上下文预算丢弃后续内容。`);
    await writeJson(`${root}/.runtime/progress.json`,{stage:'逐批阅读与质量评估',current:0,total:groups.length});
    await Promise.all(Array.from({length:Math.min(2,groups.length)},async()=>{
      while(nextBatch<groups.length){const index=nextBatch++;const group=groups[index];const characters=group.reduce((sum,item)=>sum+item.actualContent!.text.length,0);
        try {const outcome=await selectRecommendations(root,profile,group,index);outcomes.push(outcome);batches.push({index,count:group.length,characters,status:'ok'});console.info(`第${index+1}/${groups.length}批已读，合格${outcome.items.length}条。`);}
        catch(error){const message=error instanceof Error?error.message:'推荐AI阅读失败';batches.push({index,count:group.length,characters,status:'failed',error:message});console.info(`第${index+1}批读取失败：${message}`);}
        await writeJson(`${root}/.runtime/progress.json`,{stage:'逐批阅读与质量评估',current:batches.length,total:groups.length}).catch(()=>{});
      }
    }));
    if(groups.length&&!outcomes.length)throw new Error('所有推荐阅读批次失败，保留原有清单；请检查模型与网络');
    const feedback=await readJson<Feedback[]>(`${root}/data/feedback.json`);
    const publication=await preparePublication(root,outcomes,candidates,preferences,feedback,async(current,total)=>{await writeJson(`${root}/.runtime/progress.json`,{stage:'提前准备英文文章的中文译文',current,total}).catch(()=>{});});
    const chosen=publication.items;
    await recordBranchHypotheses(root,outcomes.flatMap(outcome=>outcome.items.map(item=>({...candidates.find(candidate=>candidate.id===item.id)!,...item}))));
    await writeJson(`${root}/.runtime/selection-pool.json`,{date,candidates,outcomes});
    const proposedCount=outcomes.reduce((sum,item)=>sum+item.proposedCount,0);
    const usage=outcomes.reduce((sum,item)=>({input:sum.input+(item.usage?.input??0),output:sum.output+(item.usage?.output??0),cost:sum.cost+(item.usage?.cost??0)}),{input:0,output:0,cost:0});
    const digest: Digest = {
      date, generatedAt: new Date().toISOString(), candidateCount: candidates.length, sources: collection.sources,
      status: chosen.length ? "recommended" : proposedCount ? "validation_failure" : candidates.length ? "no_match" : collection.sources.every((source) => source.status === "failed") && !collection.candidates.length ? "source_failure" : unseen.length ? "reading_failure" : "no_new",
      items: orderRecommendations(chosen),
      usage,
      sections:sectionStats(chosen,collection.sources,batches),batches:batches.sort((a,b)=>a.index-b.index),
      pipelineVersion:PIPELINE_VERSION,
      articleBalance:publication.articleBalance,
      screening:{proposed:outcomes.reduce((sum,item)=>sum+item.proposedCount,0),validated:outcomes.reduce((sum,item)=>sum+item.items.length,0),rejected:outcomes.reduce((sum,item)=>sum+item.rejectedCount,0),commercialFlags:candidates.filter(item=>commercialSignals(item).matches.length).length},
      reading:{discovered:unseen.length,attempted:reading.attempted,available:reading.available,suppliedToAI:candidates.length,failures:reading.failures},
    };
    await writeJson(`${root}/data/last-reading.json`,{...digest.reading,batches:digest.batches,sections:digest.sections});
    await mkdir(`${root}/output`, { recursive: true });
    await writeJson(`${root}/output/${date}.json`, digest);
    await writeFile(`${root}/output/${date}.md`, renderDigest(digest), "utf8");
    history.recommended = [...new Set([...history.recommended, ...digest.items.map((item) => item.id)])];
    const itemMap = new Map(history.items.map((item) => [item.id, item]));
    const metaMap = new Map(history.recommendationMeta.map((item) => [item.id, item]));
    for (const item of digest.items) { itemMap.set(item.id, item); metaMap.set(item.id, { id: item.id, path: item.path, branch: item.branch, relatedTo: item.relatedTo }); }
    history.items = [...itemMap.values()]; history.recommendationMeta = [...metaMap.values()];
    history.deliveries=mergeDeliveries([...(history.deliveries??[]),deliveryOf(digest)]);
    await writeJson(`${root}/data/history.json`, history);
    await writeJson(`${root}/output/latest.json`, digest);
    await publishCloudLatest(root).catch(error=>recordCloudError(root,error));
    return digest;
  } finally { await lock.close(); await unlink(lockPath); }
}

export async function retryFailedBatches(root:string,refreshPublication=false):Promise<Digest> {
  await pullCloudEvents(root).catch(error=>recordCloudError(root,error));
  const digest=await latestDigest(root);
  const pool=await readJson<{date:string;candidates:import('./types.ts').Candidate[];outcomes:SelectionOutcome[]}>(`${root}/.runtime/selection-pool.json`);
  if(!digest||digest.date!==localDate()||pool.date!==digest.date||digest.pipelineVersion!==PIPELINE_VERSION)throw new Error('没有可重试的本轮完整阅读材料，请重新筛选');
  const failed=digest.batches?.filter(batch=>batch.status==='failed')??[];if(!failed.length&&!digest.articleBalance?.translationFailures.length&&!refreshPublication)return digest;
  const lockPath=`${root}/.runtime/generate.lock`;const lock=await acquireLock(lockPath);
  try{
    await lock.writeFile(String(process.pid));const groups=splitReadingBatches(pool.candidates);
    const profile=await buildRecommendationProfile(`${root}/data/preferences.json`,`${root}/data/feedback.json`);
    const batches=[...(digest.batches??[])];let completed=0;
    await writeJson(`${root}/.runtime/progress.json`,{stage:'重试未完成的阅读',current:0,total:failed.length}).catch(()=>{});
    for(const batch of failed){
      try{const group=groups[batch.index];if(!group||group.length!==batch.count)throw new Error('阅读批次与本轮缓存不对应');const outcome=await selectRecommendations(root,profile,group,batch.index);pool.outcomes.push(outcome);batches[batch.index]={...batch,status:'ok',error:undefined};console.info(`重试第${batch.index+1}批完成，合格${outcome.items.length}条。`);}
      catch(error){batches[batch.index]={...batch,status:'failed',error:error instanceof Error?error.message:'本批重试失败'};}
      completed++;await writeJson(`${root}/.runtime/progress.json`,{stage:'重试未完成的阅读',current:completed,total:failed.length}).catch(()=>{});
    }
    const [preferences,feedback,history]=await Promise.all([readJson<Preferences>(`${root}/data/preferences.json`),readJson<Feedback[]>(`${root}/data/feedback.json`),readJson<History>(`${root}/data/history.json`)]);
    const publication=await preparePublication(root,pool.outcomes,pool.candidates,preferences,feedback,async(current,total)=>{await writeJson(`${root}/.runtime/progress.json`,{stage:'提前准备英文文章的中文译文',current,total}).catch(()=>{});});
    const items=orderRecommendations(publication.items);
    const proposed=pool.outcomes.reduce((sum,item)=>sum+item.proposedCount,0),validated=pool.outcomes.reduce((sum,item)=>sum+item.items.length,0);
    const updated:Digest={...digest,status:items.length?'recommended':digest.status,generatedAt:new Date().toISOString(),items,batches,articleBalance:publication.articleBalance,sections:sectionStats(items,digest.sources,batches),screening:{proposed,validated,rejected:Math.max(0,proposed-validated),commercialFlags:digest.screening?.commercialFlags??0},usage:pool.outcomes.reduce((sum,item)=>({input:sum.input+(item.usage?.input??0),output:sum.output+(item.usage?.output??0),cost:sum.cost+(item.usage?.cost??0)}),{input:0,output:0,cost:0})};
    await recordBranchHypotheses(root,pool.outcomes.flatMap(outcome=>outcome.items.map(item=>({...pool.candidates.find(candidate=>candidate.id===item.id)!,...item}))));
    for(const item of items){if(!history.recommended.includes(item.id))history.recommended.push(item.id);const index=history.items.findIndex(existing=>existing.id===item.id);if(index<0)history.items.push(item);else history.items[index]=item;const meta={id:item.id,path:item.path,branch:item.branch,relatedTo:item.relatedTo};const mi=history.recommendationMeta.findIndex(existing=>existing.id===item.id);if(mi<0)history.recommendationMeta.push(meta);else history.recommendationMeta[mi]=meta;}
    history.deliveries=mergeDeliveries([...(history.deliveries??[]),deliveryOf(updated)]);
    await writeJson(`${root}/data/history.json`,history);await writeJson(`${root}/.runtime/selection-pool.json`,pool);
    await writeJson(`${root}/output/${updated.date}.json`,updated);await writeFile(`${root}/output/${updated.date}.md`,renderDigest(updated),'utf8');await writeJson(`${root}/data/last-reading.json`,{...updated.reading,batches,sections:updated.sections});await writeJson(`${root}/output/latest.json`,updated);await publishCloudLatest(root).catch(error=>recordCloudError(root,error));return updated;
  }finally{await lock.close();await unlink(lockPath);}
}
