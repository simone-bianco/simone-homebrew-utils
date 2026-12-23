import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {reconcileGwmToggle, installGwmToggleCompatibility,prepareGwmSelfTarget,removeDuplicateGwmCe} from '../scripts/core/gwm-toggle-compat.js';
const M='midi-item-showcase-community';
function fixture(){
 const game={version:'14.368',system:{id:'dnd5e',version:'5.3.3'},modules:new Map([[M,{active:true,version:'2.0.2'}],['midi-qol',{active:true,version:'14.6.8'}]])};
 const actor={isOwner:true,effects:[]},writes=[];let state=1;
 const item={actor,id:'gwm',type:'feat',uuid:'Actor.a.Item.gwm',system:{source:{rules:'2014'},identifier:'great-weapon-master'},
  flags:{dae:{macro:{command:'return await MISC.macros.features.greatWeaponMaster(params);'}}},
  getFlag:()=>state,async setFlag(ns,key,value){assert.equal(ns,M);writes.push(value);state=value;}};
 actor.items=new Map([['gwm',item]]);
 const activity={item,identifier:'toggle',midiProperties:{toggleEffect:true}};
 return{game,actor,item,activity,writes,setState:v=>state=v};
}
test('unqualified dnd5e 6 provider does not install hooks or reconcile a stale duplicate marker',async()=>{
 const f=fixture();f.game.version='14.370';f.game.system.version='6.0.6';
 f.actor.effects=[{origin:f.item.uuid,active:true,getFlag:()=>true},{origin:f.item.uuid,active:true,getFlag:()=>true}];
 await reconcileGwmToggle(f.activity,f);assert.deepEqual(f.writes,[]);
 let calls=0;assert.equal(installGwmToggleCompatibility({...f,hooks:{on(){calls++;}}}),false);assert.equal(calls,0);
});
test('removed toggle effect is reconciled before the next native toggle; no extra use',async()=>{
 const f=fixture();await reconcileGwmToggle(f.activity,f);assert.deepEqual(f.writes,[0]);
 // The unchanged MISC postActiveEffects toggles the repaired0→1.
 assert.equal(f.item.getFlag(),0);
 await reconcileGwmToggle(f.activity,f);assert.deepEqual(f.writes,[0]);
 f.actor.effects=[{origin:f.item.uuid,active:true,getFlag:()=>true}];
 await reconcileGwmToggle(f.activity,f);assert.deepEqual(f.writes,[0,1]);
});
test('Midi use clone retains old flags while native owned Item commits successfully',async()=>{
 const f=fixture();f.activity.item={...f.item,getFlag:()=>1,setFlag:async()=>{throw Error('Must write the concrete owned Item');}};
 await reconcileGwmToggle(f.activity,f);assert.equal(f.item.getFlag(),0);assert.deepEqual(f.writes,[0]);
 assert.equal(f.activity.item.getFlag(),1);
});
test('foreign/disabled effects, provider modes, permissions, unrelated Activities and versions stay isolated',async()=>{
 const f=fixture();f.actor.effects=[{origin:'other',active:true,getFlag:()=>true},{origin:f.item.uuid,active:false,getFlag:()=>true}];
 await reconcileGwmToggle(f.activity,f);assert.deepEqual(f.writes,[0]);
 for(const change of [f=>f.setState(2),f=>f.actor.isOwner=false,f=>f.activity.identifier='bonus-attack',
  f=>f.activity.midiProperties.toggleEffect=false,f=>f.item.flags.dae.macro.command='other()',
  f=>f.game.modules.get(M).version='9',f=>f.game.version='14.999']){
  const row=fixture();change(row);await reconcileGwmToggle(row.activity,row);assert.deepEqual(row.writes,[]);
 }
});
test('hook installs once and a vetoed state repair explicitly stops native use',async()=>{
 const f=fixture();let callback,calls=0;
 const hooks={on(name,fn){assert.ok(['midi-qol.preItemRoll','midi-qol.preTargeting'].includes(name));if(name==='midi-qol.preItemRoll')callback=fn;calls++;}};
 installGwmToggleCompatibility({...f,hooks});installGwmToggleCompatibility({...f,hooks});assert.equal(calls,2);
 await callback({activity:f.activity});assert.deepEqual(f.writes,[0]);
 f.setState(1);f.item.setFlag=async()=>{};
 const old=console.error;console.error=()=>{};
 try{assert.equal(await callback({activity:f.activity}),false);}finally{console.error=old;}
});
test('installed Midi awaits the intervention before preItemRoll macros',()=>{
 const source=fs.readFileSync(new URL('../../midi-qol/midi-qol.js',import.meta.url),'utf8');
 const hook=source.indexOf('await callActivityHooks(this, "midi-qol.preItemRoll"');
 const macro=source.indexOf('await workflow.callMacros(workflow.item, workflow.onUseMacros?.getMacros("preItemRoll")');
 assert.ok(hook>=0&&macro>hook);
});
test('MISC Toggle targets self on execution clone only; bonus attack and cone semantics untouched',()=>{
 const f=fixture(),updates=[];f.activity.updateSource=change=>updates.push(change);
 prepareGwmSelfTarget(f.activity,f);
 assert.deepEqual(updates,[{'midiProperties.autoCEEffects':'none'},{'target.override':true,'target.affects.type':'self'}]);
 f.activity.identifier='bonus-attack';prepareGwmSelfTarget(f.activity,f);assert.equal(updates.length,3);
 assert.deepEqual(updates[2],{'midiProperties.autoCEEffects':'none'},'bonus attack suppresses only duplicate CE, keeps its targeting');
 f.activity.identifier='toggle';f.item.system.activities=new Map([[f.activity.id,f.activity]]);
 assert.throws(()=>prepareGwmSelfTarget(f.activity,f),/copia di esecuzione/);
});
test('duplicate stock CE cleanup is narrow, checks native deletion veto and preserves unrelated riders',async()=>{
 const f=fixture(),changes=[{key:'system.bonuses.mwak.attack',type:'add',value:-5},{key:'system.bonuses.mwak.damage',type:'add',value:'+10'}];
 const ce={id:'ce',origin:null,statuses:[],flags:{'dfreds-convenient-effects':{ceEffectId:'ce-great-weapon-master',isConvenient:true}},system:{changes},delete:async()=>f.actor.effects.delete('ce')};
 f.actor.effects=new Map([['ce',ce],['foreign',{...ce,id:'foreign',origin:'foreign',delete:()=>assert.fail('foreign origin')}],['rider',{...ce,id:'rider',statuses:['prone'],delete:()=>assert.fail('extra rider')}]]);
 await removeDuplicateGwmCe(f.activity,f);assert.equal(f.actor.effects.size,2);
 f.actor.effects.set('ce',{...ce,delete:async()=>{}});await assert.rejects(removeDuplicateGwmCe(f.activity,f),/rifiutata/);
});
