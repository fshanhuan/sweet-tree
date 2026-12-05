import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildDiscoveryPlan} from './discovery.ts';
import type {Preferences} from './types.ts';
const preferences:Preferences={status:'calibrating',interests:[{topic:'摄影与调色',confidence:'confirmed',related:['色彩科学']},{topic:'音乐',confidence:'confirmed',related:[]}],exclusions:[],preferredFormats:[],preferredPlatforms:[],qualitySignals:[],examples:{liked:[],disliked:[]}};
test('search plan rotates across roots and adjacent branches without changing explicit interests',()=>{
  const before=structuredClone(preferences);
  const a=buildDiscoveryPlan(preferences,[],new Date('2026-12-03T00:00:00Z'));
  const b=buildDiscoveryPlan(preferences,[],new Date('2026-12-04T00:00:00Z'));
  assert.ok(a.some(task=>task.root==='音乐'));assert.ok(a.some(task=>task.root==='摄影与调色'));
  assert.ok(a.some(task=>task.lane==='adjacent'));assert.notDeepEqual(a,b);assert.deepEqual(preferences,before);
});
test('ambiguous branches keep their photography or music context in platform searches',()=>{
  const p=structuredClone(preferences);
  p.interests[0].related=['视觉表达'];p.interests[1].related=['作品分析'];
  const queries=Array.from({length:8},(_,i)=>buildDiscoveryPlan(p,[],new Date(`2026-12-${String(i+1).padStart(2,'0')}T00:00:00Z`))).flat().map(task=>task.query);
  assert.ok(queries.includes('摄影 视觉表达'));assert.ok(queries.includes('音乐 作品分析'));
  assert.ok(!queries.includes('视觉表达'));assert.ok(!queries.includes('作品分析'));
});
