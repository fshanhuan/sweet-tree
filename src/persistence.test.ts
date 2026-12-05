import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,mkdir} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {readJson,writeJson} from './store.ts';
test('concurrent progress updates remain valid JSON and preserve submission order',async()=>{
  const base=resolve('.runtime/test-fixtures');await mkdir(base,{recursive:true});const root=await mkdtemp(base+'/progress-');
  try{await Promise.all(Array.from({length:40},(_,index)=>writeJson(root+'/progress.json',{completed:index,payload:'正文'.repeat(200)})));assert.equal((await readJson<{completed:number}>(root+'/progress.json')).completed,39);}
  finally{assert.ok(resolve(root).startsWith(base+sep));await rm(root,{recursive:true,force:true});}
});
