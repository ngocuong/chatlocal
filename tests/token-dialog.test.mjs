import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync('web/index.html','utf8');
const list={rows:[],replaceChildren(){this.rows=[]},append(row){this.rows.push(row)}};
const save={},requests=[];
let data={configured:true};
const context=vm.createContext({
 document:{querySelector:s=>s==='#tokenList'?list:save,createElement:()=>({style:{},append(label,remove){this.label=label;this.remove=remove}})},
 localRequest:async(url,body)=>{if(body)requests.push([url,body.id]);return data},
 tokenStatus:{},askConfirm:async()=>true,refreshChatModels:async()=>{}
});
vm.runInContext(html.slice(html.indexOf('async function loadTokenList()'),html.indexOf("document.querySelector('#closeToken').onclick")),context);
await context.loadTokenList();
assert.equal(save.disabled,true);
data={accounts:[{id:'1',state:'limited',restoreAt:new Date().toISOString()},{id:'2',state:'normal'},{id:'3',state:'normal'}]};
await context.loadTokenList();
assert.equal(save.disabled,false);
assert.match(list.rows[0].label.textContent,/Thử lại/);
assert.match(list.rows[1].label.textContent,/Ưu tiên/);
assert.match(list.rows[2].label.textContent,/Dự phòng/);
await list.rows[2].remove.onclick();
assert.deepEqual(requests,[['/local-token-remove','3']]);
