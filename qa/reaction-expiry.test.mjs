import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prepareReactionExpiry,installReactionExpiryAdapter} from '../scripts/core/reaction-expiry.js';
function fixture(){
 const game={version:'14.368',system:{id:'dnd5e',version:'5.3.3'},modules:new Map([['midi-qol',{version:'14.0.12'}]])};
 const actions={},actor={uuid:'Actor.qa',getFlag:()=>actions};
 const updates=[];const effect={id:'dnd5ereaction000',origin:actor.uuid,duration:{expiry:'targetStart',value:null},
  system:{changes:[{key:'flags.midi-qol.actions.reaction',value:'true'}]},updateSource:d=>updates.push(d)};
 return{game,actor,effect,actions,updates};
}
test('only the fresh standard Midi reaction marker loses its competing native expiry',()=>{
 const f=fixture();assert.equal(prepareReactionExpiry(f.actor,f.effect,f),true);
 assert.deepEqual(f.updates,[{'duration.expiry':null,'flags.dae.specialDuration':[]}]);
 for(const reset of ['eachTurn','rest','never']){f.actions.reactionsReset=reset;assert.equal(prepareReactionExpiry(f.actor,f.effect,f),false);}
 delete f.actions.reactionsReset;f.effect.duration.value=1;assert.equal(prepareReactionExpiry(f.actor,f.effect,f),false);
 f.effect.duration.value=null;f.game.modules.set('times-up',{active:true});assert.equal(prepareReactionExpiry(f.actor,f.effect,f),false);
 f.game.modules.delete('times-up');f.game.version='14.999';assert.equal(prepareReactionExpiry(f.actor,f.effect,f),false);
});
test('Midi producer legacy turnStart is removed before DAE converts it, preserving rest/end',()=>{
 const f=fixture();f.effect.duration.expiry=null;
 f.effect._source={duration:{...f.effect.duration}};f.effect.duration.value=NaN;
 f.effect.flags={dae:{specialDuration:['turnStart','combatEnd','shortRest']}};
 assert.equal(prepareReactionExpiry(f.actor,f.effect,f),true);
 assert.deepEqual(f.updates,[{'duration.expiry':null,'flags.dae.specialDuration':['combatEnd','shortRest']}]);
});
test('disabled adapter does nothing; enabled hook never vetoes the actual reaction',()=>{
 const f=fixture();let enabled=false,hook;
 globalThis.game={...f.game,settings:{get:()=>enabled}};
 globalThis.Hooks={on:(_name,fn)=>{hook=fn;return 1;}};
 installReactionExpiryAdapter();assert.equal(hook(f.actor,f.effect),undefined);assert.equal(f.updates.length,0);
 enabled=true;assert.equal(hook(f.actor,f.effect),undefined);assert.equal(f.updates.length,1);
});
