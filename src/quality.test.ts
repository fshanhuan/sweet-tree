import assert from 'node:assert/strict';
import {test} from 'node:test';
import {commercialSignals,validateQuality} from './quality.ts';
import {validateSelection} from './selection.ts';
import {contentHash} from './reader.ts';
import {evidencePassages} from './text-evidence.ts';
import type {Candidate} from './types.ts';
const text='实验使用相同光源和曝光，对比两条曲线的高光保留程度，并记录阴影噪声。'.repeat(8);
const candidate:Candidate={id:'one',title:'曲线对照实验',url:'https://example.com/one',source:'test',topics:['摄影'],description:'',publishedAt:null,language:'zh-CN',actualContent:{text,kind:'article',coverage:'full_text',fetchedAt:'2026-12-04',sha256:contentHash(text),url:'https://example.com/one'}};
const review={specificity:4,evidence:4,originality:3,commercial:'none',reason:'包含同条件对照与具体操作步骤，可以迁移到自己的调色练习。',support:[text.slice(0,35)]};
const proposal={id:'one',kind:'main',path:'core',fit:5,quality:5,summary:'对比高光保留程度。',why:'摄影的实际操作方法。',readHash:contentHash(text),supportRefs:[0],qualityReview:review,contentLevel:'intermediate'};
test('strict quality review rejects unsupported, vague or marketing-dominated assessments',()=>{
  assert.ok(validateQuality(review,candidate));assert.equal(validateQuality({...review,commercial:'dominant'},candidate),undefined);assert.equal(validateQuality({...review,specificity:2},candidate),undefined);assert.equal(validateQuality({...review,support:['完全没有出现在正文中的宣传说法']},candidate),undefined);
  assert.equal(validateSelection({items:[proposal]},[candidate],new Set(),true,true).items.length,1);
  assert.equal(validateSelection({items:[{...proposal,qualityReview:undefined}]},[candidate],new Set(),true,true).items.length,0);
  assert.equal(validateSelection({items:[{...proposal,contentLevel:'expert'}]},[candidate],new Set(),true,true).items.length,0);
});
test('promotion detection does not treat a brand name or a short image caption as proof of an advertisement',()=>{
  const promo={...candidate,actualContent:{...candidate.actualContent!,text:'限时抢购！加微信。私信领取。课程优惠。购买链接。'}};
  assert.equal(commercialSignals(promo).dominant,true);assert.equal(commercialSignals({...promo,actualContent:{...promo.actualContent,kind:'image_text'}}).dominant,false);assert.equal(commercialSignals({...candidate,title:'索尼相机曲线测试'}).dominant,false);
});
test('reference passages are copied from the actual source and cannot accept an out-of-range reference',()=>{
  const result=validateSelection({items:[proposal]},[candidate],new Set(),true,true);assert.equal(result.items[0].support![0],evidencePassages(text)[0].slice(0,100));
  assert.equal(validateSelection({items:[{...proposal,supportRefs:[999]}]},[candidate],new Set(),true,true).items.length,0);
  const invalid={...proposal,branchProposal:{topic:'后期叙事',parent:'摄影',connection:'将影调选择联系到画面叙事与情绪表达。',support:'一段捏造的正文不应成为新兴趣的依据'}};
  assert.equal(validateSelection({items:[invalid]},[candidate],new Set(['摄影']),true,true).items[0].branchProposal,undefined);
});
