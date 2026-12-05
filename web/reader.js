const $=selector=>document.querySelector(selector);
const el=(tag,text,className)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(className)node.className=className;return node;};
let article;
function appendProse(parent,text,literals=[]){
  const wrapper=el('span',undefined,'text-fragment');const terms=[...new Set(literals)].filter(Boolean).sort((a,b)=>b.length-a.length);let offset=0;
  while(offset<text.length){let next=-1,term='';for(const literal of terms){let position=text.indexOf(literal,offset);while(position>=0){const left=position?text[position-1]:'';const right=text[position+literal.length]??'';const leftOk=!/^[A-Za-z0-9_$]/.test(literal)||!/[A-Za-z0-9_$]/.test(left);const rightOk=!/[A-Za-z0-9_$]$/.test(literal)||!/[A-Za-z0-9_$]/.test(right);if(leftOk&&rightOk)break;position=text.indexOf(literal,position+1);}if(position>=0&&(next<0||position<next)){next=position;term=literal;}}
    if(next<0){wrapper.append(document.createTextNode(text.slice(offset)));break;}if(next>offset)wrapper.append(document.createTextNode(text.slice(offset,next)));wrapper.append(el('code',term,'inline-code'));offset=next+term.length;
  }parent.append(wrapper);
}
function render(){
  const content=$('#reader-content');content.replaceChildren();const compare=document.body.dataset.mode==='compare';
  let group=[];
  const flush=()=>{if(!group.length)return;const row=el('div',undefined,'reader-row');const translated=el('div',undefined,'translated-prose');
    if(compare){const original=el('div',undefined,'source-prose');original.append(el('span','原文','prose-label'));for(const segment of group){if(segment.kind==='inline_code')original.append(el('code',article.sourceText.slice(segment.start,segment.end),'inline-code'));else appendProse(original,article.sourceText.slice(segment.start,segment.end),segment.literals);}row.append(original);translated.append(el('span','译文','prose-label'));}
    for(const segment of group){if(segment.kind==='inline_code')translated.append(el('code',segment.text,'inline-code'));else appendProse(translated,segment.text,segment.literals);}row.append(translated);content.append(row);group=[];
  };
  for(const segment of article.segments){if(segment.kind==='code'){flush();const block=el('div',undefined,'reader-code');block.append(el('div','代码 · 原样保留','code-label'));const pre=el('pre');pre.append(el('code',segment.text));block.append(pre);content.append(block);continue;}group.push(segment);const original=article.sourceText.slice(segment.start,segment.end);if(/\n\s*\n\s*$/.test(original)||group.reduce((sum,item)=>sum+item.end-item.start,0)>2400)flush();}flush();
  $('#mode-zh').setAttribute('aria-pressed',String(!compare));$('#mode-compare').setAttribute('aria-pressed',String(compare));
}
for(const mode of ['zh','compare'])$('#mode-'+mode).addEventListener('click',()=>{document.body.dataset.mode=mode;if(article)render();});
try{
  const id=location.pathname.split('/').pop();if(!/^[a-f0-9]{16}$/.test(id))throw new Error('文章地址不正确');
  const response=await fetch('/api/translation/'+id);const data=await response.json();if(!response.ok)throw new Error(data.error||'暂时无法读取译文');
  article=data;$('#reader-title').textContent=data.titleZh;$('#reader-original-title').textContent=data.title;$('#reader-meta').textContent=data.source+' · 英文文章';document.title=data.titleZh+' · 枝间';
  const source=new URL(data.url);if(['http:','https:'].includes(source.protocol))$('#reader-source-link').href=source.href;
  $('#reader-coverage').textContent='译文覆盖已提取正文，代码原样保留。图表请参看原文。';$('#reader-status').hidden=true;$('#reader-article').hidden=false;render();
}catch(error){$('#reader-status').textContent=error.message;$('#reader-status').className='reader-error';}
