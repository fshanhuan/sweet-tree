import assert from 'node:assert/strict';
import {test} from 'node:test';
import {contentHash,extractArticleDocument} from './reader.ts';
import {translationSegments,validateTranslationBatch,verifyTranslation} from './translation.ts';
import type {ArticleTranslation,Candidate} from './types.ts';
test('technical extraction and segmentation preserve every character and literal code indentation',()=>{
  const code='def sample(x):\n    return x * 48000\n';
  const document=extractArticleDocument('<article><h1>Sampling</h1><p>'+('The input is measured in samples. '.repeat(20))+'</p><pre><code>'+code+'</code></pre><p>Call <code>sample(x)</code> with the input.</p></article>','https://example.com/article');
  assert.deepEqual(document.codeRanges?.map(range=>document.text.slice(range.start,range.end)),[code,'sample(x)']);
  const content={...document,kind:'article' as const,coverage:'full_text' as const,sha256:contentHash(document.text),url:'https://example.com/article',fetchedAt:''};
  const segments=translationSegments(content);assert.equal(segments.map(segment=>content.text.slice(segment.start,segment.end)).join(''),content.text);assert.equal(segments.filter(segment=>segment.kind==='code')[0].text,code);
  assert.ok(segments.some(segment=>segment.literals?.includes('sample(x)')));
  const table=extractArticleDocument('<article><p>'+('The sampling comparison is described in this document. '.repeat(8))+'</p><table><tr><td>48000</td><td>128</td></tr></table></article>','https://example.com/table');assert.ok(table.text.includes('48000\t128\t'));
});
test('complete translation validation rejects missing paragraphs, English copies, summaries and lost numbers',()=>{
  const source='A device samples at 48000 Hz and processes 128 values in each batch. '.repeat(8);
  const content={text:source,kind:'article' as const,coverage:'full_text' as const,sha256:contentHash(source),url:'https://example.com/article',fetchedAt:''};const segments=translationSegments(content);
  const value={titleZh:'设备采样与批处理',items:segments.map(segment=>({id:segment.id,text:'设备以48000 Hz采样，每个批次处理128个值，并保持输入顺序。'.repeat(8)}))};
  assert.equal(validateTranslationBatch(value,segments,source).items.length,segments.length);
  assert.throws(()=>validateTranslationBatch({...value,items:[]},segments,source));
  assert.throws(()=>validateTranslationBatch({...value,items:[{id:segments[0].id,text:source}]},segments,source));
  assert.throws(()=>validateTranslationBatch({...value,items:[{id:segments[0].id,text:'设备采样。'}]},segments,source));
  assert.throws(()=>validateTranslationBatch({...value,items:[{id:segments[0].id,text:'设备以48000 Hz采样。'.repeat(30)}]},segments,source));
});
test('translation cache must match the source hash, all source ranges and unchanged code',()=>{
  const text='A practical sampling example uses 48000 values. '.repeat(8)+'\n\nprint(48000)';const start=text.indexOf('print(');
  const candidate:Candidate={id:'0123456789abcdef',title:'Sampling',url:'https://example.com/article',source:'test',publishedAt:null,description:'',language:'en',topics:[],actualContent:{text,kind:'article',sha256:contentHash(text),coverage:'full_text',fetchedAt:'',readerVersion:2,codeRanges:[{start,end:text.length,kind:'block'}],url:'https://example.com/article'}};
  const items=translationSegments(candidate.actualContent!).map(segment=>({...segment,text:segment.kind==='code'?segment.text:'该实用采样示例处理48000个值，演示了具体的输入处理方法。'.repeat(8)}));
  const record:ArticleTranslation={version:2,status:'ready',titleZh:'采样示例',sourceHash:contentHash(text),model:'test',createdAt:'',coverage:'full_extracted_text',segments:items.length,items};assert.equal(verifyTranslation(record,candidate),true);
  assert.equal(verifyTranslation({...record,sourceHash:'a'.repeat(64)},candidate),false);
  assert.equal(verifyTranslation({...record,items:items.slice(1)},candidate),false);
  assert.equal(verifyTranslation({...record,items:items.map(segment=>segment.kind==='code'?{...segment,text:'print(42)'}:segment)},candidate),false);
});

test('inline code remains inside the translation context and may move to natural Chinese word order',()=>{
  const text='This version is 15% faster than v1.0.';const start=text.indexOf('v1.0');const content={text,kind:'article' as const,coverage:'full_text' as const,sha256:contentHash(text),url:'https://example.com',fetchedAt:'',codeRanges:[{start,end:start+4,kind:'inline' as const}]};
  const segments=translationSegments(content);assert.equal(segments.length,1);assert.deepEqual(segments[0].literals,['v1.0']);
  assert.equal(validateTranslationBatch({titleZh:'版本性能',items:[{id:segments[0].id,text:'这个版本比 v1.0 快15%。'}]},segments,text).items.length,1);
  assert.throws(()=>validateTranslationBatch({titleZh:'版本性能',items:[{id:segments[0].id,text:'这个版本比旧版快15%。'}]},segments,text),/行内代码/);
});
