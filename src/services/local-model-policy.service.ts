import {codexModelSlug} from './codex-completion.service.js';
import {OpenAIBackendAPI} from './openai-backend.service.js';
import {accountService} from './account.service.js';

export function isWorkQuotaModel(id:string){return !!codexModelSlug(id)||/-wm$/i.test(id)||/codex/i.test(id);}
export const blockedModelMessage='Chatlocal chỉ dùng model ChatGPT có trên gói Free. Hãy tải lại trang để cập nhật lựa chọn.';
export const defaultChatModel='gpt-6-mini';
export const isChatCandidate=(id:unknown)=>id===defaultChatModel||id==='gpt-6-t-mini';
type Model={id:string;title?:string};
export function freeModels(available:Model[],anonymous:Model[],freeAccount:boolean){
 const publicIds=new Set(anonymous.map(m=>m.id));
 return available.filter(m=>isChatCandidate(m.id)&&(freeAccount||publicIds.has(m.id)||/\bLuna\b/i.test(m.title??'')))
  .map(m=>({id:m.id,backend:'chatgpt',label:m.id===defaultChatModel?'GPT-6 Mini':'GPT-6 Mini · Suy nghĩ'}))
  .sort((a,b)=>a.id.localeCompare(b.id));
}
export async function discoverFreeModels(){
 let account=await accountService.chatAccount();
 if(!account)throw Error('Chưa có tài khoản.');
 const retry=accountService.accountRetry();
 let available:Model[];
 while(true){
  try{available=await new OpenAIBackendAPI(account.access_token,account.proxy).listModels(true);break}
  catch(err){
   if(![401,429].includes((err as {statusCode?:number}).statusCode??0))throw err;
   const next=await retry(account.access_token,err);
   if(!next)throw err;
   account=next;
  }
 }
 const free=account.type==='free';
 const anonymous=free||available.every(m=>!isChatCandidate(m.id)||/\bLuna\b/i.test(m.title??''))?[]:
  await new OpenAIBackendAPI('',account.proxy).listModels(true).catch(()=>[]);
 return freeModels(available,anonymous,free);
}
