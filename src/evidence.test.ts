import assert from "node:assert/strict";
import { test } from "node:test";
import { hasReadEvidence, platformOf } from "./evidence.ts";
import { validateSelection } from "./selection.ts";
import { canonicalUrl } from "./sources.ts";
import type { Candidate, ContentReview } from "./types.ts";
import { contentHash } from "./reader.ts";

const base: Candidate = {id:'x',title:'低热度调色教学',url:'https://www.xiaohongshu.com/explore/example',source:'伪装为RSS也不能绕过',publishedAt:null,description:'详细简介不是正文阅读证据',language:'zh-CN',topics:['摄影'],metrics:{observedAt:'2026-12-03',likes:1}};
const review: ContentReview = {observedAt:'2026-12-03',method:'browser',kind:'image_note',bodyRead:true,visuals:{reviewed:4,total:4},findings:['已核对图中的深度图与虚化结果。'],limits:['未实测软件。']};
const text = '原文中的操作步骤展示了如何用深度图控制不同位置的虚化程度。'.repeat(12);
const actualContent = {text,kind:'image_text' as const,fetchedAt:'2026-12-03',sha256:contentHash(text),url:base.url,coverage:'full_text' as const};
const imageAssets=Array.from({length:4},(_,index)=>({path:'image'+index,sha256:contentHash('image'+index),mimeType:'image/jpeg'}));
const visualEvidence=imageAssets.map((asset,index)=>({index:index+1,sha256:asset.sha256,observation:'图中展示深度图控制不同位置的背景虚化'}));
const proposal = {items:[{id:'x',summary:'简介',why:'摄影到景深',fit:4,quality:4,kind:'main',path:'core',readHash:actualContent.sha256,support:[text.slice(0,25)],visualEvidence}]};

test('social content cannot pass on descriptions or incomplete image review; low popularity is allowed',()=>{
  assert.equal(platformOf(base),'xiaohongshu');
  assert.equal(hasReadEvidence(base),false);
  assert.equal(validateSelection(proposal,[base],new Set()).items.length,0);
  assert.equal(hasReadEvidence({...base,review:{...review,visuals:{reviewed:1,total:9}}}),false);
  assert.equal(hasReadEvidence({...base,review}),false);
  assert.equal(hasReadEvidence({...base,actualContent,review:{...review,visuals:{reviewed:1,total:9}}}),false);
  assert.equal(validateSelection(proposal,[{...base,review,actualContent,imageAssets}],new Set()).items.length,1);
  assert.equal(validateSelection(proposal,[{...base,review,actualContent,imageAssets,savedByUser:true}],new Set()).items.length,0);
  assert.equal(validateSelection({items:[{...proposal.items[0],visualEvidence:visualEvidence.slice(1)}]},[{...base,review,actualContent,imageAssets}],new Set()).items.length,0);
});

test('video screenshots and review notes cannot replace the actual complete transcript',()=>{
  const video = {...base,url:'https://www.bilibili.com/video/BVexample'};
  const videoReview: ContentReview = {...review,kind:'video',bodyRead:false,visuals:undefined,videoSamples:[{atSeconds:10,finding:'起始示范'},{atSeconds:70,finding:'中段示范'}]};
  assert.equal(hasReadEvidence({...video,review:videoReview}),false);
  assert.equal(hasReadEvidence({...video,review:{...videoReview,videoSamples:[...videoReview.videoSamples!,{atSeconds:150,finding:'后段示范'}]}}),false);
  assert.equal(hasReadEvidence({...video,review:{...videoReview,transcript:{characters:1000,coverage:'partial'}}}),false);
  assert.equal(hasReadEvidence({...video,review:{...videoReview,transcript:{characters:1000,coverage:'full'}}}),false);
  assert.equal(hasReadEvidence({...video,actualContent:{...actualContent,kind:'transcript'},review:{...videoReview,transcript:{characters:text.length,coverage:'full'}}}),true);
});

test('platform access tokens and tracking identifiers do not enter persistent candidate URLs',()=>{
  assert.equal(canonicalUrl('https://www.xiaohongshu.com/explore/a?xsec_token=not-a-real-secret&xsec_source=pc_user'),'https://www.xiaohongshu.com/explore/a');
  assert.equal(canonicalUrl('https://www.bilibili.com/video/BVexample?spm_id_from=x&t=42'),'https://www.bilibili.com/video/BVexample?t=42');
});

test('verbatim subtitle quotes can cross timestamp markers without changing the words',()=>{
  const subtitle='[00:00:01 --> 00:00:04] 这是一段实际的和声教学内容 [00:00:04 --> 00:00:06] 介绍三音与五音的声部连接。'.repeat(8);
  const actual={...actualContent,text:subtitle,kind:'transcript' as const,sha256:contentHash(subtitle)};
  const video={...base,url:'https://www.bilibili.com/video/BV1h2jVzjEvE',actualContent:actual,durationSeconds:60,review:{...review,kind:'video' as const,transcript:{characters:subtitle.length,coverage:'full' as const}}};
  const item={...proposal.items[0],readHash:actual.sha256,support:['这是一段实际的和声教学内容 介绍三音与五音的声部连接。']};
  assert.equal(validateSelection({items:[item]},[video],new Set()).items.length,1);
  assert.equal(validateSelection({items:[{...item,support:['这是一段模型自己补充的关于七和弦的虚构内容']}]},[video],new Set()).items.length,0);
});
