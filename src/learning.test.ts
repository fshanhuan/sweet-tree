import assert from 'node:assert/strict';
import {test} from 'node:test';
import {calibrateInterests,evaluationReport,normalizeAssessment} from './learning.ts';
import type {Preferences,Feedback,History} from './types.ts';
const preferences:Preferences={status:'calibrating',interests:[{topic:'摄影',confidence:'confirmed',related:[]}],exclusions:[],preferredFormats:[],preferredPlatforms:[],qualitySignals:[],examples:{liked:[],disliked:[]}};
const event:Feedback={id:'one',title:'曲线练习',rating:'less',topics:['摄影'],createdAt:'2026-12-03T08:00:00Z'};
test('quality, difficulty, mastery and lack of time cannot silently reject an entire interest',()=>{
  const items=calibrateInterests(preferences,[{...event,reasonCodes:['too_shallow','ad_heavy','mastered']},{...event,id:'two',rating:'skip',reasonCodes:['no_time']}]);
  assert.equal(items[0].strength,4);assert.equal(items[0].desiredDepth,'deeper');assert.equal(items[0].level,'unknown');assert.equal(items[0].masteredItems.length,1);
  assert.equal(calibrateInterests(preferences,[{...event,reasonCodes:['off_topic']}])[0].strength,3.8);
  assert.equal(calibrateInterests({...preferences,interests:[{...preferences.interests[0],level:'advanced',strength:5}]},[])[0].level,'advanced');
});
test('evaluation uses actual assessed axes, latest feedback and a real feedback denominator',()=>{
  const history:History={recommended:['one','two','three'],items:[],recommendationMeta:[]};
  const report=evaluationReport([{...event,assessment:{quality:1}},{...event,rating:'more',assessment:{quality:5}},{...event,id:'two',rating:'skip'}],history,new Date('2026-12-04T00:00:00Z'));
  assert.equal(report.evaluated,2);assert.equal(report.quality.count,1);assert.equal(report.quality.average,5);assert.equal(report.relevance.average,null);assert.equal(report.smallSample,true);assert.equal(report.coverage,.667);
  assert.equal(evaluationReport([],history).quality.average,null);
  assert.throws(()=>normalizeAssessment({quality:6}));assert.throws(()=>normalizeAssessment({quality:'5'}));assert.throws(()=>normalizeAssessment({clickRate:5}));
});
