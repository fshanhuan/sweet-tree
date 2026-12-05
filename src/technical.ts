import type {Candidate,DigestItem} from './types.ts';
export function validateTechnicalFocus(value:unknown,candidate:Candidate):DigestItem['technicalFocus']|undefined {
  if(!value||typeof value!=='object')return;
  const focus=value as NonNullable<DigestItem['technicalFocus']>;
  if(!['software','ai','hardware','data','imaging','audio'].includes(focus.domain)||!Array.isArray(focus.concepts)||!focus.concepts.length||focus.concepts.length>6||typeof focus.takeaway!=='string'||focus.takeaway.trim().length<12)return;
  const text=candidate.actualContent?.text.toLowerCase()??'';
  if(!focus.concepts.every(concept=>typeof concept==='string'&&concept.trim().length>=2&&concept.length<=100&&text.includes(concept.toLowerCase())))return;
  return {domain:focus.domain,concepts:focus.concepts,takeaway:focus.takeaway.slice(0,500)};
}
export const isTechnical=(item:DigestItem)=>item.contentCategory==='technical'&&Boolean(item.technicalFocus);
