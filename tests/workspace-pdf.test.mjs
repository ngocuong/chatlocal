import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import {PDFDocument} from '@napi-rs/canvas';

test('Work reads seven workspace PDFs with read alone, including large and paginated files',async()=>{
 const original=process.cwd(),folder=fs.mkdtempSync(path.join(os.tmpdir(),'workspace-pdf-'));
 const app=Fastify();
 try{
  process.chdir(folder);
  const {localRoutes}=await import('../dist/api/routes/local.route.js');
  const commands=[],seen=[];
  for(let i=1;i<=7;i++){
   const name='Bài '+i+'.PDF',pdf=new PDFDocument();
   for(let page=1;page<=(i===7?101:1);page++){
    const ctx=pdf.beginPage(500,200);
    ctx.font='24px Arial';
    ctx.fillText('Kinh tế quốc tế - Lesson '+i+' Page '+page,20,60);
    pdf.endPage();
   }
   const bytes=pdf.close();
   fs.writeFileSync(name,i===1?Buffer.concat([bytes,Buffer.alloc(2100000,32)]):bytes);
   if(i===1)commands.push({action:'read',path:name,length:8});
   commands.push({action:'read',path:name,offset:i===1?8:0});
  }
  app.post('/v1/chat/completions',async req=>{
   const body=JSON.stringify(req.body.messages).normalize('NFC');
   const planner=body.includes('intent and permission planner');
   if(!planner)seen.push(body);
   const command=planner?{mode:'task',task:'Đọc tài liệu',allowedTools:['read'],sourceMessageIndices:[0]}:commands.shift()??{action:'final',content:'Đã đọc.'};
   return {choices:[{message:{content:JSON.stringify(command)}}]};
  });
  await app.register(localRoutes,{memoryRoot:path.join(folder,'.memory')});
  const post=(url,payload)=>app.inject({method:'POST',url,headers:{host:'localhost:3040',origin:'http://localhost:3040'},payload});
  const {workspace}=(await post('/local-folder',{folder})).json();
  const response=await post('/local-agent',{mode:'work',chat:'pdf-test',workspace,messages:[{role:'user',content:'Đọc 7 PDF'}]});
  assert.equal(response.statusCode,200,response.body.slice(0,300));
  const transcript=seen.join('\n');
  assert.ok(transcript.includes('Read next with offset 8'),response.body.slice(0,800));
  for(let i=1;i<=7;i++)assert.ok(transcript.includes('Kinh tế quốc tế - Lesson '+i+' Page 1'),response.body.slice(0,800));
  assert.ok(transcript.includes('Lesson 7 Page 101'));
  assert.ok(!transcript.includes('%PDF-'));
 }finally{
  await app.close();
  process.chdir(original);
  fs.rmSync(folder,{recursive:true,force:true});
 }
});
