import test from 'node:test';
import assert from 'node:assert/strict';
import {createStatusCreationGuard,stockStatusIdentity,installStatusCreationCompatibility,prepareWorgSaveCondition} from '../scripts/core/status-creation.js';
const statuses=[{id:'prone',_id:'dnd5eprone000000'}];
const data=()=>({_id:statuses[0]._id,statuses:['prone'],duration:{value:null,expiry:null},system:{changes:[]},flags:{}});
function fixture(){
  const actor={uuid:'Scene.s.Token.t.Actor.a',documentName:'Actor',effects:new Map()},calls=[];
  const original=async(rows,options)=>{
    calls.push([rows,options]);await new Promise(resolve=>setTimeout(resolve,2));
    return rows.map((r,i)=>{if(actor.effects.has(r._id))throw Error('already exists');const e={id:r._id??`fresh${i}`,flags:r.flags,toObject:()=>structuredClone(r)};actor.effects.set(e.id,e);return e;});
  };
  return {actor,calls,original,guard:createStatusCreationGuard({statuses}),options:{parent:actor,keepId:true}};
}
test('two local stock status producers on one ActorDelta create once and share native result',async()=>{
  const f=fixture();const [a,b]=await Promise.all([f.guard.create(f.original,[data()],f.options),f.guard.create(f.original,[data()],f.options)]);
  assert.equal(f.calls.length,1);assert.equal(a[0],b[0]);assert.equal(f.actor.effects.size,1);assert.equal(f.guard.pendingCount(),0);
});
test('existing stock is preserved, mixed authored effects remain independent and return ordered',async()=>{
  const f=fixture();await f.guard.create(f.original,[data()],f.options);
  const custom={...data(),_id:'authored',origin:'Item.other'},out=await f.guard.create(f.original,[custom,data()],f.options);
  assert.deepEqual(out.map(e=>e.id),['authored','dnd5eprone000000']);assert.equal(f.calls.length,2);
});
test('native start stamps and empty DAE specialDuration remain plain stock; V14 legacy getters are not accessed',()=>{
  const d=data();d.start={round:1};d.flags.dae={autoCreated:true,specialDuration:[]};
  Object.defineProperty(d.duration,'seconds',{get:()=>{throw Error('deprecated getter');}});
  assert.equal(stockStatusIdentity(d,statuses),'prone');d.flags.dae.specialDuration=['turnEnd'];assert.equal(stockStatusIdentity(d,statuses),null);
});
test('authored duration, flags, changes and overlay differences are never silently merged',async()=>{
  for(const alter of [d=>d.duration.value=6,d=>d.origin='Item.x',d=>d.system.changes.push({key:'x'}),d=>d.flags.cat={},d=>d.statuses.push('poisoned')]){
    const d=data();alter(d);assert.equal(stockStatusIdentity(d,statuses),null);
  }
  const f=fixture();await f.guard.create(f.original,[data()],f.options);const different=data();different.flags.core={overlay:true};
  await assert.rejects(f.guard.create(f.original,[different],f.options),/differs/);assert.equal(f.calls.length,1);
});
test('failed writes propagate without retry; queued actor references and unrelated actors remain separate',async()=>{
  const f=fixture(),error=Error('ACK lost');let calls=0;
  await assert.rejects(f.guard.create(async()=>{calls++;throw error},[data()],f.options),e=>e===error);
  assert.equal(calls,1);assert.equal(f.guard.pendingCount(),0);
  const other={...f.actor,uuid:'Actor.other',effects:new Map()};await f.guard.create(async()=>[],[data()],{...f.options,parent:other});assert.equal(f.guard.pendingCount(),0);
});
test('installation uses one public native create boundary and exact installed version gate',()=>{
  const registrations=[],game={version:'14.370',system:{id:'dnd5e',version:'6.0.6'}},config={statusEffects:statuses},wrapper={register:(...a)=>registrations.push(a)};
  assert.ok(installStatusCreationCompatibility({game,config,wrapper}));assert.equal(installStatusCreationCompatibility({game,config,wrapper}),null);
  assert.equal(registrations[0][1],'CONFIG.ActiveEffect.documentClass.createDocuments');
  assert.equal(registrations[0][3],'MIXED'); // Reuse intentionally skips the database call.
  assert.equal(installStatusCreationCompatibility({game:{...game,version:'14.999'},config,wrapper}),null);
});
test('real imported Worg identity removes only redundant attack prone references from execution copy',()=>{
  const game={version:'14.370',system:{id:'dnd5e',version:'6.0.6'},modules:new Map([['midi-qol',{active:true,version:'14.6.8'}],['plutonium',{active:true,version:'2.20.2.v14'}]])},effect={statuses:new Set(['prone']),system:{changes:[]}},source={effects:[{_id:'prone'}]};
  const item={id:'bite',uuid:'Actor.a.Item.bite',flags:{plutonium:{page:'monsterAction',source:'MM',hash:'bite_worg_mm_mm'}},system:{source:{rules:'2014'}},effects:new Map([['prone',effect]]),actor:{items:new Map([['bite',{system:{activities:new Map([['attack',source]])}}]])}};
  const activity={id:'attack',type:'attack',item,effects:[{_id:'prone'},{_id:'unrelated'}],updateSource(data){this.effects=data.effects;}},save={type:'save',item,effects:[{_id:'prone',onSave:false}]};
  assert.equal(prepareWorgSaveCondition({activity,otherActivity:save},{game}),true);assert.deepEqual(activity.effects,[{_id:'unrelated'}]);assert.deepEqual(source.effects,[{_id:'prone'}]);assert.equal(save.effects.length,1);
  activity.effects=[{_id:'prone'}];save.effects[0].onSave=true;assert.equal(prepareWorgSaveCondition({activity,otherActivity:save},{game}),false);
  save.effects[0].onSave=false;item.flags.plutonium.hash='other';assert.equal(prepareWorgSaveCondition({activity,otherActivity:save},{game}),false);
});
