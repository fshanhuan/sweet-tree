import assert from 'node:assert/strict';
import {test} from 'node:test';
import {splitReadingBatches,mergeSelections,sectionStats} from './batches.ts';
import type {Candidate} from './types.ts';
const make=(id:string):Candidate=>({id,title:id,url:'https://example.com/'+id,source:'source'+id,publishedAt:null,description:'',language:'zh-CN',topics:[],actualContent:{text:'原文正文'.repeat(14000),kind:'article',sha256:'test',coverage:'full_text',fetchedAt:'',url:'https://example.com/'+id}});
test('batching preserves all original text including candidates after the former 300k cap',()=>{
  const items=Array.from({length:12},(_,i)=>make(String(i)));const groups=splitReadingBatches(items);
  assert.equal(groups.flat().length,12);assert.deepEqual(groups.flat(),items);
  assert.ok(groups.every(group=>group.length===1));
});
test('section targets show real shortfalls rather than replacing missing XHS with articles',()=>{
  const candidates=Array.from({length:10},(_,i)=>make(String(i)));
  const outcome={items:candidates.map(item=>({id:item.id,summary:'导读',why:'价值',quality:4,fit:4,kind:'extra' as const,path:'core' as const})),proposedCount:10,rejectedCount:0};
  const merged=mergeSelections([outcome],candidates);assert.equal(merged.length,6);
  const stats=sectionStats(merged,[{name:'小红书',status:'failed',count:0,error:'等待扫码'}]);
  assert.equal(stats.find(item=>item.key==='xiaohongshu')?.shortfall,5);
  assert.equal(stats.find(item=>item.key==='xiaohongshu')?.reason,'等待扫码');
});
