import type {Delivery,DeliveryItem,Digest,Feedback} from './types.ts';
import {readingLane} from './editorial.ts';

export function lowPopularity(item:Digest['items'][number]):boolean|null {
  if(item.platform==='bilibili'||/bilibili\.com/.test(item.url)){return Number.isFinite(item.metrics?.views)?item.metrics!.views!<=3000:null;}
  if(item.platform==='xiaohongshu'||/xiaohongshu\.com/.test(item.url)){return Number.isFinite(item.metrics?.likes)?item.metrics!.likes!<=100:null;}return null;
}
export function deliveryOf(digest:Digest):Delivery {
  return {date:digest.date,generatedAt:digest.generatedAt,items:digest.items.map(item=>({id:item.id,source:item.source,topics:item.topics,relatedTo:item.relatedTo,branch:item.branch,contentLevel:item.contentLevel,technicalDomain:item.technicalFocus?.domain,lowPopularity:lowPopularity(item),readingLane:readingLane(item,new Date(digest.generatedAt))}))};
}
export function mergeDeliveries(values:Delivery[]):Delivery[]{
  const days=new Map<string,Delivery>();for(const value of values){if(!/^\d{4}-\d{2}-\d{2}$/.test(value.date)||!Number.isFinite(Date.parse(value.generatedAt))||!Array.isArray(value.items))continue;const prior=days.get(value.date);const entries=new Map((prior?.items??[]).map(item=>[item.id,item]));for(const item of value.items)entries.set(item.id,item);days.set(value.date,{date:value.date,generatedAt:prior&&prior.generatedAt<value.generatedAt?prior.generatedAt:value.generatedAt,items:[...entries.values()]});}return [...days.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
export function weeklyEvaluation(events:Feedback[],deliveries:Delivery[],now=new Date()){
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'}).format(now);const end=Date.parse(today+'T00:00:00Z')+86400_000;const rows=mergeDeliveries(deliveries).filter(row=>Date.parse(row.generatedAt)<=now.getTime());
  // Latest explicit response per content, ordered by the user event time rather than sync arrival.
  const latest=new Map<string,Feedback>();for(const event of [...events].filter(event=>Date.parse(event.createdAt)<=now.getTime()).sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)))latest.set(event.id,event);
  const period=(start:number,finish:number)=>{
    const days=rows.filter(row=>Date.parse(row.date+'T00:00:00Z')>=start&&Date.parse(row.date+'T00:00:00Z')<finish);const unique=new Map<string,DeliveryItem>();for(const day of days)for(const item of day.items)unique.set(item.id,item);
    const summary=(items:DeliveryItem[])=>{const feedback=items.flatMap(item=>{const event=latest.get(item.id);const first=days.find(day=>day.items.some(entry=>entry.id===item.id));return event&&first&&Date.parse(event.createdAt)>=Date.parse(first.generatedAt)?[event]:[];});const judged=feedback.filter(event=>event.rating==='more'||event.rating==='less');const positive=judged.filter(event=>event.rating==='more').length;const scores=(axis:'quality'|'relevance'|'novelty')=>{const ratings=feedback.flatMap(event=>event.assessment?.[axis]===undefined?[]:[event.assessment[axis]!]);return {count:ratings.length,average:ratings.length?Number((ratings.reduce((a,b)=>a+b,0)/ratings.length).toFixed(2)):null};};
      const reasons:Record<string,number>={};for(const event of feedback)for(const reason of new Set(event.reasonCodes??[]))reasons[reason]=(reasons[reason]??0)+1;
      return {recommended:items.length,evaluated:feedback.length,judged:judged.length,positive,skipped:feedback.length-judged.length,satisfaction:judged.length?Number((positive/judged.length).toFixed(3)):null,coverage:items.length?Number((feedback.length/items.length).toFixed(3)):null,reasons,relevance:scores('relevance'),quality:scores('quality'),novelty:scores('novelty'),sufficient:judged.length>=10};};
    const items=[...unique.values()];const groups=(key:(item:DeliveryItem)=>string)=>{const map=new Map<string,DeliveryItem[]>();for(const item of items){const name=key(item);map.set(name,[...(map.get(name)??[]),item]);}return [...map].map(([name,values])=>({name,...summary(values)})).sort((a,b)=>b.recommended-a.recommended||a.name.localeCompare(b.name));};
    const byTopic=groups(item=>item.relatedTo??item.topics[0]??'主题未标注');const bySource=groups(item=>item.source);
    return {...summary(items),days:days.length,start:new Date(start).toISOString().slice(0,10),end:new Date(finish-86400_000).toISOString().slice(0,10),byTopic,bySource,byLevel:groups(item=>item.contentLevel??'unknown'),byTechnicalDomain:groups(item=>item.technicalDomain??'nontechnical'),lowPopularity:{...summary(items.filter(item=>item.lowPopularity===true)),known:items.filter(item=>item.lowPopularity!==null).length,unknown:items.filter(item=>item.lowPopularity===null).length},diversity:{sources:bySource.length,topics:byTopic.length,largestSourceShare:items.length?(bySource[0]?.recommended??0)/items.length:null,largestTopicShare:items.length?(byTopic[0]?.recommended??0)/items.length:null}};
  };
  const current=period(end-7*86400_000,end),previous=period(end-14*86400_000,end-7*86400_000);const comparable=current.sufficient&&previous.sufficient&&current.days>=3&&previous.days>=3;
  return {current,previous,comparison:{comparable,satisfactionDelta:comparable?Number((current.satisfaction!-previous.satisfaction!).toFixed(3)):null,note:comparable?'仅描述两期已评价内容的变化，不代表改动造成了提升。':'两期各需至少10条明确好坏评价、3天推荐记录，满足前不判断改进效果。'},definitions:{coverage:'已反馈的不同内容数 / 本期推荐的不同内容数；未反馈保持未知。',satisfaction:'值得推荐 /（值得推荐 + 不太合适）；稍后决定不进入满意度分母。',cohort:'按推荐日期分组，同一内容在一期内只计一次；反馈取截至当前的最后一次主动评价。',lowPopularity:'仅按采集时平台快照标记：B站播放≤3000，小红书点赞≤100；不跨平台比较原始数，不据此认定精品。',issues:'重复、广告、主题不对、深度不合适展示标记数，分母为本期已反馈内容。'}};
}
