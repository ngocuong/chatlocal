import assert from 'node:assert/strict';import fs from 'node:fs';import Fastify from 'fastify';
import {localRoutes} from '../dist/api/routes/local.route.js';import {localImageStatus,resolveLocalImageModel} from '../dist/services/local-image.service.js';
const settings='data/local-image-settings.json',before=fs.existsSync(settings)?fs.readFileSync(settings):undefined;const app=Fastify();await app.register(localRoutes);const headers={host:'localhost:3040',origin:'http://localhost:3040'};
try{
 const status=localImageStatus();assert.deepEqual(status.models.map(m=>m.id),['flux2-klein-4b-q8','z-image-turbo-q8']);assert.throws(()=>resolveLocalImageModel('arbitrary-model'));
 for(const model of status.models){
  const response=await app.inject({method:'POST',url:'/local-image-model',headers,payload:{model:model.id}});
  if(model.ready){
   assert.equal(response.statusCode,200);
   assert.equal(JSON.parse(fs.readFileSync(settings)).model,model.id);
   assert.equal((await app.inject({url:'/local-image-status',headers})).json().local.id,model.id);
  }else{
   assert.equal(response.statusCode,500);
   assert.match(response.body,/chưa sẵn sàng/);
  }
 }
 const previous=localImageStatus().id;
 const response=await app.inject({method:'POST',url:'/local-image-model',headers,payload:{model:'unknown'}});
 assert.equal(response.statusCode,500);assert.equal(localImageStatus().id,previous);
}finally{await app.close();if(before)fs.writeFileSync(settings,before);else fs.rmSync(settings,{force:true});}
