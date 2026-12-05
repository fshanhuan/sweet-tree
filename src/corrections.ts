import type {Feedback,Preferences,PreferenceInstruction,PreferenceRule,RecommendedItem} from './types.ts';

export const RULE_LABELS:Record<string,string>={'depth:deeper':'优先更深入的内容','depth:gentler':'优先基础解释','approach:principles':'优先解释原理与推导','approach:practical':'优先实操步骤与案例','approach:balanced':'兼顾原理与实操','tools:reduce':'减少工具介绍与清单','tools:normal':'恢复正常工具介绍比例','buying:reduce':'减少器材购买与消费评测','buying:normal':'恢复正常器材评测比例'};
export function parseInstruction(value:unknown,preferences:Pick<Preferences,'interests'>):PreferenceInstruction|undefined {
  if(value===undefined||value===null)return;
  const input=value as {text?:unknown;scope?:unknown};if(typeof input.text!=='string'||input.text.length>300||typeof input.scope!=='string'||(input.scope!=='all'&&!preferences.interests.some(item=>item.topic===input.scope)))throw new Error('偏好指令或适用主题无效');
  const text=input.text.trim();if(!text)return;
  const rules=new Map<PreferenceRule['axis'],PreferenceRule>(),unmatched:string[]=[];
  for(const clause of text.split(/[，,。；;！!\n]/).map(x=>x.trim()).filter(Boolean)){
    // Only short, supported instructions are applied; negations and questions are not guessed.
    if(/不要减少|不想减少|不要增加|不想增加|不是|不一定|不需要|不想多|别多|不要多|不要更|别更|[?？]/.test(clause)){unmatched.push(clause);continue;}
    let found=false;const set=(axis:PreferenceRule['axis'],value:PreferenceRule['value'])=>{rules.set(axis,{axis,value});found=true;};
    if(/(?:多|更|想看|希望|偏向|优先|喜欢).{0,8}(?:深入|深度|进阶)|(?:深入|深度|进阶).{0,5}(?:一些|一点|更多)/.test(clause))set('depth','deeper');
    if(/(?:多|更|想看|希望|偏向|优先|喜欢).{0,8}(?:基础|入门|简单)|(?:基础|入门).{0,5}(?:一些|一点|更多)/.test(clause))set('depth','gentler');
    if(/(?:多|更|想看|希望|偏向|优先|喜欢).{0,8}(?:原理|推导)|(?:原理|推导).{0,5}(?:一些|一点|更多)/.test(clause))set('approach','principles');
    if(/(?:多|更|想看|希望|偏向|优先|喜欢).{0,8}(?:实操|实践|案例)|(?:实操|实践).{0,5}(?:一些|一点|更多)/.test(clause))set('approach','practical');
    if(/兼顾原理.{0,3}实操|原理.{0,3}实操.{0,3}(?:均衡|平衡)/.test(clause)||(/原理/.test(clause)&&/实操/.test(clause)&&/多|兼顾|都|平衡/.test(clause)))set('approach','balanced');
    if(/(?:少|减少|别推|不看|不要|不想看).{0,8}工具(?:介绍|清单|推荐|盘点)?/.test(clause))set('tools','reduce');
    if(/(?:少|减少|别推|不看|不要|不想看).{0,8}(?:器材|购买|购物|消费评测)/.test(clause))set('buying','reduce');
    if(/恢复.{0,5}工具/.test(clause))set('tools','normal');if(/恢复.{0,5}(?:器材|评测)/.test(clause))set('buying','normal');
    if(!found)unmatched.push(clause);
  }
  return {text,scope:input.scope,rules:[...rules.values()],unmatched};
}
export const instructionEffects=(value:PreferenceInstruction|undefined)=>value?.rules.map(rule=>(value.scope==='all'?'全部主题':value.scope)+'：'+RULE_LABELS[rule.axis+':'+rule.value])??[];
export function activeInstructions(events:Feedback[]){
  const rules=new Map<string,{scope:string;rule:PreferenceRule;createdAt:string;title:string}>();
  for(const event of [...events].sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)))for(const rule of event.instruction?.rules??[])rules.set(event.instruction!.scope+'\0'+rule.axis,{scope:event.instruction!.scope,rule,createdAt:event.createdAt,title:event.title});
  return [...rules.values()];
}
export function matchesInterest(item:{relatedTo?:string;branch?:string;topics:string[]},interest:Preferences['interests'][number]):boolean {
  const roots=[interest.topic,...interest.related];return roots.includes(item.relatedTo??'')||roots.includes(item.branch??'')||item.topics.some(topic=>topic.length>=2&&roots.some(root=>root===topic||root.includes(topic)));
}
export function feedbackEffects(event:Pick<Feedback,'reasonCodes'|'instruction'>):string[]{
  const map:Record<string,string>={too_shallow:'提高关联主题的推荐深度，不降低兴趣',too_hard:'调整先修知识与讲解深度，不降低兴趣',ad_heavy:'加强商业倾向筛选，不否定主题',repetitive:'减少重复内容',mastered:'记住这条已掌握内容，不推断整个领域已掌握',no_time:'只记录时间不合适，不降低主题兴趣',too_long:'记录时长不合适，不降低主题兴趣',seen:'标记这条已看过',off_topic:'降低关联主题的匹配倾向，不影响其他兴趣',practical:'增加对具体操作与案例的关注',deep:'增加对深入解释的关注',explore:'保留继续探索的信号，单次不扩展为长期兴趣'};
  map.too_narrow='增加对跨兴趣覆盖的关注，保留摄影、音乐与技术的独立机会，不降低现有兴趣';
  return [...(event.reasonCodes??[]).flatMap(code=>map[code]?[map[code]]:[]),...instructionEffects(event.instruction),...(event.instruction?.unmatched.length?['未识别的语句保留为备注，没有自动改规则']:[])];
}
export function instructionAdjustment(item:RecommendedItem,events:Feedback[],preferences?:Preferences):number {
  const scopes=new Set(['all',item.relatedTo??'',...item.topics]);let score=0;
  for(const interest of preferences?.interests??[])if(matchesInterest(item,interest))scopes.add(interest.topic);
  const merged=new Map<string,PreferenceRule>();for(const entry of activeInstructions(events).filter(entry=>scopes.has(entry.scope)).sort((a,b)=>Number(a.scope!=='all')-Number(b.scope!=='all')))merged.set(entry.rule.axis,entry.rule);
  const traits=new Set(item.contentTraits?.map(trait=>trait.kind));
  for(const rule of merged.values()){
    if(rule.axis==='depth'&&item.contentLevel)score+=rule.value==='deeper'?(item.contentLevel==='advanced'?3:item.contentLevel==='introductory'?-3:0):(item.contentLevel==='introductory'?3:item.contentLevel==='advanced'?-3:0);
    if(rule.axis==='approach'&&traits.has(rule.value as any))score+=4;
    if(rule.axis==='tools'&&rule.value==='reduce'&&traits.has('tool_intro'))score-=6;
    if(rule.axis==='buying'&&rule.value==='reduce'&&traits.has('buying'))score-=6;
  }return score;
}
