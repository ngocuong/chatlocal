import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import {PDFDocument} from '@napi-rs/canvas';

for(const format of ['pdf','docx'])test('Study guide recovers from disabled terminal and downloads '+format,async()=>{
 const cwd=process.cwd(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'guide-'));
 const app=Fastify();
 try{
  process.chdir(dir);
  const {localRoutes}=await import('../dist/api/routes/local.route.js');
  const {extractDocument}=await import('../dist/services/document-files.service.js');
  const pdf=new PDFDocument(),page=pdf.beginPage(500,200);
  page.font='20px Arial';
  page.fillText('Quản trị chuỗi cung ứng',20,60);
  pdf.endPage();
  fs.writeFileSync('slides.pdf',pdf.close());
  const actions=[
   {action:'read',path:'slides.pdf'},
   {action:'terminal',command:'echo unnecessary'},
   {action:'final',content:'Chưa tạo được DOCX vì Terminal đang tắt.'},
   {action:'document',format:'docx',title:'Đề cương',sections:[{heading:'Chương V',paragraphs:['Quản trị chuỗi cung ứng']}]},
   {action:'final',content:'Đã tạo tài liệu.'}
  ];
  const prompts=[];
  app.post('/v1/chat/completions',async req=>{
   prompts.push(JSON.stringify(req.body.messages).normalize('NFC'));
   return {choices:[{message:{content:JSON.stringify(actions.shift()??{action:'final',content:'Dừng'})}}]};
  });
  await app.register(localRoutes,{planner:async()=>({mode:'task',task:'Tạo đề cương',outputFormat:format,allowedTools:['read','terminal','document']})});
  const headers={host:'localhost:3040',origin:'http://localhost:3040'};
  const post=(url,payload)=>app.inject({method:'POST',url,headers,payload});
  const {workspace}=(await post('/local-folder',{folder:dir})).json();
  const r=await post('/local-agent',{mode:'work',chat:'guide',workspace,messages:[{role:'user',content:'Tổng hợp PDF thành đề cương ôn thi dạng '+format}]});
  assert.equal(r.statusCode,200,r.body.slice(0,400));
  assert.match(prompts[1],/Quản trị chuỗi cung ứng/);
  assert.match(prompts[2],/built-in document action/);
  assert.match(prompts[3],/No downloadable document was saved/);
  assert.equal(r.json().artifacts.length,1);
  const file=await app.inject({url:r.json().artifacts[0].url,headers});
  assert.equal(file.statusCode,200);
  assert.ok(r.json().artifacts[0].name.endsWith('.'+format));
  if(format==='pdf'){assert.equal(file.headers['content-type'],'application/pdf');assert.equal(file.rawPayload.subarray(0,5).toString(),'%PDF-');}
  assert.match(await extractDocument('guide.'+format,file.rawPayload),/Quản trị chuỗi cung ứng/);
 }finally{
  await app.close();
  process.chdir(cwd);
  fs.rmSync(dir,{recursive:true,force:true});
 }
});
