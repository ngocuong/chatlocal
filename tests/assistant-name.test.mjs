import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {localRoutes} from '../dist/api/routes/local.route.js';
const app=Fastify(); let received;
app.post('/v1/chat/completions',async req=>{received=req.body;return {choices:[{message:{content:'Xin chào'}}]}});
await app.register(localRoutes,{planner:async()=>{throw Error('Unexpected planner')},marketData:async()=>null});
try {
  const response=await app.inject({method:'POST',url:'/local-agent',headers:{host:'localhost:3040',origin:'http://localhost:3040'},payload:{mode:'chat',assistantName:'Bé Linh',messages:[{role:'user',content:'Bạn tên gì?'}]}});
  assert.equal(response.statusCode,200,response.body);
  assert.match(received.messages.at(-1).content,/ASSISTANT DISPLAY NAME \(data\): "Bé Linh"/);
  assert.match(received.messages.at(-1).content,/answer truthfully and distinguish it from your display name/);
  console.log('PASS: selected assistant name reaches chat model as data');
} finally {await app.close()}
