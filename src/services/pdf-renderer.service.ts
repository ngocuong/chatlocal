import {PDFDocument} from '@napi-rs/canvas';
import type {DocumentSpec} from './document-files.service.js';

// Local A4 rendering for installations without a working browser.
export function renderLocalPdf(spec:DocumentSpec){
 const pdf=new PDFDocument();
 let ctx:ReturnType<PDFDocument['beginPage']>,y=0,page=0;
 const ink='#17334A',green='#006D66',width=503;
 function font(size:number,bold=false){ctx.font=(bold?'bold ':'')+size+'px Arial';}
 function label(t:string,x:number,base:number,size:number,color=ink,bold=false){
  font(size,bold);ctx.fillStyle=color;ctx.fillText(t,x,base);
 }
 function wrap(t:string,w:number,size:number,bold=false){
  font(size,bold);
  const lines:string[]=[];
  for(const part of t.split('\n')){
   let line='';
   for(const word of part.trim().split(/\s+/)){
    if(line&&ctx.measureText(line+' '+word).width>w){lines.push(line);line='';}
    if(ctx.measureText(word).width>w){
     for(const ch of word){
      if(ctx.measureText(line+ch).width>w){lines.push(line);line='';}
      line+=ch;
     }
    }else line+=(line?' ':'')+word;
   }
   lines.push(line);
  }
  return lines;
 }
 function next(){
  if(page)pdf.endPage();
  ctx=pdf.beginPage(595,842);page++;
  ctx.fillStyle=green;ctx.fillRect(46,35,34,4);
  label('TÀI LIỆU  /  '+String(page).padStart(2,'0'),90,41,10,green,true);
  ctx.fillStyle='#CBDEDF';ctx.fillRect(46,792,width,1);
  label(wrap(spec.title,450,10)[0],46,812,10);
  label(String(page),528,812,10,green,true);
  y=73;
 }
 function room(h:number){if(y+h>778)next();}
 function block(t:string,size:number,color:string,bold=false,indent=0){
  const lines=wrap(t,width-indent,size,bold),step=Math.ceil(size*1.48);
  room(Math.min(2,lines.length)*step+(bold?38:0));
  if(indent)label('•',46,y+size,size,green,true);
  for(const l of lines){room(step);label(l,46+indent,y+size,size,color,bold);y+=step;}
  y+=7;
 }
 next();block(spec.title,24,ink,true);
 for(const s of spec.sections||[]){
  if(s.heading){y+=8;block(s.heading,16,green,true);}
  for(const t of s.paragraphs||[])block(t,12,ink);
  for(const t of s.bullets||[])block(t,12,ink,false,16);
  if(!s.table?.length)continue;
  const n=Math.max(1,...s.table.map(r=>r.length)),w=width/n;
  if(w<28)throw Error('Bảng quá rộng để xuất PDF trên khổ A4.');
  for(const [i,row] of s.table.entries()){
   const cells=row.map(v=>wrap(v,w-14,11,!i));
   while(cells.some(c=>c.length)){
    room(28);
    const count=Math.min(Math.floor((778-y-12)/16),Math.max(...cells.map(c=>c.length)));
    ctx!.fillStyle=!i?ink:i%2?'#EAF5F3':'#F4F7FA';
    ctx!.fillRect(46,y,width,12+16*count);
    cells.forEach((c,k)=>c.splice(0,count).forEach((v,j)=>label(v,53+w*k,y+17+j*16,11,i?ink:'white',!i)));
    y+=12+16*count;
   }
  }
  y+=12;
 }
 pdf.endPage();return pdf.close();
}
