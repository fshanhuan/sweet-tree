import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {collectFeed} from './feed-reader.ts';
import {parseHtmlFeed} from './sources.ts';
const feed={name:'测试来源',url:'https://example.com/feed',language:'zh-CN',topics:['摄影'],fallbacks:[{url:'https://example.com/backup',format:'rss' as const}]};
const xml='<rss><channel><item><title>摄影光线与影调的实际对照练习</title><link>https://example.com/article</link></item></channel></rss>';
test('a failed primary feed uses its declared fallback, labels short-term cache, and never marks excerpts as read',async()=>{
  const root=await mkdtemp(join(tmpdir(),'curator-feed-'));
  try{
    const fallback=await collectFeed(root,feed,async input=>String(input).endsWith('backup')?new Response(xml):new Response('',{status:403}));assert.equal(fallback.status.fallbackUsed,true);assert.equal(fallback.items[0].actualContent,undefined);
    const cached=await collectFeed(root,feed,async()=>new Response('',{status:403}));assert.equal(cached.status.cached,true);assert.match(cached.status.error!,/缓存/);
    const cold=await collectFeed(root,{...feed,name:'没有缓存'},async()=>new Response('',{status:403}));assert.equal(cold.status.status,'failed');
  }finally{assert.ok(root.startsWith(join(tmpdir(),'curator-feed-')));await rm(root,{recursive:true,force:true});}
});
test('HTML sources discover real article links while excluding navigation, external links and unsafe URLs',()=>{
  const items=parseHtmlFeed('<article><h2><a href="/article">通过光线塑造画面情绪的三种方法</a></h2><h2><a href="https://other.example/a">外站标题不能混成本站内容</a></h2><h2><a href="/category/design/">设计分类不是原文内容</a></h2></article>',{...feed,format:'html'});assert.equal(items.length,1);assert.equal(items[0].url,'https://example.com/article');assert.equal(items[0].actualContent,undefined);
});
