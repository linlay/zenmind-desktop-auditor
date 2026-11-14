import test from 'node:test';
import assert from 'node:assert/strict';
import { groups, menuBridgeInfo } from '../frontend/catalog.mjs';
import { referenceFor } from '../frontend/bridge-reference.mjs';
test('every menu function has input metadata and an explicit output contract, including canonical and reserved methods',()=>{
 for(const [id] of groups)for(const method of menuBridgeInfo(id)){
  const reference=referenceFor(method);assert.ok(reference.signature,method.path);assert.ok(reference.output,method.path);
  for(const parameter of reference.parameters){assert.ok(parameter.type,method.path);assert.ok(parameter.requirement,method.path);assert.ok(parameter.description,method.path)}
  if(method.mode==='reserved'){assert.equal(reference.signature,'Promise<never>');assert.match(reference.output,/not_implemented/)}
 }
 const methods=menuBridgeInfo('agent');
 const upload=referenceFor(methods.find(x=>x.path==='agent.upload'));
 assert.equal(upload.parameters.find(x=>x.name==='file').type,'Blob');assert.equal(upload.parameters.some(x=>x.name==='text'),false);assert.match(upload.signature,/chatId/);
 const execute=referenceFor(methods.find(x=>x.path==='agent.execute'));assert.equal(execute.parameters.find(x=>x.name==='outputSchema').requirement,'必填');assert.match(execute.signature,/reason/);
});
