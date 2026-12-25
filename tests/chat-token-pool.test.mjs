import assert from 'node:assert/strict';
import Fastify from 'fastify';
process.env.STORAGE_BACKEND='memory';
const {accountService:pool}=await import('../dist/services/account.service.js');
const {OpenAIBackendAPI:API}=await import('../dist/services/openai-backend.service.js');
const {handleChatCompletion:chat,handleChatCompletionStream:stream}=await import('../dist/protocol/chat-completion.protocol.js');
const {localRoutes}=await import('../dist/api/routes/local.route.js');
const app=Fastify();
API.prototype.getUserInfo=async()=>({});
await app.register(localRoutes);
const call=(url,payload)=>app.inject({url,method:payload?'POST':'GET',headers:{host:'localhost:3040',origin:'http://localhost:3040'},payload});
const tokens=['first','second','third'].map(n=>'eyJ0.e30.'+n);
const [a,b,c]=tokens;
try{
 for(const token of [...tokens,a])assert.equal((await call('/local-token',{token})).statusCode,200);
 const status=await call('/local-token-status');
 assert.equal(status.json().accounts.length,3);
 assert.ok(!status.body.includes('eyJ0'));
 const req={messages:[{role:'user',content:'test'}]};
 let calls=[];
 API.prototype.streamConversation=async function*(){
  calls.push(this.accessToken);
  if(this.accessToken===a)throw Object.assign(Error('limit'),{statusCode:429,retryAfter:'120'});
  if(this.accessToken===b)yield JSON.stringify({error:'limit',error_code:'usage_limit'});
  else yield JSON.stringify({message:{author:{role:'assistant'},content:'ok'}});
 };
 assert.equal((await chat(req)).choices[0].message.content,'ok');
 assert.deepEqual(calls,tokens);
 pool.reloadAccounts();
 assert.equal((await pool.getAvailableAccount()).access_token,c);
 assert.ok(Math.abs(Date.parse(pool.listAccounts()[0].restore_at)-Date.now()-120000)<5000);
 pool.updateAccount(a,{restore_at:new Date(0).toISOString()});
 calls=[];
 for await(const chunk of stream(req)){}
 assert.deepEqual(calls,[a,c]);
 calls=[];
 await assert.rejects(chat(req,a),e=>e.statusCode===429);
 assert.deepEqual(calls,[a]);
 assert.equal((await call('/local-token-remove',{id:status.json().accounts[2].id})).statusCode,200);
 await assert.rejects(chat(req),e=>e.statusCode===429);
 assert.equal(pool.listAccounts().length,2);
 for(const token of tokens)pool.addAccounts([{access_token:token,status:'normal'}]);
 calls=[];
 API.prototype.streamConversation=async function*(){
  calls.push(this.accessToken);
  if(this.accessToken!==c)throw Error('HTTP 401');
  yield JSON.stringify({message:{author:{role:'assistant'},content:'ok'}});
  yield JSON.stringify({error:'limit',error_code:'usage_limit'});
 };
 await assert.rejects(async()=>{for await(const chunk of stream(req)){}},e=>e.statusCode===429);
 assert.deepEqual(calls,tokens);
 assert.deepEqual(pool.listAccounts().map(x=>x.status),['error','error','limited']);
 for(const token of tokens)pool.addAccounts([{access_token:token,status:'normal'}]);
 const {discoverFreeModels}=await import('../dist/services/local-model-policy.service.js');
 API.prototype.listModels=async function(){
  if(this.accessToken===a)throw Object.assign(Error('limited'),{statusCode:429});
  return [{id:'gpt-6-mini'}];
 };
 assert.equal((await discoverFreeModels())[0].id,'gpt-6-mini');
 assert.equal((await pool.getAvailableAccount()).access_token,b);
 console.log('PASS token pool, retry, SSE, cooldown, reload, duplicate, explicit session, removal');
}finally{await app.close()}
