import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {writeJson,readJson} from './store.ts';
import {recordBranchHypotheses,decideBranch} from './branches.ts';
import {contentHash} from './reader.ts';
import type {Preferences,RecommendedItem} from './types.ts';
test('new branches require actual source evidence and stay hypotheses until explicitly accepted',async()=>{
  const root=await mkdtemp(join(tmpdir(),'curator-branch-'));const preferences:Preferences={status:'calibrating',interests:[{topic:'摄影',confidence:'confirmed',related:[]}],exclusions:[],preferredFormats:[],preferredPlatforms:[],qualitySignals:[],examples:{liked:[],disliked:[]}};
  const text='通过连续镜头的明暗对比，在相同场景内建立视觉叙事的节奏。'.repeat(10);
  const item:RecommendedItem={id:'one',title:'镜头练习',url:'https://example.com/article',source:'测试',publishedAt:null,description:'',topics:['摄影'],language:'zh-CN',summary:'导读',why:'价值',kind:'extra',actualContent:{text,kind:'article',coverage:'full_text',fetchedAt:'',sha256:contentHash(text),url:'https://example.com/article'},readHash:contentHash(text),branchProposal:{topic:'视觉叙事节奏',parent:'摄影',connection:'由影调对比延伸到连续镜头的情绪与叙事节奏。',support:text.slice(0,28)}};
  try{await writeJson(`${root}/data/preferences.json`,preferences);await writeJson(`${root}/data/feedback.json`,[]);
    assert.equal((await recordBranchHypotheses(root,[{...item,branchProposal:{...item.branchProposal!,support:'完全虚构的引文不应当产生兴趣新分支'}}])).length,0);
    const entries=await recordBranchHypotheses(root,[item,item]);assert.equal(entries.length,1);assert.equal(entries[0].evidence.length,1);assert.equal(entries[0].status,'testing');assert.deepEqual((await readJson<Preferences>(`${root}/data/preferences.json`)).interests,preferences.interests);
    await decideBranch(root,entries[0].id,'accept');assert.ok((await readJson<Preferences>(`${root}/data/preferences.json`)).interests.some(interest=>interest.topic==='视觉叙事节奏'));
  }finally{assert.ok(root.startsWith(join(tmpdir(),'curator-branch-')));await rm(root,{recursive:true,force:true});}
});
