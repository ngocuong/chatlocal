import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import Fastify from 'fastify';
import { ApiModelStore } from '../dist/services/api-models.service.js';
import { localRoutes } from '../dist/api/routes/local.route.js';

const headers = {host:'localhost:3040', origin:'http://localhost:3040'};
const sample = {baseUrl:'https://example.test/v1/chat/completions/', model:'example/model-1', apiKey:'fixture-only-key'};
const messages = [{role:'user',content:'Xin chào',workspace:'private-local-id',attachments:[{name:'private-note'}]}];
const answer = content => ({choices:[{message:{content}}]});

async function setup(t, options={}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'api-models-'));
  const app = Fastify(), chatCalls = [];
  const apiModels = new ApiModelStore(dir);
  app.post('/v1/chat/completions', async req => {
    chatCalls.push(req.body);
    return answer('ChatGPT');
  });
  await app.register(localRoutes, {
    apiModels, memoryRoot:path.join(dir,'memory'), marketData:async()=>null,
    discoverModels:async()=>[{id:'gpt-6-mini',backend:'chatgpt',label:'GPT-6 Mini'}], ...options
  });
  t.after(async()=>{ await app.close(); fs.rmSync(dir,{recursive:true,force:true}); });
  const send = (url,payload) => app.inject({url,method:payload?'POST':'GET',headers,payload});
  return {app,dir,chatCalls,apiModels,send};
}

test('API settings persist privately, require a local origin, and do not reuse keys on changed URLs', async t=>{
  const {app,dir,send} = await setup(t);
  const save = payload => send('/local-api-models',payload);
  const blocked = await app.inject({url:'/local-api-models',method:'POST',headers:{...headers,origin:'https://elsewhere.test'},payload:sample});
  assert.equal(blocked.statusCode,403);
  for(const baseUrl of ['http://remote.test','file:///tmp','https://a:b@example.test','https://example.test?token=x','https://example.test/#secret']){
    assert.equal((await save({...sample,baseUrl})).statusCode,400);
  }
  assert.equal((await save({...sample,apiKey:''})).statusCode,400);
  const created = await save(sample);
  assert.equal(created.statusCode,200);
  const {model} = created.json();
  assert.match(model.id,/^api:/);
  assert.equal(model.baseUrl,'https://example.test/v1');
  assert.ok(!created.body.includes(sample.apiKey));
  assert.equal(fs.statSync(path.join(dir,'.env.api-models.json')).mode & 0o777,0o600);
  assert.deepEqual(new ApiModelStore(dir).list(),[model]);
  assert.equal((await save(sample)).statusCode,409);
  const catalog = await send('/local-models');
  assert.deepEqual(catalog.json().models.map(m=>m.backend),['chatgpt','api']);
  assert.ok(!catalog.body.includes(sample.apiKey));
  assert.equal(catalog.headers['cache-control'],'no-store');
  assert.equal((await save({...model,apiKey:'',baseUrl:'https://other.test/v1'})).statusCode,400);
  assert.equal((await save({...model,apiKey:''})).json().model.id,model.id);
  const updated = (await save({...model,baseUrl:'http://127.0.0.1:11434/v1/',apiKey:'local-fixture'})).json().model;
  assert.notEqual(updated.id,model.id);
  assert.equal((await send('/local-agent',{model:model.id,messages})).json().error.code,'model_disabled');
  assert.equal((await send('/local-api-models/remove',{id:updated.id})).statusCode,200);
  assert.deepEqual(new ApiModelStore(dir).list(),[]);
  assert.equal((await send('/local-agent',{model:updated.id,messages})).statusCode,400);
});

test('chat switches between providers and sends only API credentials and chat-completions fields', async t=>{
  const {apiModels,send,chatCalls} = await setup(t);
  const first = apiModels.save(sample);
  const second = apiModels.save({...sample,baseUrl:'https://second.test/openai/v1',apiKey:'another-fixture'});
  const requests = [];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    requests.push({url,options,body:JSON.parse(options.body)});
    return Response.json(answer('Chào bạn'));
  });
  for (const id of [first.id,'gpt-6-mini',second.id]) {
    const result = await send('/local-agent',{model:id,messages,baseUrl:'https://untrusted.test'});
    assert.equal(result.json().choices[0].message.content,id==='gpt-6-mini'?'ChatGPT':'Chào bạn');
  }
  assert.deepEqual(chatCalls.map(c=>c.model),['gpt-6-mini']);
  assert.deepEqual(requests.map(r=>r.url),['https://example.test/v1/chat/completions','https://second.test/openai/v1/chat/completions']);
  assert.deepEqual(requests.map(r=>r.options.headers.Authorization),['Bearer '+sample.apiKey,'Bearer another-fixture']);
  for (const {options,body} of requests) {
    assert.equal(options.redirect,'error');
    assert.equal(body.model,sample.model);
    assert.equal(body.stream,false);
    assert.deepEqual(Object.keys(body.messages[0]).sort(),['content','role']);
    assert.match(body.messages[0].content,/Xin chào/);
    assert.doesNotMatch(options.body,/private-local-id|private-note|fixture-only-key/);
  }
});

test('API work planning and execution do not require a ChatGPT account', async t=>{
  let discovery = 0;
  const {apiModels,send,chatCalls} = await setup(t,{discoverModels:async()=>{discovery++;throw Error('offline')}});
  const {id} = apiModels.save(sample);
  assert.deepEqual((await send('/local-models?source=api')).json().models.map(m=>m.id),[id]);
  assert.equal(discovery,0);
  const replies = [{mode:'task',task:'Xin chào',allowedTools:[]},{action:'final',content:'Xong rồi'}];
  const calls = [];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    calls.push(JSON.parse(options.body).model);
    return Response.json(answer(JSON.stringify(replies.shift())));
  });
  const result = await send('/local-agent',{model:id,mode:'work',chat:'example',messages});
  assert.equal(result.statusCode,200,result.body);
  assert.match(result.json().choices[0].message.content,/Xong rồi/);
  assert.deepEqual(calls,[sample.model,sample.model]);
  assert.equal(discovery,0);
  assert.equal(chatCalls.length,0);
  assert.deepEqual((await send('/local-models')).json().models.map(m=>m.id),[id]);
});

test('errors never include the provider response or fall back to ChatGPT', async t=>{
  const {apiModels,send,chatCalls} = await setup(t);
  const {id} = apiModels.save(sample);
  const statuses = [401,429,500,200];
  t.mock.method(globalThis,'fetch',async()=>new Response(sample.apiKey,{status:statuses.shift()}));
  for (const expected of [401,429,502,502]) {
    const response = await send('/local-agent',{model:id,messages});
    assert.equal(response.statusCode,expected);
    assert.ok(!response.body.includes(sample.apiKey));
  }
  assert.equal(chatCalls.length,0);
});

test('timeout aborts the outstanding API request', async t=>{
  const {apiModels,send} = await setup(t,{agentTimeoutMs:40});
  let signal;
  t.mock.method(globalThis,'fetch',async(_,opts)=>new Promise((_,reject)=>{
    signal=opts.signal;signal.addEventListener('abort',()=>reject(signal.reason));
  }));
  const result = await send('/local-agent',{model:apiModels.save(sample).id,messages});
  assert.equal(result.statusCode,504);
  assert.ok(signal.aborted);
});

test('rename, reopen and reuse a saved key only at the exact same endpoint', async t=>{
  const {apiModels,dir,send} = await setup(t);
  const save = body => send('/local-api-models',body);
  const initial = apiModels.save(sample);
  const renamed = await save({id:initial.id,baseUrl:initial.baseUrl+'/',model:'example/renamed'});
  assert.equal(renamed.statusCode,200);
  const saved = renamed.json().model;
  const reopened = new ApiModelStore(dir);
  assert.equal(reopened.get(saved.id).apiKey,sample.apiKey);
  assert.equal(reopened.list().length,1);
  const fromSaved = {reuseKeyFrom:saved.id,baseUrl:sample.baseUrl,model:'example/second'};
  for(const baseUrl of ['https://other.example.test/v1','https://example.test/other','https://example.test:8443/v1']){
    assert.equal((await save({...fromSaved,baseUrl})).statusCode,400);
  }
  assert.equal((await save({...fromSaved,apiKey:'another-fixture'})).statusCode,400);
  assert.equal((await save({...fromSaved,reuseKeyFrom:'api:stale'})).statusCode,404);
  const second = await save(fromSaved);
  assert.equal(second.statusCode,200);
  assert.ok(!second.body.includes(sample.apiKey));
  assert.equal(reopened.list().length,2);
  const newId = second.json().model.id;
  assert.notEqual(saved.id,newId);
  assert.equal((await save({...saved,apiKey:'replacement-fixture'})).statusCode,200);
  assert.equal(reopened.get(saved.id).apiKey,'replacement-fixture');
  assert.equal(reopened.get(newId).apiKey,sample.apiKey);
  await send('/local-api-models/remove',{id:saved.id});
  assert.equal(reopened.get(newId).apiKey,sample.apiKey);
  const auth = [];
  t.mock.method(globalThis,'fetch',async(_,opts)=>{
    auth.push(opts.headers.Authorization);
    return Response.json(answer('OK'));
  });
  assert.equal((await send('/local-agent',{model:newId,messages})).statusCode,200);
  assert.deepEqual(auth,['Bearer '+sample.apiKey]);
});

test('529 shows overload guidance, preserves the saved credential and does not auto-retry',async t=>{
  const {apiModels,dir,send,chatCalls} = await setup(t);
  const entry = apiModels.save(sample);
  const fetch = t.mock.method(globalThis,'fetch',async()=>new Response(sample.apiKey,{status:529}));
  const result = await send('/local-agent',{model:entry.id,messages});
  assert.equal(result.statusCode,503);
  assert.match(result.json().error.message,/quá tải.*529/);
  assert.doesNotMatch(result.body,/Base URL|fixture-only-key/);
  assert.equal(fetch.mock.callCount(),1);
  assert.equal(chatCalls.length,0);
  assert.equal(new ApiModelStore(dir).get(entry.id).apiKey,sample.apiKey);
});
