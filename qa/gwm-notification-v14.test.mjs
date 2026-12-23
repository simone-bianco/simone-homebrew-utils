import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../../midi-item-showcase-community/dist/midi-item-showcase-community.mjs',import.meta.url),'utf8');
const start=source.indexOf('async function greatWeaponMaster('),end=source.indexOf('async function greatWeaponMaster2024(',start);
assert.ok(start>=0&&end>start);
test('installed MISC2014 kill/critical notification uses V14 namespace/style and remains GM-private, once',async()=>{
 for(const critical of [false,true]){
  const messages=[],updates=[];let flags={};
  const actor={getFlag:(_m,k)=>k.split('.').reduce((o,p)=>o?.[p],flags),setFlag:async(_m,k,v)=>{flags[k]=v;}};
  const bonus={id:'bonus',identifier:'bonus-attack',update:async v=>updates.push(v)};
  const item={id:'feat',uuid:'Actor.a.Item.feat',name:'Great Weapon Master',actor,getRollData:()=>({}),system:{activities:[bonus]}};
  const used={id:'weapon',uuid:'Actor.a.Item.weapon',type:'weapon',system:{type:{value:'martialM'}}};
  const fn=Function('foundry','globalThis','elwinHelpers','game','ui','CONST','ChatMessage','MidiQOL',`${source.slice(start,end)};return greatWeaponMaster;`)(
   {utils:{isNewerVersion:()=>true},applications:{ux:{TextEditor:{implementation:{enrichHTML:async x=>x}}}}},
   {elwinHelpers:{version:'3.6.0',isDebugEnabled:()=>false}},{requirementsSatisfied:()=>true},{release:{generation:14}},
   {notifications:{error:assert.fail}},{CHAT_MESSAGE_STYLES:{OTHER:0}},
   {getSpeaker:()=>({actor:'a'}),getWhisperRecipients:()=>[{id:'gm'}],create:async data=>{assert.equal(data.type,undefined);messages.push(data);return data;}},
   {addUndoChatMessage(){}});
  const workflow={actor,itemUuid:used.uuid,activity:{actionType:'mwak'},hitTargets:new Set(['target']),isCritical:critical,damageList:[{wasHit:true,oldHP:4,newHP:0}]};
  const args={actor,args:[{tag:'OnUse',macroPass:'postActiveEffects'}],scope:{macroItem:item,rolledItem:used},workflow};
  await fn(args);await fn(args);
  assert.equal(messages.length,1);assert.equal(messages[0].style,0);assert.deepEqual(messages[0].whisper,['gm']);
  assert.equal(updates.length,1);assert.equal(flags.greatWeaponMaster.bonus,true);
 }
});
