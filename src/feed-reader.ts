import {createHash} from 'node:crypto';
import {readJson,writeJson} from './store.ts';
import {parseFeed,parseAggregation,parseHtmlFeed,type FeedConfig} from './sources.ts';
import type {Candidate,SourceStatus} from './types.ts';
export async function collectFeed(root:string,feed:FeedConfig,fetcher:typeof fetch=fetch):Promise<{items:Candidate[];status:SourceStatus}> {
  const cachePath=`${root}/.runtime/feeds/${createHash('sha256').update(feed.name+'\0'+feed.url).digest('hex').slice(0,16)}.json`;
  const endpoints=[{url:feed.url,format:feed.format},...(feed.fallbacks??[])];let error='来源暂不可用';
  const checkedAt=new Date().toISOString();
  for(const [index,endpoint] of endpoints.entries())for(let attempt=0;attempt<2;attempt++){
    try{
      const response=await fetcher(endpoint.url,{signal:AbortSignal.timeout(10_000),headers:{'User-Agent':'DailyCurator/0.3 (personal feed reader)'}});
      if(!response.ok){error=`HTTP ${response.status}`;if(response.status<500&&response.status!==429)break;continue;}
      const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.length>4_000_000)throw new Error('来源体积过大');
      const prefix=new TextDecoder().decode(bytes.slice(0,250));const encoding=/encoding=["']([^"']+)/i.exec(prefix)?.[1]??/charset=([^;\s]+)/i.exec(response.headers.get('content-type')??'')?.[1]??'utf-8';
      const text=new TextDecoder(/gb2312|gbk/i.test(encoding)?'gb18030':encoding).decode(bytes);
      const config={...feed,url:endpoint.url};const format=endpoint.format??feed.format;
      const items=format==='newsnow'?parseAggregation(text,config):format==='html'?parseHtmlFeed(text,config):parseFeed(text,config);
      await writeJson(cachePath,{fetchedAt:checkedAt,items});
      return {items,status:{name:feed.name,status:'ok',count:items.length,endpoint:endpoint.url,fallbackUsed:index>0,checkedAt,group:feed.group}};
    }catch(cause){error=cause instanceof Error?(cause.name==='TimeoutError'?'请求超时':cause.message.replace(/https?:\/\/\S+/g,'').slice(0,100)):'网络错误';}
  }
  try{const cached=await readJson<{fetchedAt:string;items:Candidate[]}>(cachePath);const age=Date.now()-Date.parse(cached.fetchedAt);if(age>=0&&age<86_400_000&&Array.isArray(cached.items))return {items:cached.items,status:{name:feed.name,status:'ok',count:cached.items.length,cached:true,checkedAt:cached.fetchedAt,group:feed.group,error:`实时来源不可用（${error}），使用24小时内缓存，后续仍须读取原文`}};}catch{}
  return {items:[],status:{name:feed.name,status:'failed',count:0,error,checkedAt,group:feed.group}};
}
