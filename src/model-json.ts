export function parseModelJson(output:string):unknown {
  const text=output.trim();
  try{return JSON.parse(text);}catch{}
  const fenced=/```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  if(fenced)try{return JSON.parse(fenced[1].trim());}catch{}
  const first=text.indexOf('{'),last=text.lastIndexOf('}');
  if(first>=0&&last>first)try{return JSON.parse(text.slice(first,last+1));}catch{}
  throw new Error('模型未返回有效 JSON');
}
