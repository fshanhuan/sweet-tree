import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,mkdir,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import worker,{ReadingStore} from '../cloud/worker.ts';
import {newShareConfig,createShareSession} from './share-access.ts';
import {applyRemoteEvent,newCloudConfig,pullCloudEvents,publishCloudLatest,buildCloudSnapshot} from './cloud-sync.ts';
import {writeJson,readJson} from './store.ts';
import type {CloudSnapshot,CloudEvent} from './cloud-protocol.ts';
const id='0123456789abcdef';
function fixture():CloudSnapshot{return {version:1,publishedAt:new Date().toISOString(),cursor:0,state:{digest:{date:'2026-12-04',generatedAt:'2026-12-04T01:00:00Z',items:[{id,title:'A',source:'test',topics:['技术']}]},preferences:{interests:[{topic:'技术',related:[],confidence:'confirmed'}]},feedback:[],hypotheses:[],schedule:{enabled:true}},catalog:[{id,title:'A',source:'test',topics:['技术']}],translations:{}};}
function sqliteStore(){const db=new DatabaseSync(':memory:');const sql={exec(query:string,...values:any[]){const statement=db.prepare(query);const rows=statement.columns().length?statement.all(...values):(statement.run(...values),[]);return {toArray:()=>rows};}};return {store:new ReadingStore({storage:{sql,transactionSync(callback:()=>void){db.exec('BEGIN');try{callback();db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}}}}),close:()=>db.close()};}
test('hosted reading persists a complete publication, retains feedback across uploads, and deduplicates retries',async()=>{
  const {store,close}=sqliteStore();try{
    const upload=(value:any)=>store.fetch(new Request('https://internal/snapshot',{method:'PUT',body:JSON.stringify(value)}));assert.equal((await upload(fixture())).status,200);
    const mutation=()=>store.fetch(new Request('https://internal/mutation/feedback',{method:'POST',headers:{'X-Request-Id':'12345678-1234-1234-1234-123456789abc'},body:JSON.stringify({id,rating:'more',assessment:{quality:5}})}));assert.equal((await mutation()).status,200);assert.equal((await mutation()).status,200);
    const events=await (await store.fetch(new Request('https://internal/events?after=0'))).json();assert.equal(events.events.length,1);
    assert.equal((await upload(fixture())).status,200);let state=await (await store.fetch(new Request('https://internal/state'))).json();assert.equal(state.feedback.length,1);assert.equal(state.evaluation.quality.average,5);assert.equal(state.cloud.pendingFeedback,1);
    const incomplete=fixture();(incomplete.state.digest.items[0] as any).translation={sourceHash:'missing'};assert.equal((await upload(incomplete)).status,400);state=await (await store.fetch(new Request('https://internal/state'))).json();assert.equal(state.feedback.length,1);
    const acknowledged=fixture();acknowledged.cursor=1;acknowledged.state.feedback=state.feedback;assert.equal((await upload(acknowledged)).status,200);state=await (await store.fetch(new Request('https://internal/state'))).json();assert.equal(state.feedback.length,1);assert.equal(state.cloud.pendingFeedback,0);
    assert.equal((await upload(fixture())).status,409);
  }finally{close();}
});
test('hosted authentication separates upload authority from reader cookies and rejects cross-origin changes',async()=>{
  const {store,close}=sqliteStore();const config=newShareConfig(),upload=newShareConfig().accessKey;const env:any={UPLOAD_KEY:upload,READER_KEY:config.accessKey,SESSION_SECRET:config.sessionSecret,READING:{idFromName:()=>0,get:()=>store},ASSETS:{fetch:async()=>new Response('login or asset')}};
  const request=(path:string,init:RequestInit={})=>worker.fetch(new Request('https://reading.example'+path,init),env);
  try{
    assert.equal((await request('/api/state')).status,401);assert.equal((await request('/sync/snapshot',{method:'PUT',headers:{Authorization:'Bearer '+config.accessKey},body:JSON.stringify(fixture())})).status,401);
    assert.equal((await request('/sync/snapshot',{method:'PUT',headers:{Authorization:'Bearer '+upload},body:JSON.stringify(fixture())})).status,200);
    const cookie='__Host-zhijian-session='+createShareSession(config);assert.equal((await request('/api/state',{headers:{Cookie:cookie}})).status,200);
    assert.equal((await request('/api/share/session',{method:'POST',headers:{Origin:'https://attacker.example','Content-Type':'application/json'},body:JSON.stringify({key:config.accessKey})})).status,403);
    assert.equal((await request('/api/generate',{method:'POST',headers:{Cookie:cookie}})).status,403);
    assert.equal((await request('/api/feedback',{method:'POST',headers:{Cookie:cookie,Origin:'https://attacker.example','Content-Type':'application/json','X-Request-Id':'12345678-1234-1234-1234-123456789abc'},body:JSON.stringify({id,rating:'more'})})).status,403);
  }finally{close();}
});
test('cloud feedback replay is idempotent and advances the cursor only after saving it locally',async()=>{
  const root=await mkdtemp(join(tmpdir(),'daily-cloud-'));try{
    await mkdir(join(root,'data'));await mkdir(join(root,'.runtime'));await writeJson(`${root}/data/history.json`,{recommended:[id],items:[{id,title:'A',url:'https://example.com',source:'test',topics:['技术']}],recommendationMeta:[{id}]});await writeJson(`${root}/data/manual-candidates.json`,[]);await writeJson(`${root}/data/feedback.json`,[]);await writeJson(`${root}/data/preferences.json`,{interests:[{topic:'技术',related:[],confidence:'confirmed'}]});
    const event:CloudEvent={seq:1,eventId:'12345678-1234-1234-1234-123456789abc',kind:'feedback',payload:{id,rating:'more',reason:'实操有用',reasonCodes:['practical'],assessment:{quality:5}},createdAt:'2026-12-04T02:00:00Z'};
    await applyRemoteEvent(root,event);await applyRemoteEvent(root,event);assert.equal((await readJson<any[]>(`${root}/data/feedback.json`)).length,1);
    await writeJson(`${root}/.runtime/cloud-config.json`,{...newCloudConfig(),enabled:true,origin:'https://reading.example'});
    await assert.rejects(pullCloudEvents(root,async()=>Response.json({events:[{...event,eventId:'87654321-1234-1234-1234-123456789abc',payload:{id:'bad',rating:'more'}}],hasMore:false})),/未找到/);await assert.rejects(readFile(`${root}/.runtime/cloud-cursor.json`));
    assert.equal(await pullCloudEvents(root,async()=>Response.json({events:[event],hasMore:false})),1);assert.equal((await readJson<any>(`${root}/.runtime/cloud-cursor.json`)).seq,1);assert.equal((await readJson<any[]>(`${root}/data/feedback.json`)).length,1);
  }finally{await rm(root,{recursive:true,force:true});}
});

test('cloud preview never writes an event, and saved scoped instructions survive synchronization to the PC',async()=>{
  const {store,close}=sqliteStore();try{
    const snapshot=fixture();snapshot.state.preferences.interests=[{topic:'摄影',related:[],confidence:'confirmed'}];snapshot.catalog[0].topics=['摄影'];await store.fetch(new Request('https://internal/snapshot',{method:'PUT',body:JSON.stringify(snapshot)}));
    const instruction={text:'多一些原理，少一些工具介绍',scope:'摄影'};
    const preview=await (await store.fetch(new Request('https://internal/mutation/feedback-preview',{method:'POST',body:JSON.stringify({instruction,reasonCodes:['no_time']})}))).json();assert.equal(preview.instruction.rules.length,2);assert.equal(store.events(0).length,0);
    const saved=await store.fetch(new Request('https://internal/mutation/feedback',{method:'POST',headers:{'X-Request-Id':'12345678-1234-1234-1234-123456789abd'},body:JSON.stringify({id,rating:'skip',instruction})}));assert.equal(saved.status,200);const event=store.events(0)[0];assert.equal(event.payload.instruction.scope,'摄影');const state=await (await store.fetch(new Request('https://internal/state'))).json();assert.equal(state.preferenceRules.length,2);assert.equal(state.feedbackEffects.length,1);assert.equal(state.evaluation.evaluated,1);
  }finally{close();}
});

test('an old desktop process cannot acknowledge new instructions or overwrite the new evaluation history',async()=>{
  const {store,close}=sqliteStore();try{const modern=fixture();modern.state.editorialVersion=8;modern.state.deliveries=[{date:'2026-12-04',generatedAt:modern.publishedAt,items:[]}];assert.equal((await store.fetch(new Request('https://internal/snapshot',{method:'PUT',body:JSON.stringify(modern)}))).status,200);
    assert.equal((await store.fetch(new Request('https://internal/events?after=0'))).status,426);assert.equal((await store.fetch(new Request('https://internal/events?after=0&protocol=8'))).status,200);assert.equal((await store.fetch(new Request('https://internal/snapshot',{method:'PUT',body:JSON.stringify(fixture())}))).status,426);const state=await (await store.fetch(new Request('https://internal/state'))).json();assert.equal(state.editorialVersion,8);assert.equal(state.deliveries.length,1);
  }finally{close();}
});
