import test from 'node:test';
import assert from 'node:assert/strict';
import {isRedundantStatusMirror,prepareStatusMirrorIcon} from '../scripts/core/status-presentation.js';
const config={statusEffects:[{id:'grappled',_id:'stock'}]};
const mirror=()=>({id:'stock',active:true,statuses:new Set(['grappled']),showIcon:2,_source:{showIcon:2},duration:{value:null,expiry:null},system:{changes:[]},flags:{dae:{autoCreated:true}}});
const concrete=()=>({id:'net',active:true,statuses:new Set(['grappled']),showIcon:2,flags:{}});
test('one icon for an active concrete status; its native DAE mirror survives and becomes visible when orphaned',()=>{
  const e=mirror(),owner=concrete(),before=JSON.stringify(e._source);
  assert.equal(isRedundantStatusMirror(e,[e,owner],{config}),true);
  prepareStatusMirrorIcon(e,[e,owner],{config});assert.equal(e.showIcon,0);assert.equal(JSON.stringify(e._source),before);assert.equal(e.active,true);
  owner.active=false;prepareStatusMirrorIcon(e,[e,owner],{config});assert.equal(e.showIcon,2);
  owner.active=true;e._source.duration={value:null,expiry:null};e.duration.value=Infinity;
  assert.equal(isRedundantStatusMirror(e,[e,owner],{config}),true,'V14 prepares an indefinite duration as Infinity; the canonical source remains null');
});

test('native implied statuses hide both stock paralysis mirrors without hiding independent conditions',()=>{
 const config={statusEffects:[{id:'paralyzed',_id:'paralyzed',statuses:['incapacitated']},{id:'incapacitated',_id:'incapacitated'}]};
 const parent={...concrete(),statuses:new Set(['paralyzed'])};
 const paralysis={...mirror(),id:'paralyzed',statuses:new Set(['paralyzed','incapacitated'])};
 const incapacity={...mirror(),id:'incapacitated',statuses:new Set(['incapacitated'])};
 for(const e of [paralysis,incapacity])assert.equal(isRedundantStatusMirror(e,[parent,paralysis,incapacity],{config}),true);
 paralysis.statuses.add('prone');assert.equal(isRedundantStatusMirror(paralysis,[parent,paralysis],{config}),false);
 const independent={...parent,id:'other',origin:'Actor.b.Item.spell'};
 assert.equal(isRedundantStatusMirror(independent,[parent,independent],{config}),false);
 parent.active=false;assert.equal(isRedundantStatusMirror(incapacity,[parent,paralysis,incapacity],{config}),false);
});
test('custom, timed, overlay, unmatched and unrepresented status documents stay visible',()=>{
  for(const change of [e=>e.origin='Actor.a.Item.x',e=>e.system.changes.push({key:'x'}),e=>e.duration.value=6,e=>e.flags.cat={},e=>e.flags.dae.specialDuration=['turnEnd'],e=>e.flags.core={overlay:true},e=>e.statuses.add('prone'),e=>e.id='foreign']){
    const e=mirror();change(e);assert.equal(isRedundantStatusMirror(e,[e,concrete()],{config}),false);
  }
  const e=mirror(),owner=concrete();owner.showIcon=0;assert.equal(isRedundantStatusMirror(e,[e,owner],{config}),false);
  owner.showIcon=2;owner.duration={expired:true};assert.equal(isRedundantStatusMirror(e,[e,owner],{config}),false);
});
