import assert from 'node:assert/strict';
import {test} from 'node:test';
import {parseModelJson} from './model-json.ts';
test('model formatting wrappers can be removed without rewriting quotes or accepting incomplete JSON',()=>{
  const source={items:[{support:['“这是原文”，保留标点。']}]};const json=JSON.stringify(source);
  assert.deepEqual(parseModelJson('```json\n'+json+'\n```'),source);
  assert.deepEqual(parseModelJson('筛选结果如下：\n'+json),source);
  assert.throws(()=>parseModelJson('{"items":[{"id":"one"}'));
  assert.throws(()=>parseModelJson('{"items":[]} {"items":[]}'));
});
