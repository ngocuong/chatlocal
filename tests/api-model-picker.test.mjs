import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const html=fs.readFileSync('web/index.html','utf8');
const source=html.slice(html.indexOf('const modelSelect='),html.indexOf('try{sessions=JSON.parse'));
class Node {
  children=[]; value=''; handlers={};
  setAttribute(name,value){this[name]=value}
  addEventListener(name,fn){this.handlers[name]=fn}
  append(...items){this.children.push(...items)}
  replaceChildren(){this.children=[]}
  showModal(){this.open=true}
  close(){this.open=false;this.handlers.close?.()}
  focus(){}
}
function picker(){
  const nodes=new Map(),saved=[],calls=[];
  const get=id=>{
    if(!nodes.has(id))nodes.set(id,new Node());
    return nodes.get(id);
  };
  const session={id:'chat-1',model:'gpt-6-mini'};
  const context=vm.createContext({
    document:{querySelector:get,createElement:()=>new Node()},
    URL,desktopChat:null,busy:false,sessions:[session],activeId:session.id,
    storeSessions(){saved.push(JSON.stringify(session))},
    askConfirm:async()=>true,
    localRequest:async(url,body)=>{
      calls.push({url,body});
      if(url==='/local-models?source=chatgpt')return {models:[{backend:'chatgpt',id:'gpt-6-mini',label:'GPT-6 Mini'}]};
      if(url==='/local-models?source=api')return {models:[]};
      if(url==='/local-api-models')return {model:{id:'api:fixture',baseUrl:body.baseUrl,model:body.model,label:body.model,backend:'api'}};
      if(url==='/local-api-models/remove')return {ok:true};
      throw Error('Unexpected request');
    }
  });
  vm.runInContext(source,context);
  return {context,get,select:get('#model'),saved,calls,session};
}
test('picker adds, selects, edits and deletes API models without putting credentials in chat storage',async()=>{
  const {context,get,select,saved,calls,session}=picker();
  assert.match(html,/<input id="apiKey" type="password"/);
  await context.refreshChatModels();
  assert.equal(select.value,'gpt-6-mini');
  assert.equal(select.disabled,false);
  assert.deepEqual(select.children.slice(0,2).map(n=>n.label),['ChatGPT','AI qua API']);
  select.value='manage-api';select.onchange();
  assert.equal(get('#apiDialog').open,true);
  assert.equal(select.value,'gpt-6-mini');
  get('#apiBaseUrl').value='https://test.example/v1';
  get('#apiModelName').value='example-model';
  get('#apiKey').value='dummy-value';
  await get('#apiForm').onsubmit({preventDefault(){}});
  assert.equal(get('#apiDialog').open,false);
  assert.equal(get('#apiKey').value,'');
  assert.equal(calls.at(-1).body.apiKey,'dummy-value');
  assert.equal(session.model,'api:fixture');
  assert.equal(select.value,session.model);
  assert.match(get('#apiNotice').textContent,/test\.example/);
  assert.ok(!saved.join('').includes('dummy-value'));
  select.value='gpt-6-mini';select.onchange();
  assert.equal(session.model,'gpt-6-mini');
  assert.ok(get('#apiNotice').hidden);
  select.value='api:fixture';select.onchange();
  const [,edit,remove]=get('#apiList').children[0].children;
  edit.onclick();
  assert.equal(get('#apiKey').value,'');
  assert.equal(get('#apiKey').required,false);
  await remove.onclick();
  assert.equal(select.value,'','deleted model cannot silently fall back to ChatGPT');
  assert.equal(calls.at(-2).body.id,'api:fixture');
});
test('a delayed ChatGPT catalog does not override a saved selection',async()=>{
  const {context,select}=picker();
  vm.runInContext("chosenModel='api:saved';apiModels=[{id:chosenModel,backend:'api',baseUrl:'https://example.test/v1',label:'My AI'}];renderChatModels()",context);
  await context.refreshChatModels();
  assert.equal(select.value,'api:saved');
  assert.equal(select.children[1].children[0].textContent,'My AI');
});

const stored={id:'api:original',baseUrl:'https://example.test/v1',model:'first',backend:'api'};
test('editing keeps the saved key by default, with explicit rotation and cancel',async()=>{
  const {context,get,calls}=picker();
  const key=get('#apiKey'),form=get('#apiForm');
  context.editApiModel(stored);
  assert.equal(get('#apiSavedKey').hidden,false);
  assert.match(get('#apiSavedKeyText').textContent,/đã lưu/);
  assert.equal(get('#apiKeyEntry').hidden,true);
  assert.equal(key.disabled,true);
  get('#changeApiKey').onclick();
  assert.equal(key.required,true);
  assert.equal(key.disabled,false);
  key.value='do-not-save';
  get('#keepApiKey').onclick();
  assert.equal(key.value,'');
  assert.equal(key.disabled,true);
  key.value='unwanted-autofill';
  get('#apiModelName').value='renamed';
  await form.onsubmit({preventDefault(){}});
  assert.equal(calls.at(-1).body.id,stored.id);
  assert.equal(calls.at(-1).body.model,'renamed');
  assert.ok(!('apiKey' in calls.at(-1).body));
  context.editApiModel(stored);
  get('#changeApiKey').onclick();
  key.value='replacement-fixture';
  await form.onsubmit({preventDefault(){}});
  assert.equal(calls.at(-1).body.apiKey,'replacement-fixture');
});

test('a new destination requires a key, adding a sibling model sends only the source ID',async()=>{
  const {context,get,calls}=picker();
  const url=get('#apiBaseUrl');
  context.editApiModel(stored);
  url.value='https://different.test/v1';url.oninput();
  assert.equal(get('#apiKeyHint').hidden,false);
  assert.equal(get('#apiKey').required,true);
  await get('#apiForm').onsubmit({preventDefault(){}});
  assert.equal(calls.length,0);
  url.value=stored.baseUrl+'/chat/completions/';url.oninput();
  assert.equal(get('#apiKey').disabled,true);
  get('#useApiKey').onclick();
  assert.equal(url.readOnly,true);
  assert.equal(get('#apiModelName').value,'');
  assert.equal(get('#apiKeyEntry').hidden,true);
  get('#apiModelName').value='second';
  await get('#apiForm').onsubmit({preventDefault(){}});
  const payload=calls.at(-1).body;
  assert.equal(payload.reuseKeyFrom,stored.id);
  assert.equal(payload.baseUrl,stored.baseUrl);
  assert.ok(!('id' in payload||'apiKey' in payload));
  context.editApiModel();
  assert.equal(url.readOnly,false);
  assert.equal(get('#apiKey').required,true);
});
