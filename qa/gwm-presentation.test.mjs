import test from 'node:test';
import assert from 'node:assert/strict';
import {gwmEffectRole,describeGwmEffect,prepareGwmIcon,deactivateGwm,installGwmPresentation} from '../scripts/core/gwm-presentation.js';
const M='midi-item-showcase-community';
function fixture(){
 const game={version:'14.368',system:{id:'dnd5e',version:'5.3.3'},modules:new Map([[M,{active:true,version:'2.0.2'}],['midi-qol',{active:true,version:'14.6.8'}]])};
 const actor={uuid:'Actor.a',documentName:'Actor',isOwner:true,effects:new Map(),items:new Map()};let state=1;
 const toggle={identifier:'toggle',midiProperties:{toggleEffect:true},canUse:true};
 const item={documentName:'Item',id:'gwm',uuid:'Actor.a.Item.gwm',name:'GWM',actor,type:'feat',system:{source:{rules:'2014'},identifier:'great-weapon-master',activities:new Map([['toggle',toggle]])},
 flags:{dae:{macro:{command:'MISC.macros.features.greatWeaponMaster(params)'}}},getFlag:()=>state,isOwner:true};toggle.item=item;actor.items.set(item.id,item);
 const marker={id:'on',parent:actor,origin:item.uuid,active:true,transfer:false,flags:{[M]:{greatWeaponMasterToggledOn:true}},system:{changes:[]},statuses:new Set(),showIcon:2,_source:{showIcon:2}};
 const bonus={id:'bonus',parent:actor,origin:item.uuid,active:true,transfer:false,system:{changes:[{key:'system.bonuses.mwak.attack',type:'add',value:'-5'},{key:'system.bonuses.mwak.damage',type:'add',value:'+10'}]},statuses:new Set(),showIcon:1,_source:{showIcon:1}};
 const automation={parent:item,transfer:true,system:{changes:['preItemRoll','preAttackRoll','postActiveEffects'].map(pass=>({key:'flags.midi-qol.onUseMacroName',type:'custom',value:`ItemMacro,${pass}`})).concat({key:'macro.itemMacro',type:'custom',value:''})},statuses:new Set(),showIcon:1,_source:{showIcon:1}};
 actor.effects.set(marker.id,marker);actor.effects.set(bonus.id,bonus);
 return{game,actor,item,toggle,marker,bonus,automation,setState:s=>state=s};
}
test('strict roles hide technical effects but keep one toggle marker and preserve an orphan bonus',()=>{
 const f=fixture();assert.equal(gwmEffectRole(f.automation,f).role,'automation');
 assert.equal(describeGwmEffect(f.marker,f).name,'GWM (attivo)');assert.equal(describeGwmEffect(f.marker,f).hidden,false);
 assert.equal(describeGwmEffect(f.bonus,f).hidden,true);assert.equal(describeGwmEffect(f.automation,f).hidden,true);
 f.actor.effects.delete('on');assert.equal(describeGwmEffect(f.bonus,f).hidden,false);
});
test('foreign origin, versions, extra riders, names and malformed shapes are never collapsed',()=>{
 for(const change of [f=>f.bonus.origin='Actor.b.Item.gwm',f=>f.item.system.identifier='other',f=>f.game.modules.get(M).version='9',
 f=>f.bonus.statuses.add('prone'),f=>f.bonus.system.changes.push({key:'other',type:'add',value:'1'}),f=>f.bonus.system.changes[1].value='99']){
  const f=fixture();change(f);assert.equal(gwmEffectRole(f.bonus,f),null);
 }
 const f=fixture();f.automation.system.changes.push({key:'bonus',type:'add',value:'1'});assert.equal(gwmEffectRole(f.automation,f),null);
});

test('ActorDelta inherited marker uses verified base identity, never another Actor origin',()=>{
 const f=fixture(),baseItem={...f.item},baseEffect={...f.marker};
 const base={items:new Map([[f.item.id,baseItem]]),effects:new Map([[f.marker.id,baseEffect],[f.bonus.id,{...f.bonus}]])};
 f.actor.isToken=true;f.actor.token={actor:f.actor,isLinked:false,baseActor:base};
 f.actor.uuid='Scene.s.Token.t.Actor.a';f.item.uuid=f.actor.uuid+'.Item.gwm';
 assert.equal(describeGwmEffect(f.marker,f).role,'toggle');
 assert.equal(describeGwmEffect(f.bonus,f).hidden,true);
 base.effects.delete(f.marker.id);assert.equal(gwmEffectRole(f.marker,f),null);
 base.effects.set(f.marker.id,baseEffect);f.actor.token.actor={};assert.equal(gwmEffectRole(f.marker,f),null);
});
test('prepared icon hiding is reversible and never modifies source or disables mechanics',()=>{
 const f=fixture(),source=JSON.stringify(f.bonus._source),changes=JSON.stringify(f.bonus.system.changes);
 prepareGwmIcon(f.bonus,f);assert.equal(f.bonus.showIcon,0);assert.equal(f.bonus.active,true);
 assert.equal(JSON.stringify(f.bonus._source),source);assert.equal(JSON.stringify(f.bonus.system.changes),changes);
 f.actor.effects.delete('on');prepareGwmIcon(f.bonus,f);assert.equal(f.bonus.showIcon,1);
 prepareGwmIcon(f.marker,f);assert.equal(f.marker.showIcon,2);
});
test('X executes one complete native Toggle and confirms both state and marker removal',async()=>{
 const f=fixture();let calls=0,finish;
 const midi={completeActivityUse:async(activity,config,dialog,message)=>{calls++;assert.equal(activity,f.toggle);assert.deepEqual([config,dialog,message],[{},{configure:false},{}]);await new Promise(r=>finish=r);f.setState(0);f.actor.effects.delete('on');return {};}};
 const first=deactivateGwm(f.marker,{...f,midi});assert.deepEqual(await deactivateGwm(f.marker,{...f,midi}),{cancelled:true});finish();
 assert.deepEqual(await first,{success:true});assert.equal(calls,1);
});
test('cancel, vetoed result, stale card, permission and mode never delete marker or fake success',async()=>{
 const f=fixture();assert.deepEqual(await deactivateGwm(f.marker,{...f,isCurrent:()=>false}),{cancelled:true});
 assert.deepEqual(await deactivateGwm(f.marker,{...f,midi:{completeActivityUse:async()=>undefined}}),{cancelled:true});
 await assert.rejects(deactivateGwm(f.marker,{...f,midi:{completeActivityUse:async()=>({})}}),/non confermata/);
 assert.ok(f.actor.effects.has('on'));
 for(const change of [f=>f.actor.isOwner=false,f=>f.actor.effects.delete('on'),f=>f.setState(2)]){
  const row=fixture();change(row);await assert.rejects(deactivateGwm(row.marker,row),/non disponibile/);
 }
});
test('native Actor wrapper preserves return value and runs after mechanical producer, installed once',()=>{
 const f=fixture(),registrations=[],events=[];let fn;
 const wrapper={register(id,path,callback,type){registrations.push([id,path,type]);fn=callback}},hooks={on:()=>{}};
 installGwmPresentation({...f,wrapper,hooks});installGwmPresentation({...f,wrapper,hooks});assert.equal(registrations.length,1);
 f.actor.allApplicableEffects=()=>[f.automation,f.marker,f.bonus];
 assert.equal(fn.call(f.actor,()=>{events.push('native');return 'result'}),'result');assert.deepEqual(events,['native']);
 assert.equal(f.bonus.showIcon,0);assert.equal(f.marker.showIcon,2);
});
