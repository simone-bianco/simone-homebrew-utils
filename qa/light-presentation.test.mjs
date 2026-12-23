import test from 'node:test';
import assert from 'node:assert/strict';
import {isRedundantLightCastOwner,prepareLightCastIcon} from '../scripts/core/light-presentation.js';
import {installGwmPresentation} from '../scripts/core/gwm-presentation.js';

function fixture(producer='simone-spell-forge') {
  const actor={documentName:'Actor',uuid:'Actor.caster'};
  const base={type:'base',parent:actor,active:true,origin:'Actor.caster.Item.light',statuses:new Set(),system:{changes:[]},showIcon:1,_source:{showIcon:1}};
  const root={...base,uuid:'Actor.caster.ActiveEffect.root',flags:{[producer]:{castId:'cast',lightCastOwner:{version:1,state:'active'}}}};
  const child={...base,uuid:'Actor.caster.ActiveEffect.child',flags:{dnd5e:{dependentOn:root.uuid},[producer]:{castId:'cast',light:{version:1,targetTokenUuid:'Scene.s.Token.caster'}}}};
  return {actor,root,child,effects:[root,child],producer};
}

test('ordinary Light and actionable held lights share one exact native icon/Tracker predicate',()=>{
  for(const producer of ['simone-spell-forge','simone-ability-forge']) {
    const f=fixture(producer);
    assert.equal(isRedundantLightCastOwner(f.root,f.effects,{tokenUuid:'Scene.s.Token.caster'}),true);
    assert.equal(isRedundantLightCastOwner(f.child,f.effects),false);
    assert.equal(isRedundantLightCastOwner(f.root,f.effects,{tokenUuid:'Scene.s.Token.twin'}),false);
    f.child.flags[producer].ownerActions={actions:[{id:'hurl'}]};
    assert.equal(isRedundantLightCastOwner(f.root,f.effects),true);
  }
});

test('foreign, orphan, cross-Actor, inactive, hidden, wrong-token and customized effects remain visible',()=>{
  const modifications=[
    f=>f.child.flags[f.producer].castId='another-cast',
    f=>f.child.flags.dnd5e.dependentOn='Actor.other.ActiveEffect.root',
    f=>f.child.parent={documentName:'Actor',uuid:'Actor.other'},
    f=>f.child.origin='Actor.other.Item.light',
    f=>f.child.active=false,
    f=>f.child.disabled=true,
    f=>f.child.isSuppressed=true,
    f=>f.child.duration={expired:true},
    f=>f.child.showIcon=0,
    f=>f.child.flags[f.producer].light.version=2,
    f=>delete f.child.flags[f.producer].light.targetTokenUuid,
    f=>f.effects.pop(),
    f=>f.root.flags[f.producer].lightCastOwner.state='preparing',
    f=>delete f.root.flags[f.producer].castId,
    f=>f.root.statuses.add('prone'),
    f=>f.root.system={changes:[{key:'system.attributes.ac.bonus',type:'add',value:1}]},
    f=>f.root.flags.core={overlay:true},
  ];
  for(const change of modifications) {const f=fixture();change(f);assert.equal(isRedundantLightCastOwner(f.root,f.effects),false);}
});

test('prepared icon projection is reversible with unchanged source, native lifetime and dependencies',()=>{
  const f=fixture(),source=JSON.stringify(f.root._source),flags=JSON.stringify(f.root.flags);
  prepareLightCastIcon(f.root,f.effects);
  assert.equal(f.root.showIcon,0);assert.equal(f.child.showIcon,1);assert.equal(f.root.active,true);
  assert.equal(JSON.stringify(f.root._source),source);assert.equal(JSON.stringify(f.root.flags),flags);
  f.child.disabled=true;prepareLightCastIcon(f.root,f.effects);assert.equal(f.root.showIcon,1);
  f.child.disabled=false;prepareLightCastIcon(f.root,f.effects);assert.equal(f.root.showIcon,0);
  prepareLightCastIcon(f.root,[f.root]);assert.equal(f.root.showIcon,1);
});

test('existing Actor preparation/icon-refresh integration projects Light without Document writes',()=>{
  const f=fixture(),callbacks=new Map();let prepare;
  f.actor.allApplicableEffects=()=>f.effects;
  installGwmPresentation({game:{version:'14.368',system:{version:'5.3.3'},modules:new Map()},
    wrapper:{register:(_id,_path,callback)=>{prepare=callback;}},hooks:{on:(id,callback)=>callbacks.set(id,callback)}});
  assert.equal(prepare.call(f.actor,()=>123),123);assert.equal(f.root.showIcon,0);
  let draws=0;f.child.disabled=true;
  callbacks.get('drawToken')({actor:f.actor,drawEffects:()=>{draws++;return Promise.resolve();}});
  assert.equal(f.root.showIcon,1);assert.equal(draws,1);
});
