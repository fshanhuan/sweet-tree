import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractArticle, chooseReadingQueue, contentLanguage,decodeDocument } from './reader.ts';
import { parseAggregation } from './sources.ts';
import type { Candidate } from './types.ts';

test('article extraction reads substantive body and excludes navigation; short/login pages fail',()=>{
  const body = '本文演示如何通过高光曲线保护明亮区域，同时使用色轮调整中间调。'.repeat(15);
  const result = extractArticle(`<html><body><nav>导航登录收藏</nav><article><h1>调色方法</h1><p>${body}</p></article></body></html>`,'https://example.com');
  assert.ok(result.includes(body));
  assert.ok(!result.includes('导航登录收藏'));
  assert.throws(()=>extractArticle('<p>请登录后查看内容</p>','https://example.com'));
});
test('a short embedded-video introduction cannot count as reading the actual video',()=>{
  const body='Watch the instructor explore overlapping rhythms and automation in the accompanying video. '.repeat(4);
  const page=(text:string)=>`<html><body><article><h1>Sequencer tutorial</h1><p>${text}</p><div data-src="https://www.youtube.com/embed/example"></div></article></body></html>`;
  assert.throws(()=>extractArticle(page(body),'https://example.com/video'),/视频入口/);
  assert.ok(extractArticle(page(body.repeat(4)),'https://example.com/article').length>=800);
  assert.ok(extractArticle(`<article><p>${body}</p></article>`,'https://example.com/news').includes(body.trim()));
});

test('Chinese GBK articles use their declared encoding rather than entering the model as garbled UTF-8',()=>{
  const bytes=Uint8Array.from([0xb2,0xe2,0xca,0xd4]);assert.equal(decodeDocument(bytes,'text/html; charset=gb2312'),'测试');
  const html=Buffer.concat([Buffer.from('<meta charset="gbk">'),bytes]);assert.equal(decodeDocument(html),'<meta charset="gbk">测试');
});

test('original content language is independent of a Chinese title or import default',()=>{
  assert.equal(contentLanguage('The arrangement of the notes within a chord is called its voicing. '.repeat(5)),'en');
  assert.equal(contentLanguage('本文介绍如何通过调整和弦音的排列改变音乐的听感。'.repeat(5)),'zh-CN');
});

test('aggregators supply discovery links, never actual reading evidence',()=>{
  const items = parseAggregation(JSON.stringify({status:'cache',items:[{title:'调色教程',url:'https://example.com/a'},{title:'bad',url:'javascript:alert(1)'}]}),{name:'聚合',url:'https://example.com/api',language:'zh-CN',topics:['摄影']});
  assert.equal(items.length,1);
  assert.equal(items[0].actualContent,undefined);
  assert.throws(()=>parseAggregation('{"status":"error","items":[]}',{name:'x',url:'https://example.com',language:'zh',topics:[]}));
});

test('reading retrieval gives low popularity equal access and limits source monopolies',()=>{
  const make=(id:string,likes:number):Candidate=>({id,title:'摄影调色方法',url:'https://example.com/'+id,source:'x',publishedAt:null,description:'',language:'zh-CN',topics:[],metrics:{likes,observedAt:'2026-12-03'}});
  const items = [make('gem',1),...Array.from({length:12},(_,i)=>make(String(i),1_000_000))];
  const queue=chooseReadingQueue(items,['摄影']);
  assert.equal(queue[0].id,'gem');
  assert.equal(queue.length,7);
});

test('recent niche channels reserve reading opportunities even among many popular core results',()=>{
  const items:Candidate[]=Array.from({length:18},(_,index)=>({id:String(index),title:'摄影调色教程',url:'https://www.xiaohongshu.com/explore/'+index,platform:'xiaohongshu',source:'小红书',description:'',language:'zh-CN',publishedAt:null,topics:['摄影'],discovery:{root:'摄影',branch:'调色',query:'调色',lane:index<16?'core':'gem'},metrics:{likes:index<16?100000:1,observedAt:'2026-12-04'}}));
  const selected=chooseReadingQueue(items,['摄影']);assert.ok(selected.slice(0,12).some(item=>item.id==='16'));assert.ok(selected.slice(0,12).some(item=>item.id==='17'));assert.ok(selected.length<=60);
});
