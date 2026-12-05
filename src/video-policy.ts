import type { Candidate } from './types.ts';
import { platformOf } from './evidence.ts';

export const WEEKDAY_VIDEO_LIMIT_SECONDS = 3600;
export function isWeekday(date:Date=new Date()):boolean {
  const day=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Shanghai',weekday:'short'}).format(date);
  return !['Sat','Sun'].includes(day);
}
export function videoExclusion(candidate:Candidate,date:Date=new Date()):string|undefined {
  const video=platformOf(candidate)==='bilibili' || candidate.review?.kind==='video' || candidate.actualContent?.kind==='transcript';
  if(!video || !isWeekday(date)) return undefined;
  if(!Number.isFinite(candidate.durationSeconds) || candidate.durationSeconds!<=0) return '周一至周五需确认视频时长，时长未知暂不推荐';
  if(candidate.durationSeconds!>WEEKDAY_VIDEO_LIMIT_SECONDS) return '周一至周五不推荐超过60分钟的视频';
  return undefined;
}
export function orderRecommendations<T extends Candidate>(items:T[]):T[] {
  const videos=items.filter(item=>platformOf(item)==='bilibili').sort((a,b)=>(a.durationSeconds??Infinity)-(b.durationSeconds??Infinity));
  return [...items.filter(item=>!platformOf(item)),...items.filter(item=>platformOf(item)==='xiaohongshu'),...videos];
}
export function durationLabel(seconds:number|undefined):string {
  if(!Number.isFinite(seconds) || seconds!<=0) return '时长未知';
  const whole=Math.ceil(seconds!);
  return whole>=3600 ? `${Math.floor(whole/3600)}:${String(Math.floor(whole/60)%60).padStart(2,'0')}:${String(whole%60).padStart(2,'0')}` : `${Math.floor(whole/60)}:${String(whole%60).padStart(2,'0')}`;
}
