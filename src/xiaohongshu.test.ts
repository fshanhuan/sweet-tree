import assert from 'node:assert/strict';
import {test} from 'node:test';
import {normalizeXhsSearch,normalizeXhsDetail} from './xiaohongshu.ts';
const task={query:'曲线调色',root:'摄影',branch:'色彩',lane:'adjacent' as const};
const feed={id:'123456789012345678901234',xsecToken:'test-access-reference',noteCard:{type:'normal',displayTitle:'低热度教学',user:{nickname:'作者'},interactInfo:{likedCount:'1',collected:false}}};
const item=normalizeXhsSearch({feeds:[feed]},task)[0];
test('XHS references are separated from clean candidates and low metrics do not exclude content',()=>{
  assert.equal(item.candidate.metrics?.likes,1);assert.equal(JSON.stringify(item.candidate).includes('test-access-reference'),false);
  assert.equal(item.reference.xsec_token,'test-access-reference');
  assert.equal(normalizeXhsSearch({feeds:[{...feed,noteCard:{...feed.noteCard,type:'video'}}]},task).length,0);
});
test('XHS requires matching actual body and all image references, rejects videos and live photos',()=>{
  const note={noteId:feed.id,type:'normal',desc:'实际正文讲解如何在曲线中保护高光和阴影。',imageList:[{urlDefault:'https://sns-img.xhscdn.com/example'}]};
  assert.equal(normalizeXhsDetail(item.candidate,{data:{note}}).images.length,1);
  assert.throws(()=>normalizeXhsDetail(item.candidate,{data:{note:{...note,noteId:'wrong'}}}));
  assert.throws(()=>normalizeXhsDetail(item.candidate,{data:{note:{...note,type:'video'}}}));
  assert.throws(()=>normalizeXhsDetail(item.candidate,{data:{note:{...note,imageList:[{livePhoto:true}]}}}));
});
