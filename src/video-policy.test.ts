import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isWeekday, videoExclusion, orderRecommendations, durationLabel } from './video-policy.ts';
import { normalizeBilibiliSearch, attachBilibiliTranscript } from './bilibili.ts';
import { validateSelection } from './selection.ts';

const video=normalizeBilibiliSearch({results:[{bvid:'BV1h2jVzjEvE',title:'教程',duration_seconds:3600}]},'和声')[0];
const weekday=new Date('2026-12-03T12:00:00Z'),weekend=new Date('2026-12-05T12:00:00Z');
test('weekday limit uses Shanghai calendar, includes exactly 60 minutes, and rejects unknown duration',()=>{
  assert.equal(isWeekday(new Date('2026-12-04T15:59:59Z')),true);
  assert.equal(isWeekday(new Date('2026-12-04T16:00:00Z')),false);
  assert.equal(videoExclusion(video,weekday),undefined);
  assert.ok(videoExclusion({...video,durationSeconds:3601},weekday));
  assert.ok(videoExclusion({...video,durationSeconds:undefined},weekday));
  assert.equal(videoExclusion({...video,durationSeconds:7200},weekend),undefined);
});
test('B站 section sorts numerically by duration and keeps article order',()=>{
  const article={...video,url:'https://example.com/a',platform:undefined,source:'文章'};
  const items=[{...video,id:'long',durationSeconds:3600},article,{...video,id:'short',durationSeconds:59},{...article,id:'second'}];
  assert.deepEqual(orderRecommendations(items).map(item=>item.id),[article.id,'second','short','long']);
  assert.equal(durationLabel(59),'0:59');assert.equal(durationLabel(3600),'1:00:00');
});
test('final selection cannot bypass weekday length limit even with valid read evidence',()=>{
  const read=attachBilibiliTranscript(video,{bvid:'BV1h2jVzjEvE',data_source:'subtitle',transcript:'这是实际的和弦编排教学内容，介绍根音三音五音在声部中的连接方法。'.repeat(12)});
  const proposal={id:read.id,summary:'导读',why:'和声学习',kind:'extra',path:'core',fit:4,quality:4,readHash:read.actualContent!.sha256,support:[read.actualContent!.text.slice(0,25)]};
  if(isWeekday()) {
    assert.equal(validateSelection({items:[proposal]},[read],new Set()).items.length,1);
    assert.equal(validateSelection({items:[proposal]},[{...read,durationSeconds:3601}],new Set()).items.length,0);
  }
});
