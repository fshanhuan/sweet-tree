import { credentialManager } from '@xzxzzx/bilibili-mcp/dist/utils/credentials.js';
import { fetchWithoutWBI } from '@xzxzzx/bilibili-mcp/dist/bilibili/http.js';

function seconds(value:unknown):number {
  if(typeof value==='number')return value;
  if(typeof value!=='string')return 0;
  const parts=value.split(':').map(Number);return parts.every(Number.isFinite)?parts.reduce((total,part)=>total*60+part,0):0;
}
export async function searchRecentBilibili(query:string,limit=5):Promise<any> {
  if(!credentialManager.getCredentials()) throw new Error('B站后台尚未登录');
  const data=await fetchWithoutWBI('/x/web-interface/wbi/search/type',{search_type:'video',keyword:query,page:1,page_size:limit,order:'pubdate'},credentialManager.getAuthHeaders(),AbortSignal.timeout(25_000)) as any;
  if(!Array.isArray(data?.result)) throw new Error('B站最新搜索未返回视频列表');
  return {results:data.result.filter((item:any)=>item.type==='video').slice(0,limit).map((item:any)=>({bvid:item.bvid,title:String(item.title??'').replace(/<[^>]*>/g,''),description:item.description,author:item.author,creator_id:String(item.mid??''),duration_seconds:seconds(item.duration),published_at:typeof item.pubdate==='number'?new Date(item.pubdate*1000).toISOString():'',view_count:item.play}))};
}
