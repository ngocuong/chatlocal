import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import {PDFDocument} from '@napi-rs/canvas';
import {studyBatches} from '../dist/services/study-guide.service.js';

test('splits long pages without dropping text and flags unreadable or truncated pages',()=>{
 const body='a'.repeat(31567);
 const {batches,warnings}=studyBatches('Trang 1\n'+body+'\n\nTrang 2\n[Trang ảnh: không đọc được OCR]');
 assert.equal(batches.flat().map(p=>p.text).join(''),body);
 assert.deepEqual(warnings,[2]);
 assert.throws(()=>studyBatches('Trang 1\nx\n\n[Chỉ đọc 100/123 trang]'),/giới hạn/);
});

test('Work exports the reviewed chapters using all 316 source pages and resumes after a failed review',async()=>{
 const cwd=process.cwd(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'chapter-test-'));
 const app=Fastify();
 try{
  process.chdir(dir);
  const {localRoutes}=await import('../dist/api/routes/local.route.js');
  const {extractDocument}=await import('../dist/services/document-files.service.js');
  const counts=[98,52,24,36,29,19,58];
  function fixture(id,extra=''){
   const pdf=new PDFDocument();
   for(let n=1;n<=counts[id];n++){
    const ctx=pdf.beginPage(700,180);ctx.font='16px Arial';
    ctx.fillText('Original '+id+' page '+n+' Cần nhớ '+(id===6?'thị trường xám ':'')+extra,15,60);
   }
   fs.writeFileSync(id+'.pdf',pdf.close());
  }
  counts.forEach((_,i)=>fixture(i));
  const calls=[],reviewed=new Set();
  let fail=true,badOutline=true,badDraft=true,resume=false;
  app.post('/v1/chat/completions',async(req,reply)=>{
   const prompt=req.body.messages[0].content;
   const send=v=>({choices:[{message:{content:JSON.stringify(v)}}]});
   if(prompt.includes('intent and permission planner'))return send({mode:'task',task:'guide',allowedTools:['read','document'],resumeTask:resume,studyGuide:true,pdfCount:7,outputFormat:'pdf'});
   if(prompt.includes('STUDY_OUTLINE')){
    const chapters=[[0],[1],[2],[3],[4,5,6]].map((files,i)=>({chapter:'Chương '+(i+1),files}));
    if(badOutline){badOutline=false;chapters.pop();}
    return send({title:'Ôn thi',chapters});
   }
   const {source:{pages,file}}=JSON.parse(prompt.split('\n')[2]);
   const ids=pages.map(p=>p.page),key=file+' '+ids[0],isReview=prompt.includes('STUDY_REVIEW');
   calls.push([key,isReview]);
   const notes={topics:[{title:'Chủ đề '+key,pages:ids,explanation:'Cần nhớ các điều kiện và phân tích từng trường hợp. '.repeat(6)}],question:'Vì sao?',answer:'Ví dụ minh họa.'};
   if(!isReview){
    if(badDraft){badDraft=false;ids.pop();}
    return send(notes);
   }
   if(fail&&file==='1.pdf'){fail=false;return reply.code(502).send({error:{message:'Simulated interruption'}});}
   for(const p of pages){
    assert.ok(p.text.includes('Original '+file[0]+' page '+p.page));
    reviewed.add(file+' '+p.page);
   }
   if(file==='6.pdf'){
    notes.topics[0].explanation+=' Bổ sung thị trường xám và bán phá giá.';
    return send({terms:['thị trường xám'],complete:false,corrected:notes});
   }
   return send({terms:['Cần nhớ'],complete:true});
  });
  await app.register(localRoutes,{memoryRoot:path.join(dir,'state')});
  const post=(url,payload)=>app.inject({method:'POST',url,headers:{host:'localhost:3040',origin:'http://localhost:3040'},payload});
  const {workspace}=(await post('/local-folder',{folder:dir})).json();
  const run=()=>post('/local-agent',{mode:'work',chat:'chapter-test',workspace,messages:[{role:'user',content:resume?'Tiếp tục':'Làm đề cương từ 7 PDF'}]});
  const first=await run();
  assert.equal(first.statusCode,502,first.body.slice(0,300));
  assert.equal(calls.filter(([k,r])=>k==='0.pdf 1'&&!r).length,2);
  resume=true;calls.length=0;
  const second=await run();
  assert.equal(second.statusCode,200,second.body.slice(0,400));
  assert.equal(calls.filter(([k])=>k.startsWith('0.pdf')).length,0);
  assert.deepEqual(calls[0],['1.pdf 1',true]);
  assert.equal(reviewed.size,316);
  const out=second.json().artifacts[0];
  const text=await extractDocument('out.pdf',fs.readFileSync(path.join('data/chat-artifacts',out.id,'content')));
  assert.match(text,/thị trường xám và bán phá giá/);
  for(let i=1;i<=5;i++)assert.ok(text.includes('Chương '+i));
  assert.equal(fs.readdirSync(path.join('state/study-guides',fs.readdirSync('state/study-guides')[0])).filter(f=>f.startsWith('chapter-')).length,5);
  fixture(3,'replacement');calls.length=0;
  const third=await run();
  assert.equal(third.statusCode,200,third.body.slice(0,400));
  assert.ok(calls.length&&calls.every(([k])=>k.startsWith('3.pdf')));
 }finally{await app.close();process.chdir(cwd);fs.rmSync(dir,{recursive:true,force:true});}
});

test('oversize review splits once and retains 15k+ notes across a 200k+ guide and resume',async t=>{
 const {buildStudyGuide}=await import('../dist/services/study-guide.service.js');
 const {pdfVersion}=await import('../dist/services/pdf-progress.service.js');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'long-notes-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const file=path.join(root,'slides.pdf');fs.writeFileSync(file,'fixture');
 const text=Array.from({length:216},(_,i)=>'Trang '+(i+1)+'\nKinh tế '+(i+1)).join('\n\n');
 const pdf={text,hash:'fixture',version:pdfVersion(fs.statSync(file))};
 let calls=0,oversized=0;
 const opts={root,names:['slides.pdf'],format:'pdf',request:'Tạo đề cương PDF',taskId:'fixture',
  pdfs:{open:async()=>pdf,record(){}},resolve:()=>file,check(){},record(){},progress(){},
  ask:async prompt=>{
   calls++;
   assert.ok(Buffer.byteLength(prompt)<90000);
   if(prompt.includes('STUDY_OUTLINE'))return JSON.stringify({title:'Đề cương',chapters:[{chapter:'Kinh tế',files:[0]}]});
   if(prompt.includes('STUDY_REVIEW'))return JSON.stringify({complete:true,terms:['Kinh tế']});
   const ids=JSON.parse(prompt.split('\n')[2]).source.pages.map(p=>p.page);
   const long=ids[0]===1&&ids.length===18;
   if(long)oversized++;
   const explanation='Mô hình kinh tế và các điều kiện áp dụng. '.repeat(long?2400:410);
   assert.ok(explanation.length>14500);
   return JSON.stringify({topics:[{title:'Kinh tế',explanation,pages:ids}],question:'Câu hỏi',answer:'Trả lời'});
  }};
 const result=await buildStudyGuide(opts,1);
 assert.equal(result.reviewed,13);
 assert.equal(oversized,1);
 assert.equal(result.buffer.subarray(0,5).toString(),'%PDF-');
 const count=calls;
 await buildStudyGuide(opts,1);
 assert.equal(calls,count);
});

test('a failed review on page 10 preserves the draft and lets the other PDFs finish',async t=>{
 const {buildStudyGuide}=await import('../dist/services/study-guide.service.js');
 const {pdfVersion}=await import('../dist/services/pdf-progress.service.js');
 const {extractDocument}=await import('../dist/services/document-files.service.js');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'guide-review-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const names=['first.pdf','second.pdf'],resolve=n=>path.join(root,n);
 names.forEach(n=>fs.writeFileSync(resolve(n),n));
 const pdfs={open:async(full,stat)=>({text:Array.from({length:10},(_,i)=>'Trang '+(i+1)+'\nMô hình '+i).join('\n\n'),version:pdfVersion(stat),hash:full}),record(){}};
 let failed=true,opened=0;
 const calls=[];
 const opts={root,names,resolve,taskId:'test',request:'Ôn thi',format:'pdf',pdfs,check(){},progress(){},record(){opened++},
  ask:async prompt=>{
   if(prompt.includes('STUDY_OUTLINE'))return JSON.stringify({title:'Ôn thi',chapters:[{chapter:'I',files:[0,1]}]});
   assert.ok(opened>=2);
   const {source}=JSON.parse(prompt.split('\n')[2]);
   const review=prompt.includes('STUDY_REVIEW');
   calls.push([source.file,review]);
   if(!review)return JSON.stringify({topics:[{title:'Mô hình',pages:source.pages.map(p=>p.page),explanation:source.file==='first.pdf'?'Giữ bản nháp':'Nội dung tiếp theo'}],question:'Ôn gì?',answer:'Mô hình'});
   if(source.file==='first.pdf'&&failed)return 'invalid';
   return JSON.stringify({complete:false,terms:['Mô hình'],changes:[{index:null,title:'Mô hình',pages:[10],explanation:'Bổ sung ví dụ'}]});
  }};
 const first=await buildStudyGuide(opts,2);
 assert.equal(first.unverified,1);assert.equal(first.reviewed,1);
 assert.equal(calls.length,4);
 const text=await extractDocument('test.pdf',first.buffer);
 for(const s of ['Giữ bản nháp','Nội dung tiếp theo','Bổ sung ví dụ','chưa đối chiếu'])assert.ok(text.includes(s));
 failed=false;calls.length=0;
 const resumed=await buildStudyGuide(opts,2);
 assert.equal(resumed.reviewed,2);
 assert.deepEqual(calls,[['first.pdf',true]]);
});
