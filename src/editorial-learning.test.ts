import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mergeSelections} from './batches.ts';
import {parseInstruction,instructionEffects,activeInstructions,instructionAdjustment,feedbackEffects} from './corrections.ts';
import {readingLane,validateReadingPurpose,validateContentTraits} from './editorial.ts';
import {weeklyEvaluation,mergeDeliveries} from './evaluation.ts';
import {latestFeedback} from './learning.ts';
import {chooseReadingQueue} from './reader.ts';
import type {RecommendedItem,Preferences,Feedback,Delivery,DeliveryItem} from './types.ts';
const prefs:Preferences={status:'confirmed',interests:[{topic:'摄影与调色',related:['色彩科学'],confidence:'confirmed'},{topic:'音乐',related:[],confidence:'confirmed'}],editorial:{technicalArticles:4,translateEnglish:false,diversify:true},exclusions:[],preferredFormats:[],preferredPlatforms:[],qualitySignals:[],examples:{liked:[],disliked:[]}};
const make=(id:string,domain='software',source=id):RecommendedItem=>({id,title:id,url:`https://${source}.example.com/${id}`,source,language:'zh-CN',topics:[domain==='imaging'?'摄影与调色':domain==='audio'?'音乐':'软件'],description:'',publishedAt:null,summary:'具体学习内容',why:'正文提供可迁移方法',kind:'main',quality:4,fit:4,path:'core',contentCategory:'technical',technicalFocus:{domain:domain as any,concepts:['kernel'],takeaway:'具体方法及操作步骤'},actualContent:{text:'The kernel uses a priority queue. '.repeat(8),kind:'article',coverage:'full_text',sha256:'test',fetchedAt:'',url:'https://example.com'}});
test('creative technical candidates retain seats while source, domain and computing family caps prevent a narrow digest',()=>{
  const items=[make('s1'),make('s2'),make('s3'),make('a1','ai'),make('a2','ai'),make('h1','hardware'),make('i1','imaging'),make('m1','audio'),{...make('e1'),contentCategory:'essay' as const,technicalFocus:undefined},{...make('e2'),contentCategory:'essay' as const,technicalFocus:undefined}];
  const selected=mergeSelections([{items,proposedCount:items.length,rejectedCount:0}],items,prefs);assert.equal(selected.length,6);assert.ok(selected.some(item=>item.technicalFocus?.domain==='imaging'));assert.ok(selected.some(item=>item.technicalFocus?.domain==='audio'));assert.ok(selected.filter(item=>item.technicalFocus?.domain==='software').length<=2);
  const onlyComputing=mergeSelections([{items:items.slice(0,6),proposedCount:6,rejectedCount:0}],items,prefs);assert.equal(onlyComputing.length,3);assert.ok(onlyComputing.filter(item=>item.technicalFocus?.domain==='software').length<=2);
  const sameSource=items.map(item=>({...item,source:'same',url:'https://same.example.com/'+item.id,creator:item.id}));assert.equal(mergeSelections([{items:sameSource,proposedCount:10,rejectedCount:0}],sameSource,prefs).length,2);
});
test('the reading queue gives photography and music sources real opportunities before prolific computing feeds',()=>{
  const items=[...Array.from({length:100},(_,i)=>({...make('s'+i),technicalCandidate:true})),{...make('photo','imaging'),topics:['摄影']},{...make('music','audio'),topics:['音乐']}];const queue=chooseReadingQueue(items,['AI']);assert.ok(queue.some(item=>item.id==='photo'));assert.ok(queue.some(item=>item.id==='music'));assert.equal(new Set(queue.map(item=>item.id)).size,queue.length);assert.ok(queue.length<=60);
});
test('specific natural language feedback produces scoped, reviewable rules and rejects guessing negations',()=>{
  const instruction=parseInstruction({text:'多一些原理，少一些工具介绍',scope:'摄影与调色'},prefs)!;assert.deepEqual(instruction.rules,[{axis:'approach',value:'principles'},{axis:'tools',value:'reduce'}]);assert.equal(instruction.unmatched.length,0);assert.equal(instructionEffects(instruction).length,2);
  const uncertain=parseInstruction({text:'不要减少工具介绍；推荐得有灵气一些；不要更深入',scope:'all'},prefs)!;assert.equal(uncertain.rules.length,0);assert.equal(uncertain.unmatched.length,3);assert.throws(()=>parseInstruction({text:'多讲原理',scope:'外部伪造主题'},prefs));
  const event:Feedback={id:'f',title:'f',topics:['摄影'],rating:'skip',reasonCodes:['no_time'],instruction,createdAt:'2026-12-05T01:00:00Z'};
  const candidate={...make('i','imaging'),contentTraits:[{kind:'principles' as const,support:'原文的原理讲解证据'}]};assert.equal(instructionAdjustment(candidate,[event],prefs),4);assert.equal(instructionAdjustment(make('m','audio'),[event],prefs),0);assert.ok(feedbackEffects(event).some(text=>text.includes('不降低主题兴趣')));
});
test('latest explicit preference replaces only the same scope and axis, even when old feedback arrives later',()=>{
  const event:Feedback={id:'a',title:'a',topics:[],rating:'more',createdAt:'2026-12-04T01:00:00Z',instruction:parseInstruction({text:'多些原理，少一些工具介绍',scope:'all'},prefs)};const newer={...event,id:'b',createdAt:'2026-12-05T01:00:00Z',instruction:parseInstruction({text:'多些实操',scope:'all'},prefs)};
  const rules=activeInstructions([newer,event]);assert.equal(rules.find(entry=>entry.rule.axis==='approach')?.rule.value,'practical');assert.equal(rules.find(entry=>entry.rule.axis==='tools')?.rule.value,'reduce');assert.equal(latestFeedback([{...event,id:'same'},{...newer,id:'same'},{...event,id:'same'}])[0].createdAt,newer.createdAt);
});
test('news freshness requires a real recent date, while old tutorials retain their evergreen lane and traits require body evidence',()=>{
  const item=make('i','imaging'),now=new Date('2026-12-05T04:00:00Z');const purpose={kind:'news' as const,reason:'这篇文章介绍一项明确发布的近期事件',support:item.actualContent!.text.slice(0,40)};
  assert.ok(validateReadingPurpose(purpose,item));assert.equal(validateReadingPurpose({...purpose,support:'这不是原文中真实存在的一句引文'},item),undefined);
  assert.ok(validateReadingPurpose({...purpose,support:[purpose.support]},item));assert.equal(validateReadingPurpose({...purpose,support:['无效原文引用数组也应被拒绝']},item),undefined);
  assert.equal(readingLane({...item,readingPurpose:purpose,publishedAt:'2026-12-04T04:00:00Z'},now),'news');assert.equal(readingLane({...item,readingPurpose:purpose,publishedAt:null},now),'archive');assert.equal(readingLane({...item,readingPurpose:purpose,publishedAt:'2026-12-06T04:00:00Z'},now),'archive');assert.equal(readingLane({...item,readingPurpose:{...purpose,kind:'evergreen'},publishedAt:'2020-01-01'},now),'evergreen');assert.equal(readingLane(item,now),'unknown');
  assert.equal(validateContentTraits([{kind:'principles',support:purpose.support},{kind:'buying',support:'编造的消费引文不能当成正文的购买证据'}],item)?.length,1);
});
const row=(id:string):DeliveryItem=>({id,source:'source',topics:['摄影'],contentLevel:'advanced',lowPopularity:id==='a',readingLane:'evergreen'});
test('weekly evaluation uses delivery cohorts, deduplicates content and revisions, and keeps skips and unknowns out of satisfaction',()=>{
  const deliveries:Delivery[]=[{date:'2026-12-04',generatedAt:'2026-12-04T01:00:00Z',items:[row('a'),row('b'),row('c'),row('d')]},{date:'2026-12-05',generatedAt:'2026-12-05T01:00:00Z',items:[row('a')]}];const base:Feedback={id:'a',title:'a',topics:['摄影'],rating:'less',createdAt:'2026-12-04T02:00:00Z',assessment:{quality:1}};
  const report=weeklyEvaluation([base,{...base,rating:'more',createdAt:'2026-12-05T02:00:00Z',assessment:{quality:5}},{...base,id:'b',rating:'skip',reasonCodes:['no_time'],assessment:{}},{...base,id:'c',createdAt:'2026-12-01T01:00:00Z'}],deliveries,new Date('2026-12-05T04:00:00Z'));
  assert.equal(report.current.recommended,4);assert.equal(report.current.evaluated,2);assert.equal(report.current.judged,1);assert.equal(report.current.positive,1);assert.equal(report.current.coverage,.5);assert.equal(report.current.quality.count,1);assert.equal(report.current.quality.average,5);assert.equal(report.current.lowPopularity.positive,1);assert.equal(report.comparison.comparable,false);assert.equal(report.comparison.satisfactionDelta,null);assert.equal(weeklyEvaluation([],deliveries).current.satisfaction,null);
  assert.equal(mergeDeliveries([deliveries[0],deliveries[0]])[0].items.length,4);
});
test('weekly comparison opens only when both independent cohorts have enough real ratings and delivery days',()=>{
  const deliveries:Delivery[]=[],events:Feedback[]=[];for(const [offset,dates] of [[0,['2026-12-03','2026-12-04','2026-12-05']],[1,['2026-11-26','2026-11-27','2026-11-28']]] as const)for(const [d,date] of dates.entries()){const items=Array.from({length:4},(_,i)=>row(`${offset}-${d}-${i}`));deliveries.push({date,generatedAt:date+'T01:00:00Z',items});for(const item of items)events.push({id:item.id,title:item.id,topics:['摄影'],rating:offset===0?'more':'less',createdAt:date+'T02:00:00Z'});}
  const report=weeklyEvaluation(events,deliveries,new Date('2026-12-05T04:00:00Z'));assert.equal(report.comparison.comparable,true);assert.equal(report.comparison.satisfactionDelta,1);assert.equal(report.previous.judged,12);
});
