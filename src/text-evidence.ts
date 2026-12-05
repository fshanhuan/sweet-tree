export function normalizeEvidence(text:string,transcript=false):string {
  const content=transcript?text.replace(/\[\d{2}:\d{2}:\d{2}(?:\.\d+)?\s*-->\s*\d{2}:\d{2}:\d{2}(?:\.\d+)?\]/g,' '):text;
  return content.replace(/\s+/g,' ').trim();
}
export function evidencePassages(text:string,transcript=false):string[] {
  const normalized=normalizeEvidence(text,transcript);
  const pieces=[...new Intl.Segmenter('zh',{granularity:'sentence'}).segment(normalized)].flatMap(part=>part.segment.match(/[\s\S]{1,180}/gu)??[]).map(part=>part.trim()).filter(part=>part.length>=12);
  return pieces.length<=20?pieces:Array.from({length:20},(_,index)=>pieces[Math.round(index*(pieces.length-1)/19)]);
}
export function referenceQuotes(value:unknown,text:string,transcript=false):string[] {
  if(!Array.isArray(value))return [];
  const passages=evidencePassages(text,transcript);return value.filter(index=>Number.isInteger(index)&&index>=0&&index<passages.length).slice(0,2).map(index=>passages[index]);
}
