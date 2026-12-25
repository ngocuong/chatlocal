import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {PdfProgress} from '../dist/services/pdf-progress.service.js';
import {WorkMemoryStore} from '../dist/services/work-memory.service.js';

test('PDF cache survives restart, tracks gaps, invalidates only changed files and isolates chat, repo and goal',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pdf-state-'));
 t.after(()=>fs.rmSync(root,{force:true,recursive:true}));
 const repo=path.join(root,'repo'),memory=path.join(root,'state');
 fs.mkdirSync(repo);
 const full=name=>path.join(repo,name);
 const store=new WorkMemoryStore(memory);
 let state=store.begin('chat',repo,'guide','guide','guide'),calls=0;
 const extract=async(name,bytes)=>{calls++;return bytes.toString()};
 const restart=()=>new PdfProgress(state,memory,extract);
 let cache=restart();
 async function read(name,start,size){
  const f=full(name),pdf=await cache.open(f,fs.statSync(f));
  cache.record(f,start,size);
  store.record(state,'read',name,'range',{full:f,relative:name,pdf});
  return pdf.text;
 }
 fs.writeFileSync(full('a.pdf'),'abcdefghijk');
 fs.writeFileSync(full('b.pdf'),'SECOND');
 await read('a.pdf',6,5);await read('a.pdf',0,3);await read('b.pdf',0,12);
 state=new WorkMemoryStore(memory).begin('chat',repo,'','','continue',true);
 cache=restart();cache.restore(full);
 assert.equal(cache.resumeOffset(full('a.pdf')),3);
 assert.deepEqual(cache.unread(full('a.pdf'),0,100),{start:3,length:3});
 assert.equal(cache.resumeOffset(full('b.pdf')),6);
 assert.match(cache.context(),/SECOND/);
 assert.equal(await read('a.pdf',3,3),'abcdefghijk');
 assert.equal(cache.resumeOffset(full('a.pdf')),11);
 assert.equal(calls,2);
 fs.writeFileSync(full('b.pdf'),'NEW PDF');
 cache=restart();cache.restore(full);
 assert.doesNotMatch(cache.context(),/SECOND/);
 assert.equal(cache.resumeOffset(full('a.pdf')),11);
 assert.equal(await read('b.pdf',0,2),'NEW PDF');
 assert.equal(cache.resumeOffset(full('b.pdf')),2);
 assert.equal(calls,3);
 state=store.begin('chat',repo,'different','','new',false);
 cache=restart();await read('a.pdf',0,2);
 assert.equal(cache.resumeOffset(full('a.pdf')),2);
 assert.equal(calls,3);
 for(const [chat,workspace] of [['other',repo],['chat',root]]){
  state=store.begin(chat,workspace,'','','');
  cache=restart();await read('a.pdf',0,2);
 }
 assert.equal(calls,5);
});

test('resumed controller continues the saved offset, skips complete files and allows targeted lookup',async()=>{
 const cwd=process.cwd(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'resume-guide-'));
 let app;
 try{
  process.chdir(dir);
  const {localRoutes}=await import('../dist/api/routes/local.route.js');
  const {PDFDocument}=await import('@napi-rs/canvas');
  const Fastify=(await import('fastify')).default;
  const pdf=new PDFDocument(),page=pdf.beginPage(500,200);
  page.font='20px Arial';page.fillText('International trade',20,60);pdf.endPage();
  fs.writeFileSync('input.pdf',pdf.close());
  const headers={host:'localhost:3040',origin:'http://localhost:3040'};
  const post=(url,payload)=>app.inject({method:'POST',url,headers,payload});
  const read={action:'read',path:'input.pdf',offset:0};
  let workspace;
  for(const resumeTask of [false,true]){
   const prompts=[],actions=resumeTask?[read,read,{...read,revisit:true,length:6}]:[{...read,length:8}];
   app=Fastify();
   app.post('/v1/chat/completions',async req=>{
    prompts.push(req.body.messages[0].content);
    return {choices:[{message:{content:JSON.stringify(actions.shift()??{action:'final',content:'Done'})}}]};
   });
   await app.register(localRoutes,{memoryRoot:path.join(dir,'.state'),planner:async()=>({mode:'task',task:'guide',allowedTools:['read'],resumeTask})});
   workspace??=(await post('/local-folder',{folder:dir})).json().workspace;
   const r=await post('/local-agent',{mode:'work',chat:'a',workspace,messages:[{role:'user',content:resumeTask?'Tiếp tục':'Đọc PDF'}]});
   assert.equal(r.statusCode,200,r.body.slice(0,300));
   if(resumeTask){
    assert.match(prompts[0],/nextOffset.{1,4}:8/);
    assert.match(r.json().journal[0],/ký tự 8–/);
    assert.match(prompts[2],/PDF already complete/);
    assert.match(r.json().journal.at(-1),/ký tự 0–6/);
   }
   await app.close();
  }
 }finally{
  await app?.close();process.chdir(cwd);fs.rmSync(dir,{recursive:true,force:true});
 }
});
