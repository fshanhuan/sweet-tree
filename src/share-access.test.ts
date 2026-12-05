import assert from 'node:assert/strict';
import {test} from 'node:test';
import {newShareConfig,validateShareConfig,validAccessKey,createShareSession,validShareSession,shareHostAllowed,shareOriginAllowed,shareState} from './share-access.ts';
test('sharing requires the exact key and a signed unexpired cookie; rotating the secret revokes sessions',()=>{
  const config=newShareConfig(),now=Date.now();assert.equal(validAccessKey(config.accessKey,config),true);assert.equal(validAccessKey(config.accessKey+'x',config),false);assert.equal(validAccessKey(undefined,config),false);
  const value=createShareSession(config,now),cookie='__Host-zhijian-session='+value;assert.equal(validShareSession(cookie,config,now),true);assert.equal(validShareSession(cookie,{...config,enabled:false},now),false);assert.equal(validShareSession(cookie,newShareConfig(),now),false);assert.equal(validShareSession(cookie,config,now+31*86400_000),false);assert.equal(validShareSession(cookie+'; '+cookie,config,now),false);assert.equal(validShareSession(cookie.slice(0,-1)+'!',config,now),false);assert.equal(validShareSession(undefined,config,now),false);
});
test('sharing validates exact HTTPS hosts and origins instead of trusting forwarded headers or suffix matches',()=>{
  const config={...newShareConfig(),origins:['https://reading.example.com']};assert.equal(validateShareConfig(config),config);assert.throws(()=>validateShareConfig({...config,origins:['http://reading.example.com']}));assert.throws(()=>validateShareConfig({...config,origins:['https://user:pass@reading.example.com']}));assert.throws(()=>validateShareConfig({...config,origins:['https://reading.example.com/path']}));
  assert.equal(shareHostAllowed('reading.example.com',config,4784),true);assert.equal(shareHostAllowed('reading.example.com.attacker.test',config,4784),false);assert.equal(shareHostAllowed('127.0.0.1:4784',config,4784),true);assert.equal(shareOriginAllowed('https://reading.example.com',config,4784),true);assert.equal(shareOriginAllowed('https://attacker.test',config,4784),false);assert.equal(shareOriginAllowed(undefined,config,4784),false);
});
test('mobile state omits favorites, login flow and source files while preserving recommendations and feedback',()=>{
  const input={digest:{items:[{id:'a',title:'A',actualContent:{text:'body',sha256:'source-hash',kind:'article',coverage:'full_text'},imageAssets:[{path:'private'}],creatorId:'creator'}]},feedback:[{id:'a',rating:'more'}],library:{items:[{title:'favorite'}]},manual:[{}],xhsLogin:{secret:'private'},bilibiliLogin:{secret:'private'},loginWindowOpen:true};
  const output=shareState(input);assert.equal(output.remote,true);assert.equal(output.digest.items[0].title,'A');assert.equal(output.digest.items[0].actualContent.text,undefined);assert.equal(output.digest.items[0].imageAssets,undefined);assert.deepEqual(output.feedback,input.feedback);assert.deepEqual(output.library.items,[]);assert.equal(output.xhsLogin.secret,undefined);assert.equal(input.digest.items[0].actualContent.text,'body');
  assert.equal(output.digest.items[0].actualContent.sha256,'source-hash');assert.equal(output.digest.items[0].actualContent.coverage,'full_text');
});
