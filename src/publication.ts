import {mergeSelections,sectionOf} from './batches.ts';
import {translateArticle} from './translation.ts';
import {isTechnical} from './technical.ts';
import type {Candidate,Feedback,Preferences,SelectionOutcome} from './types.ts';
export async function preparePublication(root:string,outcomes:SelectionOutcome[],candidates:Candidate[],preferences:Preferences,feedback:Feedback[],onProgress?:(current:number,total:number)=>Promise<void>,translator=translateArticle) {
  const blocked=new Set<string>();const translations=new Map<string,Awaited<ReturnType<typeof translateArticle>>>();const failures:{id:string;title:string;error:string}[]=[];let attempts=0;
  let items=mergeSelections(outcomes,candidates,preferences,feedback);
  while(preferences.editorial?.translateEnglish){const pending=items.filter(item=>sectionOf(item)==='articles'&&!item.language.startsWith('zh')&&!translations.has(item.id));if(!pending.length)break;await onProgress?.(translations.size,translations.size+pending.length);
    for(const item of pending){if(attempts>=8){blocked.add(item.id);failures.push({id:item.id,title:item.title,error:'本轮译文准备次数已到上限，暂不发布未译文章'});continue;}attempts++;try{translations.set(item.id,await translator(root,item));}catch(error){blocked.add(item.id);failures.push({id:item.id,title:item.title,error:error instanceof Error?error.message:'翻译未完成'});}await onProgress?.(translations.size,translations.size+pending.filter(candidate=>!translations.has(candidate.id)&&!blocked.has(candidate.id)).length);}
    items=mergeSelections(outcomes,candidates.filter(item=>!blocked.has(item.id)),preferences,feedback);
  }
  items=items.map(item=>translations.has(item.id)?{...item,translation:translations.get(item.id)}:item);
  return {items,articleBalance:{technicalTarget:preferences.editorial?.technicalArticles??0,technicalActual:items.filter(item=>sectionOf(item)==='articles'&&isTechnical(item)).length,translated:items.filter(item=>item.translation?.status==='ready').length,translationFailures:failures}};
}
