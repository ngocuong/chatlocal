import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {freeModels,isWorkQuotaModel} from '../dist/services/local-model-policy.service.js';
import {localRoutes} from '../dist/api/routes/local.route.js';
const ids=['auto','gpt-6.1-sol-wm','gpt-6-sol','gpt-5.5-wm','gpt-5-codex','gpt-6-2','gpt-6-2-thinking','gpt-6-instant','gpt-5-5','gpt-6-thinking','gpt-5-6-mini','research','gpt-instant-fallback','gpt-6-mini','gpt-6-t-mini'];
const available=ids.map(id=>({id}));
test('catalog requires a current chat candidate and evidence of Free availability',()=>{
 assert.deepEqual(freeModels(available,[],false),[]);
 assert.deepEqual(freeModels(available,available,false).map(x=>x.id),['gpt-6-mini','gpt-6-t-mini']);
 assert.deepEqual(freeModels([{id:'gpt-6-mini',title:'GPT-6 Luna'}],[],false).map(x=>x.id),['gpt-6-mini']);
 assert.ok(isWorkQuotaModel('gpt-6-luna'));
});
test('both chat and work reject hidden models, including stale paid selections, before inference',async()=>{
 const app=Fastify(),calls=[];
 const headers={host:'localhost:3040',origin:'http://localhost:3040'};
 app.post('/v1/chat/completions',async req=>{calls.push(req.body.model);return {choices:[{message:{content:'ChatGPT response'}}]}});
 await app.register(localRoutes,{discoverModels:async()=>freeModels(available,[{id:'gpt-6-mini'}],false),planner:async()=>{throw Error('Unexpected planner call')},marketData:async()=>null});
 const send=(model,mode)=>app.inject({method:'POST',url:'/local-agent',headers,payload:{mode,model,messages:[{role:'user',content:'hello'}]}});
 try{
  const catalog=await app.inject({method:'GET',url:'/local-models',headers});
  assert.deepEqual(catalog.json().models.map(m=>m.id),['gpt-6-mini']);
  for(const model of ids.filter(x=>!['auto','gpt-6-mini'].includes(x))){
   for(const mode of ['chat','work'])assert.equal((await send(model,mode)).json().error.code,'model_disabled');
  }
  assert.equal(calls.length,0);
  for(const model of ['auto',undefined,'gpt-6-mini'])assert.equal((await send(model,'chat')).statusCode,200);
  assert.deepEqual(calls,Array(3).fill('gpt-6-mini'));
 }finally{await app.close();}
});
