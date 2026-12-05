import {createHash} from 'node:crypto';
import {readJson,writeJson} from './store.ts';
import {latestFeedback} from './learning.ts';
import {normalizeEvidence} from './text-evidence.ts';
import type {BranchHypothesis,Feedback,Preferences,RecommendedItem} from './types.ts';
export async function loadHypotheses(root:string):Promise<BranchHypothesis[]> {return readJson<BranchHypothesis[]>(`${root}/data/branch-hypotheses.json`).catch(()=>[]);}
export async function recordBranchHypotheses(root:string,items:RecommendedItem[]) {
  const [preferences,feedback,hypotheses]=await Promise.all([readJson<Preferences>(`${root}/data/preferences.json`),readJson<Feedback[]>(`${root}/data/feedback.json`),loadHypotheses(root)]);
  const latest=latestFeedback(feedback);const now=new Date().toISOString();let added=0;
  const parentFor=(item:RecommendedItem)=>preferences.interests.find(interest=>[interest.topic,...interest.related].includes(item.branchProposal?.parent??item.relatedTo??''));
  const proposals=[...items].sort((a,b)=>Number(parentFor(a)?.confidence!=='confirmed')-Number(parentFor(b)?.confidence!=='confirmed'));
  for(const item of proposals){
    const original=item.branchProposal??(item.path==='exploration'&&item.branch&&item.relatedTo&&item.support?.length?{topic:item.branch,parent:item.relatedTo,connection:item.why,support:item.support[0]}:undefined);if(!original||!item.actualContent||item.readHash!==item.actualContent.sha256)continue;
    const parent=parentFor(item);if(!parent)continue;const proposal={...original,parent:parent.topic};
    if(!preferences.interests.some(interest=>interest.topic===proposal.parent)||preferences.interests.some(interest=>interest.topic===proposal.topic||interest.related.includes(proposal.topic)))continue;
    if(!/^[^\r\n<>:/]{2,32}$/.test(proposal.topic)||proposal.connection.length<12||proposal.support.length<12||proposal.support.length>300)continue;
    if(!normalizeEvidence(item.actualContent.text,item.actualContent.kind==='transcript').includes(normalizeEvidence(proposal.support,item.actualContent.kind==='transcript')))continue;
    const id=createHash('sha256').update(proposal.parent+'\0'+proposal.topic).digest('hex').slice(0,16);
    let hypothesis=hypotheses.find(entry=>entry.id===id);
    if(!hypothesis){if(added>=3||hypotheses.filter(entry=>entry.status==='testing').length>=12)continue;hypothesis={id,topic:proposal.topic,parent:proposal.parent,connection:proposal.connection.slice(0,400),status:'testing',createdAt:now,updatedAt:now,evidence:[]};hypotheses.push(hypothesis);added++;}
    if(!hypothesis.evidence.some(entry=>entry.id===item.id)){hypothesis.evidence.push({id:item.id,title:item.title,url:item.url,quote:proposal.support,readHash:item.readHash});hypothesis.evidence=hypothesis.evidence.slice(-5);hypothesis.updatedAt=now;}
  }
  let promoted=false;
  for(const hypothesis of hypotheses){if(hypothesis.status!=='testing')continue;const likes=latest.filter(event=>event.rating==='more'&&(event.branch===hypothesis.topic||event.topics.includes(hypothesis.topic))&&!event.reasonCodes?.includes('off_topic')&&(event.assessment?.relevance??5)>=3);if(likes.length>=2){hypothesis.status='accepted';const parent=preferences.interests.find(item=>item.topic===hypothesis.parent);if(parent&&!parent.related.includes(hypothesis.topic))parent.related.push(hypothesis.topic);if(parent&&!preferences.interests.some(item=>item.topic===hypothesis.topic))preferences.interests.push({topic:hypothesis.topic,confidence:'learned',related:[],strength:3,level:'unknown'});promoted=true;}}
  if(promoted)await writeJson(`${root}/data/preferences.json`,preferences);
  await writeJson(`${root}/data/branch-hypotheses.json`,hypotheses.slice(-60));return hypotheses;
}
export async function decideBranch(root:string,id:string,decision:'accept'|'dismiss') {
  if(!['accept','dismiss'].includes(decision))throw new Error('无效的分支决定');
  const entries=await loadHypotheses(root);const entry=entries.find(item=>item.id===id);if(!entry)throw new Error('没有找到这个探索分支');
  if(decision==='accept'){
    const preferences=await readJson<Preferences>(`${root}/data/preferences.json`);const parent=preferences.interests.find(item=>item.topic===entry.parent);if(!parent)throw new Error('原兴趣节点已不存在');
    if(!parent.related.includes(entry.topic))parent.related.push(entry.topic);
    if(!preferences.interests.some(item=>item.topic===entry.topic))preferences.interests.push({topic:entry.topic,confidence:'learned',related:[],strength:3,level:'unknown'});
    await writeJson(`${root}/data/preferences.json`,preferences);
  }
  entry.status=decision==='accept'?'accepted':'dismissed';entry.updatedAt=new Date().toISOString();await writeJson(`${root}/data/branch-hypotheses.json`,entries);
}
