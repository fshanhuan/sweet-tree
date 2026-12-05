import type { Feedback, Preferences } from './types.ts';
import { readJson, writeJson } from './store.ts';
import {calibrateInterests} from './learning.ts';
import {loadHypotheses} from './branches.ts';
import type {BranchHypothesis} from './types.ts';
export type SearchTask={query:string;root:string;branch:string;lane:'core'|'adjacent'|'recent'|'creator'|'gem'};
const neighborhoods: {match:RegExp;anchor?:string;context?:RegExp;core:string[];adjacent:string[]}[]=[
  {match:/摄影|调色|色彩|影像/,anchor:'摄影',context:/摄影|调色|色彩|影像|布光|镜头|电影|光线/,core:['曲线调色 实操','色彩管理 工作流','摄影布光 案例'],adjacent:['视觉叙事 镜头语言','电影色彩分析','光线 塑形 原理']},
  {match:/音乐|和弦|和声|编曲|声音/,anchor:'音乐',context:/音乐|和弦|和声|编曲|声音|配器|配乐|混音|声学/,core:['和弦编配 声部进行','配器 实战','声音设计 制作过程'],adjacent:['电影配乐 动机发展','节奏编排 律动','声学 混音 原理']},
  {match:/嵌入|硬件|开源/,core:['嵌入式 项目复盘','ESP32 低功耗 实测'],adjacent:['交互装置 开源 制作','传感器 数据可视化']},
  {match:/人工智能|AI/i,core:['AI 创作 工作流 实测','本地智能体 实践'],adjacent:['人机交互 设计 案例','学习方法 实证']},
];
export function buildDiscoveryPlan(preferences:Preferences,feedback:Feedback[],date=new Date(),hypotheses:BranchHypothesis[]=[]):SearchTask[] {
  const day=Math.floor((Date.parse(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'}).format(date)+'T00:00:00Z'))/86_400_000);
  const roots=calibrateInterests(preferences,feedback).sort((a,b)=>Number(a.confidence==='provisional')-Number(b.confidence==='provisional')||b.strength-a.strength);
  const latest=new Map<string,Feedback>();feedback.forEach(item=>latest.set(item.id,item));
  const tasks:SearchTask[]=[];
  for(const [index,interest] of roots.entries()) {
    const zone=neighborhoods.find(item=>item.match.test(interest.topic));
    const liked=[...latest.values()].filter(item=>item.rating==='more' && (item.relatedTo===interest.topic || item.topics.includes(interest.topic))).map(item=>item.branch).filter((item):item is string=>Boolean(item));
    const core=[...liked,...interest.related,...(zone?.core??[interest.topic+' 深度教程'])];
    const adjacent=zone?.adjacent??[interest.topic+' 原理 案例'];
    // Keep broad branches such as “作品分析” in their originating subject.
    const contextualize=(query:string)=>zone?.anchor && !zone.context?.test(query)?`${zone.anchor} ${query}`:query;
    tasks.push({query:contextualize(core[(day+index)%core.length]),root:interest.topic,branch:interest.topic,lane:'core'});
    tasks.push({query:contextualize(adjacent[(day+index)%adjacent.length]),root:interest.topic,branch:adjacent[(day+index)%adjacent.length],lane:'adjacent'});
  }
  // Different roots get a turn before any one root gets another query.
  const alternating=[...tasks.filter(x=>x.lane==='core'),...tasks.filter(x=>x.lane==='adjacent')];
  const selected=[...alternating.slice(0,Math.min(4,roots.length))];
  const extensions=alternating.filter(x=>x.lane==='adjacent');
  const confirmedExtensions=extensions.filter(task=>roots.some(root=>root.topic===task.root&&root.confidence!=='provisional'));
  if(confirmedExtensions.length)selected.push(confirmedExtensions[day%confirmedExtensions.length]);
  if(extensions.length) selected.push(extensions[(day+1)%extensions.length]);
  const trial=hypotheses.filter(entry=>entry.status==='testing'&&Date.parse(entry.createdAt)>date.getTime()-30*86_400_000&&roots.some(root=>root.topic===entry.parent));
  if(trial.length){const entry=trial[day%trial.length];const parent=roots.find(root=>root.topic===entry.parent)!;const zone=neighborhoods.find(item=>item.match.test(parent.topic));const query=zone?.anchor&&!zone.context?.test(entry.topic)?`${zone.anchor} ${entry.topic}`:entry.topic;selected.splice(Math.min(3,selected.length),0,{query,root:entry.parent,branch:entry.topic,lane:'adjacent'});}
  const confirmed=roots.filter(root=>root.confidence!=='provisional');
  if(confirmed.length){const root=confirmed[day%confirmed.length];const zone=neighborhoods.find(item=>item.match.test(root.topic));const queries=zone?.core??[root.topic+' 方法 实例'];selected.push({query:queries[(day+1)%queries.length],root:root.topic,branch:root.topic,lane:'gem'});}
  // A separate recent-search task remains even when its text matches a core query.
  return [...new Map(selected.map(item=>[item.query+'\0'+item.lane,item])).values()].slice(0,8);
}
export async function loadDiscoveryPlan(root:string):Promise<SearchTask[]> {
  const [preferences,feedback]=await Promise.all([readJson<Preferences>(`${root}/data/preferences.json`),readJson<Feedback[]>(`${root}/data/feedback.json`)]);
  const plan=buildDiscoveryPlan(preferences,feedback,new Date(),await loadHypotheses(root));
  await writeJson(`${root}/data/discovery-plan.json`,{date:new Date().toISOString(),tasks:plan});
  return plan;
}
