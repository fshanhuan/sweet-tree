export const FEEDBACK_REASONS={
  too_shallow:'太浅',too_hard:'太难',repetitive:'内容重复',ad_heavy:'广告重',off_topic:'主题不对',too_narrow:'推荐范围太窄',mastered:'已掌握',too_long:'太长',no_time:'今天没空',seen:'已看过',practical:'实操有用',inspiring:'带来新思路',deep:'讲得深入',explore:'想继续探索',
} as const;
export type ReasonCode=keyof typeof FEEDBACK_REASONS;
export function normalizeReasonCodes(value:unknown):ReasonCode[] {
  if(value===undefined)return [];
  if(!Array.isArray(value)||value.length>8||value.some(item=>typeof item!=='string'||!Object.hasOwn(FEEDBACK_REASONS,item))) throw new Error('无效的反馈原因');
  return [...new Set(value)] as ReasonCode[];
}
