const $=selector=>document.querySelector(selector);
const el=(tag,text,className)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(className)node.className=className;return node;};
const REASONS={too_shallow:'感兴趣但太浅',too_hard:'先修知识太多',repetitive:'内容重复',ad_heavy:'广告重',off_topic:'主题不感兴趣',too_narrow:'推荐范围太窄',mastered:'这条已掌握',too_long:'太长',no_time:'今天没空',seen:'已看过',practical:'实操有用',inspiring:'有新思路',deep:'讲得深入',explore:'想继续探索'};
const LEVELS={unknown:'还不确定',introductory:'从基础开始',intermediate:'已有基础，想进阶',advanced:'想看深入内容'};
const CONTENT_LEVELS={introductory:'基础讲解',intermediate:'进阶实践',advanced:'深入解析'};
const DOMAINS={software:'软件工程',ai:'AI工程',hardware:'硬件与嵌入式',data:'数据与算法',imaging:'摄影与影像技术',audio:'音乐与音频技术'};
function lane(item){const kind=item.readingPurpose?.kind??(item.contentCategory==='news'?'news':undefined);if(kind==='evergreen')return 'evergreen';if(kind!=='news')return 'unknown';const age=Date.now()-Date.parse(item.publishedAt);return Number.isFinite(age)&&age>=0&&age<=7*86400000?'news':'archive';}
const LANE_NAMES={news:'近期值得知道',evergreen:'值得慢慢学',archive:'背景消息',unknown:'阅读类型待确认'};
let state,toastTimer,selectedFilter='all';
if(new URLSearchParams(location.hash.slice(1)).has('open'))history.replaceState(null,'',location.pathname);
const rendered={};
function toast(message){$('#toast').textContent=message;$('#toast').className='visible';clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').className='',4500);}
async function post(path,value){const response=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Request-Id':crypto.randomUUID()},body:JSON.stringify(value)});const data=await response.json();if(!response.ok)throw new Error(data.error||'暂时无法保存');return data;}
function link(url,text,className){const node=el('a',text,className);try{const parsed=new URL(url);if(['http:','https:'].includes(parsed.protocol)){node.href=parsed.href;node.target='_blank';node.rel='noopener noreferrer';}}catch{}return node;}
function platform(item){try{const host=new URL(item.url).hostname;if(/(^|\.)bilibili\.com$/.test(host)||host==='b23.tv')return 'bilibili';if(/(^|\.)xiaohongshu\.com$/.test(host)||host==='xhslink.com')return 'xiaohongshu';}catch{}return item.platform||'articles';}
function duration(seconds){if(!Number.isFinite(seconds))return '时长待确认';const value=Math.ceil(seconds);return value>=3600?Math.floor(value/3600)+':'+String(Math.floor(value/60)%60).padStart(2,'0')+':'+String(value%60).padStart(2,'0'):Math.floor(value/60)+':'+String(value%60).padStart(2,'0');}
function dateLabel(value){try{return new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric'}).format(new Date(value));}catch{return '';}}
function choose(options,value,label){const select=el('select');select.setAttribute('aria-label',label);for(const [key,text] of options){const option=el('option',text);option.value=String(key);select.append(option);}select.value=String(value);return select;}
function detail(title,content){const node=el('details',undefined,'review-details');node.append(el('summary',title));for(const child of content)node.append(child);return node;}
function empty(title,message){const node=el('div',undefined,'empty');node.append(el('h3',title),el('p',message));return node;}
function applyFilter(){const sections={articles:'#articles-section',xiaohongshu:'#xiaohongshu-notes',bilibili:'#bilibili-videos'};for(const [key,selector] of Object.entries(sections))$(selector).hidden=selectedFilter!=='all'&&selectedFilter!==key;document.querySelectorAll('[data-filter]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.filter===selectedFilter)));}
function renderStatus(){
  const digest=state.digest;
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'}).format(new Date());const day=digest?.date??today;
  $('#date').textContent=day.replaceAll('-',' / ')+' · 三天一份，刚刚好的发现';
  $('#generate').disabled=state.generating;$('#refresh').disabled=state.generating;
  $('#generate').textContent=state.generating?'正在准备今日精选…':digest?.date===today?'查看 / 生成今日精选 ↗':'生成今日精选 ↗';
  $('#schedule').checked=state.schedule?.enabled??false;
  for(const selector of ['#generate','#refresh','.connections','#import-form'])$(selector).hidden=state.remote===true;
  const connected=[state.bilibili?.connected,state.xiaohongshu?.connected].filter(Boolean).length;
  $('#connection-summary').textContent=connected===2?'两个平台已连接':connected===1?'一个平台已连接':'平台待连接';
  const notice=$('#notice');notice.replaceChildren();
  let message=state.lastError||(!state.keyConfigured?'尚未读取到 DeepSeek 密钥，请检查本机设置。':state.generating?(state.progress?.stage||'正在发现新的内容')+(state.progress?.total?' · '+state.progress.current+' / '+state.progress.total:'')+'，你可以继续浏览。':digest?.pipelineVersion<6?'界面与筛选规则已更新。重新筛选后，可查看本轮的质量判断和新分支。':'');
  if(!message&&state.remote)message=state.cloud?'云端简报已保存，电脑关机后也能阅读。你的反馈已保存在网站，下次生成时会参考。':'手机阅读已连接。每3天21:00开始准备，完成后会在这里更新；反馈会同步回你的兴趣。';
  if(!message&&state.cloudStatus?.status==='retry_pending')message='简报已保存在本机，上传暂未完成，会自动重试；手机仍能阅读上次成功上传的内容。';
  if(!message&&state.cloudStatus?.status==='published')message=state.cloudStatus.date+' 的简报已上传到固定手机网址，电脑关机后也能阅读。';
  if(message)notice.append(document.createTextNode(message));notice.className='notice'+(message?' visible':'')+(state.lastError?' error':'');
  const failed=(digest?.batches?.filter(batch=>batch.status==='failed').length??0)+(digest?.articleBalance?.translationFailures?.length??0);
  if(!state.generating&&failed&&!state.remote){if(!message)notice.append(document.createTextNode(failed+' 个阅读批次尚未完成，其余结果已保留。'));notice.classList.add('visible');const retry=el('button','重试未完成的阅读');retry.type='button';retry.className='retry-reading';retry.addEventListener('click',async()=>{retry.disabled=true;try{await post('retry',{});await load();}catch(error){toast(error.message);retry.disabled=false;}});notice.append(retry);}
  if(state.generating&&state.progress?.total){const bar=el('progress');bar.max=state.progress.total;bar.value=state.progress.current;bar.setAttribute('aria-label',state.progress.stage);notice.append(bar);}
  for(const [prefix,connection,login] of [['bilibili',state.bilibili,state.bilibiliLogin],['xhs',state.xiaohongshu,state.xhsLogin]]){
    $('#'+prefix+'-status').textContent=!connection?.connected&&login&&login.status!=='idle'?login.message:connection?.message||'尚未连接';
    $('#'+prefix+'-login').textContent=connection?.connected?'重新登录':prefix==='xhs'?'连接小红书':'连接B站';
    $('#'+prefix+'-login').disabled=state.generating||login?.status==='waiting'||(prefix==='bilibili'&&state.loginWindowOpen);
    $('#'+prefix+'-check').disabled=state.generating;
    $('#'+prefix+'-qr').hidden=!login?.qrAvailable;
    const image=$('#'+prefix+'-qr-image');if(login?.qrAvailable){const src=prefix==='xhs'?'/api/xiaohongshu/qr.png?v='+login.expiresAt:'/api/bilibili/qr.svg?v='+login.expiresAt;if(image.getAttribute('src')!==src)image.src=src;}else image.removeAttribute('src');
  }
}
function feedbackPanel(item){
  const box=el('div',undefined,'feedback');const last=[...state.feedback].reverse().find(event=>event.id===item.id);
  for(const [rating,title] of [['more','值得推荐'],['less','不太合适'],['skip','稍后决定']]){
    const button=el('button',title,last?.rating===rating?'active':'');button.type='button';button.setAttribute('aria-pressed',String(last?.rating===rating));
    button.addEventListener('click',()=>{
      const card=box.closest('.card');card.querySelector('.feedback-detail')?.remove();
      const form=el('form',undefined,'feedback-detail');form.append(el('h4',rating==='more'?'是什么打动了你？':rating==='less'?'这次，哪里没选对？':'先留到以后，也没关系。'));
      const supportsInstructions=state.feedbackPreviewAvailable===true;
      const codes=(rating==='more'?['practical','inspiring','deep','explore']:rating==='less'?['too_shallow','too_hard','repetitive','ad_heavy','off_topic','too_narrow','mastered','too_long']:['no_time','seen','mastered']).filter(code=>supportsInstructions||code!=='too_narrow');
      const reasons=el('div',undefined,'feedback-reasons');for(const code of codes){const label=el('label');const checkbox=el('input');checkbox.type='checkbox';checkbox.name='reasonCodes';checkbox.value=code;checkbox.checked=last?.reasonCodes?.includes(code)||false;label.append(checkbox,document.createTextNode(REASONS[code]));reasons.append(label);}form.append(reasons);
      const assessment=el('div',undefined,'assessment-fields');for(const [axis,title] of [['relevance','兴趣匹配'],['quality','内容质量'],['novelty','新鲜程度']]){const label=el('label',title);const select=choose([['','暂不评价'],[1,'1 · 很不满意'],[2,'2 · 不太满意'],[3,'3 · 一般'],[4,'4 · 满意'],[5,'5 · 很满意']],last?.assessment?.[axis]??'',title);select.name=axis;label.append(select);assessment.append(label);}form.append(assessment);
      const input=el('textarea');input.rows=2;input.maxLength=1000;input.placeholder='还有什么想告诉我？（可不填）';input.setAttribute('aria-label','补充反馈');input.value=last?.reason||'';form.append(input);
      const instructionLabel=el('label','后续怎么推荐（可选）','instruction-label');const instruction=el('input');instruction.maxLength=300;instruction.placeholder='例如：多一些原理，少一些工具介绍';instruction.setAttribute('aria-label','后续推荐偏好');instruction.value=last?.instruction?.text??'';instructionLabel.append(instruction);form.append(instructionLabel);
      const scopes=[['all','全部主题'],...state.preferences.interests.map(interest=>[interest.topic,interest.topic])];const defaultScope=state.preferences.interests.find(interest=>interest.topic===item.relatedTo||item.topics.includes(interest.topic)||interest.related.includes(item.branch))?.topic??'all';const scope=choose(scopes,last?.instruction?.scope??defaultScope,'偏好适用主题');const scopeLabel=el('label','适用范围','instruction-label');scopeLabel.append(scope);form.append(scopeLabel);
      const examples=el('div',undefined,'instruction-examples');for(const text of ['多一些原理，少一些工具介绍','多一些实操案例','少一些器材购买评测']){const example=el('button',text);example.type='button';example.addEventListener('click',()=>{instruction.value=text;void preview();});examples.append(example);}form.append(examples);
      const effects=el('div',undefined,'feedback-effects');effects.setAttribute('aria-live','polite');form.append(effects);let previewTimer,previewVersion=0;
      if(!supportsInstructions){for(const node of [instructionLabel,scopeLabel,examples])node.hidden=true;effects.textContent='电脑端新反馈功能将在下次登录Windows后生效；目前可记录评价，手机固定网站已经可用。';}
      async function preview(){const version=++previewVersion;try{const result=await post('feedback-preview',{reasonCodes:[...reasons.querySelectorAll('input:checked')].map(node=>node.value),instruction:instruction.value.trim()?{text:instruction.value,scope:scope.value}:undefined});if(version!==previewVersion||!form.isConnected)return;effects.replaceChildren();effects.append(el('strong','保存后将这样调整'));for(const text of result.effects??[])effects.append(el('p',text));if(!result.effects?.length)effects.append(el('p','记录这次评价；不据此推断新的长期兴趣。'));if(result.instruction?.unmatched?.length)effects.append(el('p','尚未识别：'+result.instruction.unmatched.join('；')+'。这些文字只保留为备注。'));}catch(error){if(version===previewVersion)effects.textContent='预览暂不可用：'+error.message;}}
      instruction.addEventListener('input',()=>{clearTimeout(previewTimer);previewTimer=setTimeout(preview,350);});scope.addEventListener('change',preview);reasons.addEventListener('change',preview);
      const actions=el('div',undefined,'feedback-form-actions');const cancel=el('button','取消','quiet');cancel.type='button';cancel.addEventListener('click',()=>{form.remove();void load();});const save=el('button','保存反馈','primary');save.type='submit';actions.append(cancel,save);form.append(actions);
      form.addEventListener('submit',async event=>{event.preventDefault();save.disabled=true;const scores={};for(const select of assessment.querySelectorAll('select'))if(select.value)scores[select.name]=Number(select.value);try{await post('feedback',{id:item.id,rating,reason:input.value,reasonCodes:[...reasons.querySelectorAll('input:checked')].map(node=>node.value),assessment:scores,instruction:instruction.value.trim()?{text:instruction.value,scope:scope.value}:undefined});form.remove();toast('反馈已保存；具体调整可在「评估」中查看，下次生成时参考。');await load();}catch(error){toast(error.message);save.disabled=false;}});
      card.append(form);if(supportsInstructions)void preview();form.querySelector('input,select,textarea')?.focus({preventScroll:true});
    });box.append(button);
  }return box;
}
function renderCard(item,featured=false){
  const type=platform(item);const card=el('article',undefined,'card'+(featured?' featured':''));
  const meta=el('div',undefined,'card-meta');meta.append(el('span',item.source,'card-source'));
  const translated=type==='articles'&&item.translation?.status==='ready'&&item.translation.sourceHash===item.actualContent?.sha256;
  const readerUrl=new URL('/read/'+item.id,location.origin).href;
  if(item.creator)meta.append(el('span','·','meta-separator'),el('span',item.creator));if(item.publishedAt)meta.append(el('span','·','meta-separator'),el('span',dateLabel(item.publishedAt)));if(type==='bilibili')meta.append(el('span',duration(item.durationSeconds)+(item.durationScope==='part'?' · 分集':''),'duration'));if(item.language==='en')meta.append(el('span',translated?'英文 · 已备中文译文':'英文 · 中文导读'));
  const heading=el('h3');heading.append(link(translated?readerUrl:item.url,translated?item.translation.titleZh:item.title));card.append(meta,heading);if(translated)card.append(el('p',item.title,'original-title'));
  const summary=el('p',item.summary,'summary'+(item.summary.length>220?' collapsed':''));card.append(summary);
  if(item.summary.length>220){const expand=el('button','展开导读 ↓','expand-summary');expand.type='button';expand.setAttribute('aria-expanded','false');expand.addEventListener('click',()=>{const collapsed=summary.classList.toggle('collapsed');expand.textContent=collapsed?'展开导读 ↓':'收起导读 ↑';expand.setAttribute('aria-expanded',String(!collapsed));});card.append(expand);}
  card.append(el('p',item.why,'why'));
  const badges=el('div',undefined,'card-path');const path=item.path==='exploration'?item.relatedTo+' → '+item.branch:item.path==='discovery'?'新领域试探 · '+item.branch:'熟悉的兴趣';badges.append(el('span',path,'badge'));
  if(CONTENT_LEVELS[item.contentLevel])badges.append(el('span',CONTENT_LEVELS[item.contentLevel],'badge subtle'));
  if(item.contentCategory==='technical')badges.append(el('span','技术文章','badge technical'));
  if(item.technicalFocus)badges.append(el('span',DOMAINS[item.technicalFocus.domain],'badge subtle'));badges.append(el('span',LANE_NAMES[lane(item)],'badge subtle'));
  if(['gem','recent'].includes(item.discovery?.lane))badges.append(el('span','从新作中发现','badge gem'));card.append(badges);
  const footer=el('div',undefined,'card-footer');const readingLinks=el('div',undefined,'reading-links');readingLinks.append(link(translated?readerUrl:item.url,translated?'阅读中文译文 ↗':type==='bilibili'?'去B站观看 ↗':type==='xiaohongshu'?'打开笔记 ↗':'阅读原文 ↗','read-link'));if(translated)readingLinks.append(link(item.url,'英文原文 ↗','original-link'));footer.append(readingLinks,feedbackPanel(item));card.append(footer);
  const read=item.actualContent&&item.readHash===item.actualContent.sha256;
  card.append(el('small',read?(type==='xiaohongshu'?'已读正文与 '+(item.visualEvidence?.length||0)+' 张图片':type==='bilibili'?'已读完整字幕 · 尚未完整分析画面':'已读提取正文'):'实际内容阅读状态待复核','evidence'));
  if(item.qualityReview){const quality=item.qualityReview;const grid=el('div',undefined,'quality-grid');for(const [key,title] of [['specificity','具体程度'],['evidence','论据与演示'],['originality','信息增量']])grid.append(el('span',title+' '+quality[key]+'/5'));const children=[el('p',quality.reason),grid,el('p',quality.commercial==='disclosed'?'含商业关联披露，请结合实际方法判断价值。':'未判定为以推销为主的内容。')];for(const quote of quality.support||[])children.push(el('blockquote',quote));children.push(el('p','这是根据已读内容作出的判断，你可以通过反馈纠正。'));card.append(detail('为什么认为值得读',children));}
  if(item.technicalFocus)card.append(detail('这篇文章能学到什么',[el('p',item.technicalFocus.takeaway),el('p','原文涉及：'+item.technicalFocus.concepts.join(' · '))]));
  if(item.support?.length)card.append(detail('查看原文依据',item.support.map(quote=>el('blockquote',quote))));
  if(item.visualEvidence?.length)card.append(detail('查看逐图阅读依据',item.visualEvidence.map(view=>el('p','图 '+view.index+' · '+view.observation))));
  const limits=(item.review?.limits??[]).map(text=>el('p',text));if(item.metrics){const metrics=[['views','播放'],['likes','赞'],['favorites','收藏'],['comments','评论']].filter(([key])=>typeof item.metrics[key]==='number').map(([key,title])=>item.metrics[key].toLocaleString('zh-CN')+title).join(' · ');if(metrics)limits.push(el('p',metrics+'（'+dateLabel(item.metrics.observedAt)+'快照，热度不代表质量）'));}if(limits.length)card.append(detail('阅读范围与热度',limits));
  return card;
}
function renderRecommendations(){
  const digest=state.digest;const items=digest?.items??[];
  $('#count').textContent=digest?items.length+' 条精选 · '+digest.candidateCount+' 篇实际内容送读':'第一份简报，从这里开始';
  $('#reading-status').textContent=digest?.reading?'从 '+digest.reading.discovered+' 条候选中，取得 '+digest.reading.suppliedToAI+' 篇实际内容'+(digest.batches?'，分 '+digest.batches.length+' 批阅读':'')+'。':'';
  const groups={articles:items.filter(item=>platform(item)==='articles'),xiaohongshu:items.filter(item=>platform(item)==='xiaohongshu'),bilibili:items.filter(item=>platform(item)==='bilibili').sort((a,b)=>a.durationSeconds-b.durationSeconds)};
  for(const [type,selector,countSelector,target] of [['articles','#recommendations','#article-count',6],['xiaohongshu','#xhs-recommendations','#xhs-count',5],['bilibili','#bilibili-recommendations','#bilibili-count',5]]){
    const container=$(selector);container.replaceChildren();const list=groups[type];$(countSelector).textContent=list.length+' / '+target+' 条'+(type==='bilibili'?' · 从短到长':'');
    if(type==='articles'&&digest?.articleBalance)$(countSelector).textContent+=' · 技术 '+digest.articleBalance.technicalActual+'/'+digest.articleBalance.technicalTarget;
    if(!list.length){const failed=type==='xiaohongshu'&&!state.xiaohongshu?.connected?state.xiaohongshu?.message:type==='bilibili'&&!state.bilibili?.connected?state.bilibili?.message:undefined;container.append(empty(digest?'这一栏，暂时留白。':'等待第一次发现。',failed||'取得实际内容并通过质量判断后，才会放进这份清单。'));}
    if(type==='articles'){
      container.classList.add('article-lanes');for(const key of ['news','evergreen','archive','unknown']){const group=list.filter(item=>lane(item)===key);if(!group.length&&key!=='news'&&key!=='evergreen')continue;const section=el('section',undefined,'article-lane');section.dataset.lane=key;const header=el('div',undefined,'lane-heading');header.append(el('h3',LANE_NAMES[key]),el('span',group.length+' 篇'));section.append(header);section.append(el('p',{news:'来源明确发布于近7天的消息；不把旧动态当成新消息。',evergreen:'原理、方法与教程，不因发布时间早而失去阅读价值。',archive:'超过7天或缺少可核实发布日期，作为背景阅读。',unknown:'保留原始日期，待下次完整阅读判断类型。'}[key],'section-note'));const cards=el('div',undefined,'recommendations');for(const item of group)cards.append(renderCard(item,false));if(!group.length)cards.append(empty('这一栏暂时留白',key==='news'?'本轮没有合格且日期可核实的近期消息。':'本轮没有通过类型与质量校验的长期阅读材料。'));section.append(cards);container.append(section);}
    }else list.forEach(item=>container.append(renderCard(item)));
  }
  const domains=state.editorialBalance?.domains??{};$('#article-balance').textContent=Object.entries(domains).map(([key,count])=>(DOMAINS[key]??key)+' '+count+'篇').join(' · ')+(state.preferences.editorial?.diversify?'。同一来源最多2篇；同一技术方向最多2篇，计算类合计最多3篇。':'');
  const shortfall=digest?.sections?.find(section=>section.key==='xiaohongshu');$('#xhs-shortfall').textContent=shortfall?.shortfall?shortfall.reason:'从熟悉的主题，走向值得探索的细节。';
  $('#video-policy').textContent=state.videoPolicy?.weekday?'周内只选60分钟以内的视频。先看短的，按自己的节奏来。':'周末可以慢一点。视频仍按时长从短到长排列。';applyFilter();
}
function renderInterests(){
  const tree=$('#tree');tree.replaceChildren();
  for(const interest of state.calibration??state.preferences.interests){
    const node=el('div',undefined,'node '+interest.confidence);const top=el('div',undefined,'node-top');top.append(el('span',{confirmed:'你明确喜欢',learned:'从反馈中生长',provisional:'临时线索 · 待确认'}[interest.confidence]),el('span',(interest.samples??0)+' 条反馈'));node.append(top,el('h3',interest.topic));
    const branches=el('div',undefined,'branches');for(const topic of interest.related)branches.append(el('span',topic));if(!interest.related.length)branches.append(el('span','还在慢慢了解'));node.append(branches);
    const saved=state.preferences.interests.find(item=>item.topic===interest.topic)||interest;const form=el('form',undefined,'calibration-form');
    const strengthLabel=el('label','兴趣强度');const strength=choose([[1,'随缘看看'],[2,'偶尔关注'],[3,'经常关注'],[4,'很感兴趣'],[5,'优先推荐']],saved.strength??(saved.confidence==='confirmed'?4:saved.confidence==='learned'?3:2),interest.topic+'兴趣强度');strengthLabel.append(strength);
    const levelLabel=el('label','学习程度');const level=choose(Object.entries(LEVELS),saved.level??'unknown',interest.topic+'学习程度');levelLabel.append(level);const save=el('button','保存这项偏好');save.type='submit';form.append(strengthLabel,levelLabel,save);form.addEventListener('input',()=>form.dataset.dirty='true');
    form.addEventListener('submit',async event=>{event.preventDefault();save.disabled=true;try{await post('calibration',{topic:interest.topic,strength:Number(strength.value),level:level.value});form.dataset.dirty='false';toast('偏好已更新，下次筛选会参考。');await load();}catch(error){toast(error.message);save.disabled=false;}});node.append(form);
    if(interest.desiredDepth&&interest.desiredDepth!=='unchanged')node.append(el('p',interest.desiredDepth==='deeper'?'根据反馈，后续适当增加深度。':'根据反馈，后续增加解释与先修引导。','learning-hint'));
    if(interest.masteredItems?.length)node.append(el('p','已记录 '+interest.masteredItems.length+' 条已掌握内容，不据此认定整个领域都已掌握。','learning-hint'));tree.append(node);
  }
  if(state.preferences.preferredCreators?.length){const node=el('div',undefined,'node');node.append(el('div','你关注的作者','node-top'),el('h3',state.preferences.preferredCreators.join('、')),el('p','作者提供线索，每篇内容仍单独判断质量。','learning-hint'));tree.append(node);}
  const hypotheses=$('#hypotheses');hypotheses.replaceChildren();const testing=(state.hypotheses??[]).filter(item=>item.status==='testing');
  if(!testing.length)hypotheses.append(empty('新枝，会从下一次阅读中长出来。','只有读到具体方法或概念，并找到与原兴趣的联系，才会提出探索建议。'));
  for(const hypothesis of testing){const box=el('div',undefined,'hypothesis');box.append(el('small',hypothesis.parent+' → 新分支提议'),el('h4',hypothesis.topic),el('p',hypothesis.connection));const evidence=hypothesis.evidence.map(item=>{const p=el('p');p.append(link(item.url,item.title),el('blockquote',item.quote));return p;});box.append(detail(hypothesis.evidence.length+' 条实际内容依据',evidence));const actions=el('div',undefined,'actions');for(const [decision,title] of [['accept','继续探索，加入兴趣'],['dismiss','暂不探索']]){const button=el('button',title);button.type='button';button.addEventListener('click',async()=>{button.disabled=true;try{await post('branch',{id:hypothesis.id,decision});toast(decision==='accept'?'已加入兴趣树。':'已收起这个提议。');await load();}catch(error){toast(error.message);button.disabled=false;}});actions.append(button);}box.append(actions);hypotheses.append(box);}
  const library=state.library;$('#platform-status').textContent=library?.items?.length?'已保存 '+library.items.length+' 条收藏抽样，仅用于理解兴趣，排除在新推荐之外。抽样时间：'+dateLabel(library.observedAt)+'。':'尚未读取收藏抽样。';
  $('#favorite-signals').replaceChildren();for(const signal of state.preferences.favoriteSignals??[]){const node=el('div',undefined,'node');node.append(el('h3',signal.topic));for(const basis of signal.basis)node.append(el('p',basis,'signal-basis'));$('#favorite-signals').append(node);}
  $('#platform-items').replaceChildren();for(const item of library?.items??[]){const p=el('p');p.append(link(item.url,item.title),document.createTextNode(' · '+item.source+' · 收藏校准样本'));$('#platform-items').append(p);}
}
function renderEvaluation(){
  const report=state.evaluation;const grid=$('#evaluation-summary');grid.replaceChildren();
  for(const [title,value,suffix,note] of [['已评价内容',report?.evaluated??0,'条','最近30天，同一内容取最新反馈'],['兴趣匹配',report?.relevance?.average??'—','/ 5',(report?.relevance?.count??0)+' 条明确评分'],['内容质量',report?.quality?.average??'—','/ 5',(report?.quality?.count??0)+' 条明确评分'],['新鲜程度',report?.novelty?.average??'—','/ 5',(report?.novelty?.count??0)+' 条明确评分']]){const metric=el('div',undefined,'metric');const number=el('div',String(value),'metric-value');number.append(el('small',suffix));metric.append(el('span',title,'metric-label'),number,el('p',note));grid.append(metric);}
  $('#evaluation-note').textContent=report?.note||'还没有收到你的评价。看过内容后，点“值得推荐”或“不太合适”，也可以分别评价匹配、质量和新鲜度。';
  $('#evaluation-sources').replaceChildren();for(const source of report?.bySource??[]){const row=el('div',undefined,'evaluation-source');row.append(el('span',source.source),el('span',source.evaluated+' 条反馈 · '+source.more+' 条值得推荐'+(source.quality.average===null?'':' · 质量 '+source.quality.average+'/5')));$('#evaluation-sources').append(row);}
  $('#evaluation-reasons').replaceChildren();for(const [code,count] of Object.entries(report?.reasons??{}))$('#evaluation-reasons').append(el('span',(REASONS[code]??code)+' · '+count,'badge'));
  renderFeedbackLearning();renderWeeklyEvaluation();
}
function renderFeedbackLearning(){
  const box=$('#feedback-learning');box.replaceChildren();const rules=state.preferenceRules??[];if(rules.length){const node=el('div',undefined,'learning-entry');node.append(el('h4','正在使用的偏好规则'));for(const entry of rules)node.append(el('p',(entry.scope==='all'?'全部主题':entry.scope)+'：'+entry.effect));box.append(node);}
  const events=[...(state.feedbackEffects??[])].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,5);for(const event of events){const node=el('div',undefined,'learning-entry');const feedback=[...state.feedback].reverse().find(item=>item.id===event.id&&item.createdAt===event.createdAt);node.append(el('h4',feedback?.title??'这次反馈'),el('small',dateLabel(event.createdAt)+' · 已保存，后续生成参考'));for(const effect of event.effects??[])node.append(el('p',effect));if(!event.effects?.length)node.append(el('p','记录你的主动评价，不推断新的长期兴趣。'));box.append(node);}
  if(!rules.length&&!events.length)box.append(empty('等待你的第一条反馈','打开任意推荐的反馈表单，可以先预览它会怎样影响后续推荐。'));
}
function renderWeeklyEvaluation(){
  const report=state.weeklyEvaluation,summary=$('#weekly-summary'),details=$('#weekly-breakdown');summary.replaceChildren();details.replaceChildren();if(!report){$('#weekly-compare').textContent='推荐记录将随下一次完整同步准备好；暂不推断推荐效果。';return;}
  const pct=value=>value===null||value===undefined?'未知':Math.round(value*100)+'%';
  for(const [name,period] of [['近7天',report.current],['前7天',report.previous]]){const panel=el('div',undefined,'weekly-period');panel.append(el('h4',name),el('p',period.start+' — '+period.end),el('strong',period.recommended+' 条推荐 · '+period.days+' 天有记录'),el('p','已反馈 '+period.evaluated+'/'+period.recommended+' · 覆盖 '+pct(period.coverage)),el('p','明确好坏 '+period.judged+' 条 · 满意 '+period.positive+'/'+period.judged+(period.sufficient?' · '+pct(period.satisfaction):' · 样本不足，暂不判断')),el('p','质量 '+(period.quality.average??'未知')+'/5（'+period.quality.count+'条评分） · 新鲜度 '+(period.novelty.average??'未知')+'/5（'+period.novelty.count+'条评分）'));summary.append(panel);}
  $('#weekly-compare').textContent=report.comparison.note+(report.comparison.comparable?' 满意比例变化 '+(report.comparison.satisfactionDelta>=0?'+':'')+Math.round(report.comparison.satisfactionDelta*100)+' 个百分点。':'');
  const current=report.current;const issue=el('div',undefined,'weekly-period');issue.append(el('h4','重复、广告、匹配与深度'));for(const [key,title] of [['repetitive','重复'],['ad_heavy','广告重'],['off_topic','主题不合适'],['too_narrow','范围过窄'],['too_shallow','太浅'],['too_hard','太难']])issue.append(el('p',title+'：'+(current.reasons[key]??0)+' / '+current.evaluated+' 条已反馈'));issue.append(el('p',report.definitions.issues));details.append(issue);
  for(const [field,title] of [['byTopic','按主题'],['bySource','按来源'],['byLevel','按内容深度'],['byTechnicalDomain','按技术方向']]){const panel=el('details',undefined,'panel-details weekly-table');panel.append(el('summary',title+' · 近7天'));for(const group of current[field]??[]){const row=el('div',undefined,'weekly-row');const name=field==='byLevel'?(CONTENT_LEVELS[group.name]??'未知深度'):field==='byTechnicalDomain'?(DOMAINS[group.name]??'非技术内容'):group.name;row.append(el('strong',name),el('span','推荐 '+group.recommended+' · 已反馈 '+group.evaluated),el('span','质量 '+(group.quality.average??'未知')+'（'+group.quality.count+'份）'),el('span',group.sufficient?'满意 '+pct(group.satisfaction):'满意 '+group.positive+'/'+group.judged+' · 样本不足'));panel.append(row);}details.append(panel);}
  const gems=el('div',undefined,'weekly-period');gems.append(el('h4','低热度内容有没有带来价值'),el('p','推荐 '+current.lowPopularity.recommended+' 条 · 已反馈 '+current.lowPopularity.evaluated+' 条 · 值得推荐 '+current.lowPopularity.positive+'/'+current.lowPopularity.judged),el('p',current.lowPopularity.sufficient?'已评价样本满意比例 '+pct(current.lowPopularity.satisfaction):'真实评价不足，暂不判断低热度内容是否更有价值。'),el('p','有平台热度快照 '+current.lowPopularity.known+' 条，其余未知。'),el('p',report.definitions.lowPopularity));details.append(gems);
  const diversity=el('div',undefined,'weekly-period');diversity.append(el('h4','推荐范围是否过窄'),el('p',current.diversity.sources+' 个来源 · '+current.diversity.topics+' 个主题 · 最大来源占比 '+pct(current.diversity.largestSourceShare)+' · 最大主题占比 '+pct(current.diversity.largestTopicShare)),el('p','这是推荐分布，不是你的兴趣命中率。'));details.append(diversity);
  const definitions=el('details',undefined,'panel-details');definitions.append(el('summary','统计口径'));for(const key of ['cohort','coverage','satisfaction'])definitions.append(el('p',report.definitions[key],'section-note'));details.append(definitions);
}
function renderSources(){
  const list=$('#source-list');list.replaceChildren();const observed=state.digest?.sources??[];
  const sources=[...(state.sourceCatalog??[]).map(item=>({...item,...observed.find(source=>source.name===item.name)})),...observed.filter(item=>['B站','小红书'].includes(item.name))];
  for(const source of sources){const node=el('div',undefined,'source'+(source.status==='failed'?' failed':''));const heading=el('h3');heading.append(source.url?link(source.url,source.name+' ↗'):document.createTextNode(source.name));node.append(heading,el('small',source.group??(['B站','小红书'].includes(source.name)?'你的平台内容':'广阔视野')));const status=source.cached?'使用短期缓存':source.fallbackUsed?'已切换备用入口':source.status==='ok'?source.count+' 条候选':source.status==='failed'?'本轮暂不可用':'等待本轮采集';node.append(el('div',status,'source-state'));if(source.error)node.append(el('p',source.error));if(source.cached&&source.checkedAt)node.append(el('p','缓存于 '+dateLabel(source.checkedAt)));list.append(node);}
  $('#section-status').replaceChildren();for(const section of state.digest?.sections??[])$('#section-status').append(el('p',({articles:'文章与消息',xiaohongshu:'小红书图文',bilibili:'B站视频'}[section.key])+' '+section.actual+'/'+section.target+' · '+section.reason));
  $('#discovery-plan').replaceChildren();for(const task of state.discovery?.tasks??[])$('#discovery-plan').append(el('p',task.root+' → '+task.query+' · '+({core:'熟悉主题',adjacent:'邻近探索',recent:'新作探索',gem:'细分主题新作',creator:'作者新作'}[task.lane]??'探索')));for(const batch of state.digest?.batches??[])$('#discovery-plan').append(el('p','阅读批次 '+(batch.index+1)+' · '+batch.count+' 篇 · '+(batch.status==='ok'?'完成':batch.error)));
  $('#reading-failures').replaceChildren();for(const item of state.digest?.reading?.failures??[])$('#reading-failures').append(el('p',item.title+'：'+item.reason));for(const item of state.digest?.articleBalance?.translationFailures??[])$('#reading-failures').append(el('p',item.title+'：译文未准备完成，暂缓推荐。'+item.error));
  $('#manual-list').replaceChildren();for(const item of state.manual??[]){const row=el('div',undefined,'manual-row');row.append(link(item.url,item.title),el('span',item.source));$('#manual-list').append(row);}
}
function render(){
  renderStatus();if(document.querySelector('.feedback-detail,.calibration-form[data-dirty="true"]'))return;
  const keys={cards:JSON.stringify([state.digest?.generatedAt,state.digest?.items.map(item=>item.id),state.feedback,state.editorialBalance]),interests:JSON.stringify([state.preferences,state.calibration,state.hypotheses,state.library?.observedAt]),evaluation:JSON.stringify([state.evaluation,state.weeklyEvaluation,state.feedbackEffects,state.preferenceRules]),sources:JSON.stringify([state.digest?.generatedAt,state.discovery,state.sourceCatalog,state.manual])};
  for(const [key,draw] of [['cards',renderRecommendations],['interests',renderInterests],['evaluation',renderEvaluation],['sources',renderSources]])if(rendered[key]!==keys[key]){draw();rendered[key]=keys[key];}
}
async function load(){const response=await fetch('/api/state');if(response.status===401){location.reload();return;}if(!response.ok)throw new Error('暂时无法连接阅读服务，请稍后再试');state=await response.json();state.feedbackPreviewAvailable=state.feedbackPreviewAvailable===true||response.headers.get('X-Zhijian-Feedback-Preview')==='1';render();}
async function generate(force){try{await post('generate',{force});await load();}catch(error){toast(error.message);}}
$('#generate').addEventListener('click',()=>generate(false));$('#refresh').addEventListener('click',()=>generate(true));
document.querySelectorAll('[data-filter]').forEach(button=>button.addEventListener('click',()=>{selectedFilter=button.dataset.filter;applyFilter();}));
for(const [prefix,api] of [['bilibili','bilibili'],['xhs','xiaohongshu']]){
  $('#'+prefix+'-login').addEventListener('click',async()=>{const button=$('#'+prefix+'-login');button.disabled=true;$('#'+prefix+'-status').textContent='正在准备扫码连接…';try{await post(api+'/login',{});await load();}catch(error){toast(error.message);button.disabled=false;}});
  $('#'+prefix+'-check').addEventListener('click',async()=>{const button=$('#'+prefix+'-check');button.disabled=true;try{const result=await post(api+'/check',{});toast(result.message);await load();}catch(error){toast(error.message);button.disabled=false;}});
}
$('#schedule').addEventListener('change',async event=>{try{await post('schedule',{enabled:event.target.checked});toast(event.target.checked?'每3天21:00更新，需保持服务运行。':'已暂停自动更新。');await load();}catch(error){toast(error.message);await load();}});
$('#interest-form').addEventListener('submit',async event=>{event.preventDefault();const button=event.target.querySelector('button');button.disabled=true;try{await post('interest',{topic:$('#topic').value});$('#topic').value='';toast('已种下一个新兴趣。');await load();}catch(error){toast(error.message);}finally{button.disabled=false;}});
$('#import-form').addEventListener('submit',async event=>{event.preventDefault();const button=event.target.querySelector('button');button.disabled=true;const data=Object.fromEntries(new FormData(event.target));data.topics=data.topics.split(/[,，]/).map(topic=>topic.trim()).filter(Boolean);try{await post('import',data);event.target.reset();toast('已加入候选池，推荐前会读取实际内容。');await load();}catch(error){toast(error.message);}finally{button.disabled=false;}});
const navigation=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting)document.querySelectorAll('.sidebar nav a,.mobile-nav a').forEach(anchor=>anchor.classList.toggle('active',anchor.getAttribute('href')==='#'+entry.target.id));},{rootMargin:'-15% 0px -55% 0px'});for(const id of ['today','interests','evaluation','sources'])navigation.observe($('#'+id));
await load().catch(error=>{const notice=$('#notice');notice.textContent=error.message;notice.className='notice visible error';});
setInterval(()=>{if(state?.generating||state?.loginWindowOpen||state?.xhsLogin?.status==='waiting')void load().catch(()=>{});},3000);
setInterval(()=>{if(state?.remote&&!document.hidden&&!state.generating)void load().catch(()=>{});},30_000);
document.addEventListener('visibilitychange',()=>{if(state?.remote&&!document.hidden)void load().catch(()=>{});});
