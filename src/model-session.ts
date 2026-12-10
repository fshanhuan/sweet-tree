import {createAgentSession,createExtensionRuntime,ModelRuntime,SessionManager,SettingsManager,type ResourceLoader} from '@earendil-works/pi-coding-agent';
export async function createIsolatedSession(root:string,systemPrompt:string) {
  const key=process.env.DEEPSEEK_API_KEY;if(!key)throw new Error('请先设置 DEEPSEEK_API_KEY');
  const runtime=await ModelRuntime.create({authPath:`${root}/.runtime/auth.json`,modelsPath:`${root}/.runtime/models.json`});
  await runtime.setRuntimeApiKey('deepseek',key);const model=runtime.getModel('deepseek',process.env.DEEPSEEK_MODEL||'deepseek-flash');if(!model)throw new Error('Pi中未找到当前DeepSeek模型');
  const resourceLoader:ResourceLoader={getExtensions:()=>({extensions:[],errors:[],runtime:createExtensionRuntime()}),getSkills:()=>({skills:[],diagnostics:[]}),getPrompts:()=>({prompts:[],diagnostics:[]}),getThemes:()=>({themes:[],diagnostics:[]}),getAgentsFiles:()=>({agentsFiles:[]}),getSystemPrompt:()=>systemPrompt,getSystemPromptSource:()=>undefined,getAppendSystemPrompt:()=>[],getAppendSystemPromptSources:()=>[],extendResources:()=>{},reload:async()=>{}};
  const result=await createAgentSession({cwd:root,agentDir:`${root}/.runtime`,model,modelRuntime:runtime,thinkingLevel:'low',resourceLoader,sessionManager:SessionManager.inMemory(root),settingsManager:SettingsManager.inMemory({compaction:{enabled:false},retry:{enabled:true,maxRetries:1}}),tools:[]});
  return {...result,model};
}
