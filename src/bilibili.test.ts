import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attachBilibiliTranscript, attachBilibiliMetadata, normalizeBilibiliSearch, unwrapBilibiliReply } from './bilibili.ts';
import { hasReadEvidence } from './evidence.ts';
import { chooseReadingQueue } from './reader.ts';
import { READING_LIMIT } from './policy.ts';

const search={results:[{bvid:'BV1h2jVzjEvE',title:'三和弦转位练习',description:'简介不能代替字幕',author:'示例作者',source_url:'https://untrusted.example',view_count:1,duration_seconds:513,published_at:'2026-12-01T00:00:00Z'}]};
const candidate=normalizeBilibiliSearch(search,'和声')[0];
const transcript={bvid:'BV1h2jVzjEvE',data_source:'ai_subtitle',transcript:'这里实际说明根音三音五音在不同声部排列时的听感和练习方法。'.repeat(12)};

test('B站 discovery does not trust supplied source links and accepts low views without reading them as quality',()=>{
  assert.equal(candidate.url,'https://www.bilibili.com/video/BV1h2jVzjEvE');
  assert.equal(candidate.metrics?.views,1);
  assert.equal(candidate.durationSeconds,513);
  assert.equal(hasReadEvidence(candidate),false);
});

test('multi-part courses use total duration unless a specific part was explicitly linked',()=>{
  const data={bvid:'BV1h2jVzjEvE',duration:7200,pages:[{page:1,duration:1200},{page:2,duration:6000}]};
  assert.equal(attachBilibiliMetadata(candidate,data).durationSeconds,7200);
  const selected=attachBilibiliMetadata({...candidate,url:candidate.url+'?p=1'},data);
  assert.equal(selected.durationSeconds,1200);
  assert.equal(selected.durationScope,'part');
  assert.throws(()=>attachBilibiliMetadata(candidate,{...data,bvid:'BV1Eb411u7Fw'}));
  assert.throws(()=>attachBilibiliMetadata(candidate,{bvid:data.bvid}));
});
test('only matching complete actual subtitles can pass; descriptions, truncation and other BVIDs fail',()=>{
  const read=attachBilibiliTranscript(candidate,transcript);
  assert.equal(hasReadEvidence(read),true);
  assert.ok(read.review?.limits.some(text=>text.includes('自动识别')));
  assert.throws(()=>attachBilibiliTranscript(candidate,{...transcript,data_source:'description'}));
  assert.throws(()=>attachBilibiliTranscript(candidate,{...transcript,truncated:true}));
  assert.throws(()=>attachBilibiliTranscript(candidate,{...transcript,bvid:'BV1Eb411u7Fw'}));
});
test('connector errors stay errors and cannot silently downgrade to descriptions',()=>{
  assert.throws(()=>unwrapBilibiliReply({isError:true,structuredContent:{error:true,code:'SUBTITLE_UNAVAILABLE'}}),/完整字幕/);
  assert.deepEqual(unwrapBilibiliReply({content:[{type:'text',text:'{"configured":false}'}]}),{configured:false});
});
test('the reading queue reserves opportunities for B站 without displacing the whole article pool',()=>{
  const videos=Array.from({length:12},(_,i)=>({...candidate,id:'video'+i}));
  const articles=Array.from({length:50},(_,i)=>({...candidate,id:'article'+i,url:'https://example.com/'+i,platform:undefined,source:'source'+i}));
  const queue=chooseReadingQueue([...articles,...videos],['和声']);
  assert.equal(queue.length,READING_LIMIT);
  assert.ok(queue.slice(0,8).every(item=>item.source==='B站'));
  assert.ok(queue.some(item=>item.source!=='B站'));
});
