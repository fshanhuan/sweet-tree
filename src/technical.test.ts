import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mergeSelections} from './batches.ts';
import {validateTechnicalFocus,isTechnical} from './technical.ts';
import {preparePublication} from './publication.ts';
import type {Candidate,Preferences,SelectionOutcome} from './types.ts';
const preferences:Preferences={status:'calibrating',interests:[],exclusions:[],preferredFormats:[],preferredPlatforms:[],qualitySignals:[],examples:{liked:[],disliked:[]},editorial:{technicalArticles:4,translateEnglish:true}};
const make=(id:string):Candidate=>({id,title:id,url:'https://example.com/'+id,source:'source-'+id,language:'zh-CN',publishedAt:null,description:'',topics:[],actualContent:{text:'The kernel schedules work using a priority queue. '.repeat(8),sha256:'test',coverage:'full_text',fetchedAt:'',kind:'article',url:'https://example.com/'+id}});
const focus={domain:'software' as const,concepts:['kernel'],takeaway:'通过优先级队列组织内核中的待处理任务。'};
test('technical classification requires concrete concepts present in the actual body',()=>{
  assert.ok(validateTechnicalFocus(focus,make('one')));assert.equal(validateTechnicalFocus({...focus,concepts:['invented algorithm']},make('one')),undefined);assert.equal(validateTechnicalFocus({...focus,takeaway:'好文章'},make('one')),undefined);
});
test('four technical article slots cannot be replaced by high-scoring nontechnical news',()=>{
  const candidates=Array.from({length:10},(_,index)=>make(String(index)));const outcome:SelectionOutcome={proposedCount:10,rejectedCount:0,items:candidates.map((item,index)=>({id:item.id,kind:'extra',path:'core',summary:'导读',why:'价值',fit:4,quality:index<4?4:5,contentCategory:index<4?'technical':'news',technicalFocus:index<4?focus:undefined}))};
  const selected=mergeSelections([outcome],candidates,preferences);assert.equal(selected.length,6);assert.equal(selected.filter(isTechnical).length,4);
  const short=mergeSelections([{...outcome,items:outcome.items.filter((item,index)=>index===0||index>=4)}],candidates,preferences);assert.equal(short.filter(isTechnical).length,1);assert.equal(short.filter(item=>!isTechnical(item)).length,2);
});
test('English articles are published only after translation preparation succeeds, with eligible backfill on failure',async()=>{
  const candidates=Array.from({length:8},(_,index)=>({...make(String(index)),language:index<2?'en':'zh-CN'}));const outcome:SelectionOutcome={proposedCount:8,rejectedCount:0,items:candidates.map(item=>({id:item.id,kind:'extra',path:'core',summary:'导读',why:'价值',fit:4,quality:item.language==='en'?5:4}))};
  const result=await preparePublication('test',[outcome],candidates,{...preferences,editorial:{technicalArticles:0,translateEnglish:true}},[],undefined,async(_root,item)=>{if(item.id==='0')throw new Error('test translation failed');return {status:'ready',titleZh:'准备好的中文译文',sourceHash:item.actualContent!.sha256,model:'test',createdAt:'',coverage:'full_extracted_text',segments:1};});
  assert.equal(result.items.length,6);assert.equal(result.items.some(item=>item.id==='0'),false);assert.ok(result.items.filter(item=>item.language==='en').every(item=>item.translation?.status==='ready'));assert.equal(result.articleBalance.translationFailures.length,1);
});
