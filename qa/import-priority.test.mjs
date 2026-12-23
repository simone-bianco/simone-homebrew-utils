import test from 'node:test';import assert from 'node:assert/strict';
import {importedItems,replaceImportedItem,processImportSummary,importPriorityApi,installImportConsumptionGuard} from '../scripts/core/import-priority.js';
const item=(id='one')=>({uuid:`Actor.new.Item.${id}`,documentName:'Item',isOwner:true,flags:{},async update(patch){
 for(const [path,value]of Object.entries(patch)){const keys=path.split('.');let cursor=this;for(const key of keys.slice(0,-1))cursor=cursor[key]??={};cursor[keys.at(-1)]=value;}return this;
}});
test('actual Plutonium ImportedDocument fields: embedded items and new Actors only, skip existing/pack imports',()=>{
 const a=item(),b=item('two'),actor={documentName:'Actor',items:new Map([['two',b]])};
 assert.deepEqual(importedItems({imported:[{embeddedDocument:a},{document:actor},{document:a},{document:item('old'),isExisting:true},{document:{...item('pack'),pack:'world.test'}}]}),[a,b]);
});
test('no provider is unmatched, releases pending; asynchronous notification completion is independently observable',async()=>{
 globalThis.game={modules:new Map()};assert.equal((await replaceImportedItem(item())).state,'unmatched');
 assert.equal(importPriorityApi.status().pending,0);assert.deepEqual(await importPriorityApi.settled(),[]);
});
test('overlapping same-document notifications share one operation; ambiguous provider/partial write never retries',async()=>{
 let resolve,applied=0;const gate=new Promise(r=>resolve=r);
 game.modules=new Map([['chris-premades',{active:true,api:{imports:{version:1,plan:async()=>({state:'ready',key:'exact',apply:async()=>{applied++;await gate;return {state:'applied'};}})}}}]]);
 const a=replaceImportedItem(item('same')),b=replaceImportedItem(item('same'));await Promise.resolve();await Promise.resolve();resolve();
 assert.equal((await a).state,'applied');assert.equal((await b).state,'applied');assert.equal(applied,1);
 game.modules.set('simone-spell-forge',game.modules.get('chris-premades'));
 assert.equal((await replaceImportedItem(item('ambiguous'))).state,'blocked');assert.equal(applied,1);
 game.modules.delete('simone-spell-forge');game.modules.get('chris-premades').api.imports.plan=async()=>({state:'ready',apply:async()=>{applied++;throw Error('lost acknowledgement');}});
 assert.equal((await processImportSummary({imported:[{embeddedDocument:item('unknown')}]}))[0].state,'unknown');assert.equal(applied,2);
 assert.equal(importPriorityApi.status().pending,0);
});

test('quarantine survives reload, repeated notifications do not reapply, pre-write contextual skip leaves original usable',async()=>{
 let applied=0;game.modules=new Map([['chris-premades',{active:true,api:{imports:{version:1,plan:async()=>({state:'ready',apply:async()=>{applied++;return {state:'applied'};}})}}}]]);
 const a=item('receipt');assert.equal((await replaceImportedItem(a)).state,'applied');assert.equal((await replaceImportedItem(a)).state,'already-applied');assert.equal(applied,1);
 let guard;globalThis.Hooks={on(name,fn){assert.equal(name,'dnd5e.preActivityConsumption');guard=fn;}};installImportConsumptionGuard();
 assert.equal(guard({item:a}),true);const pending=item('persistedPending');pending.flags={'simone-homebrew':{importPriority:{version:1,state:'pending'}}};
 assert.equal(guard({item:pending}),false);assert.equal((await replaceImportedItem(pending)).state,'blocked');assert.equal(applied,1);
 game.modules.get('chris-premades').api.imports.plan=async()=>({state:'skipped',reason:'fixed DC not certified'});
 const untouched=item('skip');assert.equal((await replaceImportedItem(untouched)).state,'skipped');assert.deepEqual(untouched.flags,{});assert.equal(guard({item:untouched}),true);
});
