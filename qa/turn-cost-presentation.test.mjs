import test from 'node:test';
import assert from 'node:assert/strict';
import {describeTurnCostEffect,prepareTurnCostIcon} from '../scripts/core/turn-cost-presentation.js';
const game={version:'14.370',system:{id:'dnd5e',version:'6.0.6'},modules:new Map([['midi-qol',{active:true,version:'14.6.8'}]])};
function effect(id='reaction'){
  const actor={uuid:'Scene.s.Token.t.Actor.a',documentName:'Actor'};
  return {id:`dnd5e${id}`.padEnd(16,'0'),type:'base',parent:actor,origin:actor.uuid,statuses:new Set([id]),showIcon:2,_source:{showIcon:2},
    system:{changes:[{key:`flags.midi-qol.actions.${id==='bonusaction'?'bonus':id}`,type:'override',value:'true'}]}};
}
test('stock Midi action/bonus/reaction markers are presentation-only hidden without changing native mechanics',()=>{
  for(const id of ['action','bonusaction','reaction']){const e=effect(id),before=JSON.stringify(e.system);
    assert.equal(describeTurnCostEffect(e,{game}).hidden,true);prepareTurnCostIcon(e,{game});assert.equal(e.showIcon,0);assert.equal(e._source.showIcon,2);assert.equal(JSON.stringify(e.system),before);
    e.system.changes.push({key:'system.bonuses.mwak.damage',type:'add',value:'2'});prepareTurnCostIcon(e,{game});assert.equal(e.showIcon,2);assert.equal(describeTurnCostEffect(e,{game}),null);
  }
});
test('same names, foreign IDs/origins, actual conditions, missing consumers and upgraded versions remain visible',()=>{
  for(const mutate of [e=>e.id='foreign',e=>e.origin='Actor.other',e=>e.statuses.add('poisoned'),e=>e.system.changes[0].value='@abilities.str.mod']){
    const e=effect();mutate(e);assert.equal(describeTurnCostEffect(e,{game}),null);
  }
  assert.equal(describeTurnCostEffect(effect(),{game:{...game,version:'14.999'}}),null);
});
