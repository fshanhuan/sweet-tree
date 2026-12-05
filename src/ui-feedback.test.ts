import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {cloudView,type CloudSnapshot} from './cloud-protocol.ts';
import {parseInstruction,feedbackEffects} from './corrections.ts';
test('phone UI separates recent news from perennial learning, previews scoped changes, and displays real evaluation denominators',async()=>{
  const html=await readFile(new URL('../web/index.html',import.meta.url),'utf8');const script=await readFile(new URL('../web/app.js',import.meta.url),'utf8');const now=new Date().toISOString();
  const base:any={id:'0123456789abcdef',title:'色彩管理的原理',url:'https://example.com/photo',source:'摄影源',topics:['摄影与调色'],summary:'原理与步骤',why:'有学习价值',language:'zh-CN',publishedAt:'2020-01-01',kind:'main',contentCategory:'technical',technicalFocus:{domain:'imaging',concepts:['RGB'],takeaway:'具体的色彩管理方法'},readingPurpose:{kind:'evergreen'},actualContent:{sha256:'body'},readHash:'body'};
  const snapshot:CloudSnapshot={version:1,publishedAt:now,cursor:0,translations:{},catalog:[],state:{digest:{date:now.slice(0,10),generatedAt:now,pipelineVersion:8,candidateCount:2,items:[base,{...base,id:'abcdef0123456789',title:'近期技术消息',contentCategory:'news',technicalFocus:undefined,publishedAt:now,readingPurpose:{kind:'news'}}],articleBalance:{technicalActual:1,technicalTarget:4,translationFailures:[]}},preferences:{status:'confirmed',interests:[{topic:'摄影与调色',related:[],confidence:'confirmed'}],editorial:{technicalArticles:4,diversify:true}},feedback:[],hypotheses:[],sourceCatalog:[],manual:[],library:{items:[]},schedule:{enabled:true},deliveries:[],discovery:{tasks:[]}}};
  const dom=new JSDOM(html,{url:'https://reader.example/',runScripts:'outside-only'}),window=dom.window as any;let state=cloudView(snapshot,[],[]);const submitted:any[]=[];
  window.IntersectionObserver=class{observe(){} disconnect(){}};window.setInterval=()=>0;window.fetch=async(path:string,options?:RequestInit)=>{
    if(path==='/api/state')return Response.json(state);
    const input=JSON.parse(String(options?.body));if(path==='/api/feedback-preview'){const instruction=parseInstruction(input.instruction,snapshot.state.preferences);return Response.json({instruction,effects:feedbackEffects({...input,instruction})});}
    if(path==='/api/feedback'){submitted.push(input);snapshot.state.feedback.push({...input,title:base.title,topics:base.topics,createdAt:new Date().toISOString(),instruction:parseInstruction(input.instruction,snapshot.state.preferences)});state=cloudView(snapshot,[],[]);return Response.json({ok:true});}throw new Error('Unexpected endpoint '+path);
  };
  try{
    await window.eval('(async()=>{'+script+'\n})()');const document=window.document;
    assert.equal(document.querySelector('[data-lane="news"] .card h3').textContent,'近期技术消息');assert.equal(document.querySelector('[data-lane="evergreen"] .card h3').textContent,'色彩管理的原理');assert.equal(document.querySelector('#generate').hidden,true);
    const card=document.querySelector('[data-lane="evergreen"] .card');[...card.querySelectorAll('button')].find((button:any)=>button.textContent==='值得推荐').click();
    [...document.querySelectorAll('.instruction-examples button')].find((button:any)=>button.textContent==='多一些原理，少一些工具介绍').click();await new Promise(resolve=>setTimeout(resolve,20));assert.ok(document.querySelector('.feedback-effects').textContent.includes('优先解释原理与推导'));assert.ok(document.querySelector('.feedback-effects').textContent.includes('减少工具介绍与清单'));assert.equal(submitted.length,0);
    document.querySelector('.feedback-detail').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await new Promise(resolve=>setTimeout(resolve,30));assert.equal(submitted.length,1);assert.equal(submitted[0].instruction.scope,'摄影与调色');assert.ok(document.querySelector('#feedback-learning').textContent.includes('优先解释原理'));assert.ok(document.querySelector('#weekly-compare').textContent.includes('至少10条'));assert.ok(document.querySelector('#weekly-breakdown').textContent.includes('真实评价不足'));
    assert.equal(document.querySelector('.feedback-detail'),null);
  }finally{window.close();}
});
