import {readdir} from 'node:fs/promises';
import {readJson} from './store.ts';
import {deliveryOf,mergeDeliveries} from './evaluation.ts';
import type {Digest,History} from './types.ts';
export async function deliveryHistory(root:string,history:History){
  const entries=[...(history.deliveries??[])];const files=await readdir(`${root}/output`).catch(()=>[]);
  for(const file of files.filter(name=>/^\d{4}-\d{2}-\d{2}\.json$/.test(name))){const digest=await readJson<Digest>(`${root}/output/${file}`);entries.push(deliveryOf(digest));}
  return mergeDeliveries(entries);
}
