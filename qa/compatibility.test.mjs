import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HOMEBREW_FEATURES,featureContract,runtimeContract,createCompatibilityDiagnostics} from '../scripts/core/compatibility.js';
import {prepareReactionExpiry} from '../scripts/core/reaction-expiry.js';
import {visibilityContract} from '../scripts/core/visibility-compat.js';
import {verifiedGwmItem} from '../scripts/core/gwm-toggle-compat.js';
import {installConcentrationGuard} from '../scripts/core/concentration.js';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

function fixture() {
  const game={version:'14.370',system:{id:'dnd5e',version:'6.0.6'},settings:{get:()=>undefined},
    modules:new Map(Object.entries({'midi-qol':'14.6.8',autoanimations:'8.0.6',sequencer:'4.3.0',
      'midi-item-showcase-community':'2.0.2',plutonium:'2.20.2.v14','vision-5e':'3.2.3'})
      .map(([id,version])=>[id,{version,active:true}]))};
  const actor={rollConcentration(){},prepareDerivedData(){},allApplicableEffects(){}};
  const env={CONFIG:{queries:{},statusEffects:[],Actor:{documentClass:{prototype:actor}},
    ActiveEffect:{documentClass:{createDocuments(){}}}},libWrapper:{register(){}},Hooks:{on(){}},
    fromUuidSync(){},MidiQOL:{configSettings(){}},Sequencer:{Database:{entryExists(){}}},
    PIXI:{Graphics:class{}}};
  env.foundry={helpers:{media:{VideoHelper:class {play(){}}}}};
  env.foundry.canvas={animation:{CanvasAnimation:{terminateAnimation(){}}},containers:{PreciseText:class{}}};
  game.system.dataModels={actor:{AttributesFields:{onUpdateHP(){}}}};
  return {game,env};
}
const enabled=HOMEBREW_FEATURES.filter(f=>!['gwmToggle','visibility','reactionExpiry','combatRender','importPriority'].includes(f));
test('legacy sequencing retains its original AA/Midi boundary and rejects mixed baselines',()=>{
  const {game}=fixture();game.version='14.368';game.system.version='5.3.3';
  game.modules.get('midi-qol').version='14.0.12';
  assert.equal(featureContract('animationSequencing',game).supported,false);
  game.modules.get('autoanimations').version='7.1.3';
  assert.equal(featureContract('animationSequencing',game).supported,true);
  game.system.version='6.0.6';assert.equal(featureContract('animationSequencing',game).supported,false);
});
for(const feature of enabled) {
  test(`${feature}: current exact baseline accepted, unknown build rejected`,()=>{
    const {game,env}=fixture();assert.equal(featureContract(feature,game).supported,true);
    assert.equal(runtimeContract(feature,game,env).ready,true);
    game.version='14.371';assert.equal(featureContract(feature,game).supported,false);
    assert.ok(featureContract(feature,game).reason);
  });
}
for(const [feature,ids] of Object.entries({concentration:['midi-qol'],
  worgSave:['midi-qol','plutonium'],turnCosts:['midi-qol'],animationSequencing:['autoanimations','midi-qol','sequencer']})) {
  for(const id of ids) test(`${feature}: missing, inactive and upgraded ${id} rejected independently`,()=>{
    for(const change of [g=>g.modules.delete(id),g=>g.modules.get(id).active=false,g=>g.modules.get(id).version='99']) {
      const {game}=fixture();change(game);const result=featureContract(feature,game);
      assert.equal(result.supported,false);assert.match(result.reason,new RegExp(id));
      assert.equal(featureContract('statusCreation',game).supported,true);
    }
  });
}
test('system 2024 data never activates the legacy GWM adapter',()=>{
  const {game}=fixture();const item={type:'feat',system:{identifier:'great-weapon-master',source:{rules:'2014'}},
    flags:{dae:{macro:{command:'MISC.macros.features.greatWeaponMaster(params)'}}}};
  assert.equal(verifiedGwmItem(item,game),false);
  for(const rules of ['2024',undefined]){item.system.source.rules=rules;assert.equal(verifiedGwmItem(item,game),false);}
  game.system.id='other';assert.equal(featureContract('gwmToggle',game).supported,false);
});
test('retired/unverified adapters never mutate new native reaction or install LOS replacement',()=>{
  const {game}=fixture();for(const f of ['gwmToggle','visibility','reactionExpiry','combatRender','importPriority']) {
    assert.equal(featureContract(f,game).supported,false);assert.ok(featureContract(f,game).reason);
  }
  assert.equal(visibilityContract(game),false);
  assert.equal(prepareReactionExpiry({uuid:'Actor.test'}, {updateSource(){assert.fail('native expiry changed');}}, {game}),false);
});
const mutations={
  concentration:e=>e.CONFIG.Actor.documentClass.prototype.rollConcentration=null,
  statusCreation:e=>e.CONFIG.ActiveEffect.documentClass.createDocuments=null,
  effectPresentation:e=>e.CONFIG.Actor.documentClass.prototype.allApplicableEffects=null,
  turnCosts:e=>e.CONFIG.Actor.documentClass.prototype.prepareDerivedData=null,
  animationSequencing:e=>e.Sequencer.Database.entryExists=null,
  videoPlayback:e=>e.foundry.helpers.media.VideoHelper.prototype.play=null,
  scrollingText:e=>e.foundry.canvas.animation.CanvasAnimation.terminateAnimation=null,
  targetHighlight:e=>e.PIXI.Graphics=null,
  gwmToggle:e=>e.Hooks.on=null,
  worgSave:e=>e.Hooks.on=null
};
for(const [feature,mutate] of Object.entries(mutations)) test(`${feature}: API drift disables only its optional installation`,()=>{
  const {game,env}=fixture();mutate(env);const api=createCompatibilityDiagnostics(game,env);
  assert.equal(api.install(feature,()=>assert.fail('unsafe installation')),null);
  const state=api.diagnostics()[feature];assert.equal(state.installed,false);assert.ok(state.reason);
  assert.equal(state.liveVerified,false);assert.equal(featureContract('statusCreation',game).supported,true);
});
test('an optional exception is contained and a later independent adapter can install',()=>{
  const {game,env}=fixture(),api=createCompatibilityDiagnostics(game,env),before=console.error;console.error=()=>{};
  try{assert.equal(api.install('worgSave',()=>{throw Error('registration failed');}),null);}
  finally{console.error=before;}
  assert.equal(api.install('statusCreation',()=>({pendingCount:()=>0})).pendingCount(),0);
  assert.match(api.diagnostics().worgSave.reason,/registration failed/);
  assert.equal(api.diagnostics().statusCreation.installed,true);
  assert.equal(api.diagnostics().statusCreation.liveVerified,false);
});
test('AA incompatibility preserves settings and reports exactly why it is inactive',()=>{
  for(const key of ['playonDamageCore','playonmiss']) {
    const {game,env}=fixture();game.settings={get:(_ns,k)=>k===key?(key==='playonDamageCore'):undefined,set:()=>assert.fail('settings rewritten')};
    const api=createCompatibilityDiagnostics(game,env);
    assert.equal(api.install('animationSequencing',()=>assert.fail()),null);
    assert.match(api.diagnostics().animationSequencing.reason,/user settings preserved/);
  }
});
test('concentration installs a single HP boundary with native arguments and reports mutated API',()=>{
  const {game,env}=fixture();game.actors=new Map();const previous=globalThis.fromUuidSync;
  globalThis.fromUuidSync=()=>{};const registered=[];
  const wrapper={register:(...args)=>registered.push(args)};
  try {
    const api=installConcentrationGuard({game,hooks:env.Hooks,config:env.CONFIG,wrapper,clientId:'test-browser-123456'});
    assert.ok(api);assert.equal(registered.length,1);
    const options={dnd5e:{hp:{value:30}}},changed={system:{attributes:{hp:{value:20}}}};
    game.user={id:'gm'};let calls=0;
    const value=registered[0][2]((c,o,u)=>{calls++;assert.equal(c,changed);assert.equal(o,options);assert.equal(u,'gm');return 7;},changed,options,'gm');
    assert.equal(value,7);assert.equal(calls,1);
    game.system.dataModels.actor.AttributesFields.onUpdateHP=null;
    assert.equal(installConcentrationGuard({game,hooks:env.Hooks,config:env.CONFIG,wrapper}),null);
  } finally {globalThis.fromUuidSync=previous;}
});

const native=readFileSync(new URL('../../../systems/dnd5e/dnd5e.mjs',import.meta.url),'utf8');
const midi=readFileSync(new URL('../../midi-qol/midi-qol.js',import.meta.url),'utf8');
test('installed system and providers match the exact reviewed matrix',()=>{
  const system=JSON.parse(readFileSync(new URL('../../../systems/dnd5e/system.json',import.meta.url),'utf8'));
  assert.equal(system.version,'6.0.6');
  for(const [id,version] of fixture().game.modules) {
    const installed=JSON.parse(readFileSync(new URL(`../../${id}/module.json`,import.meta.url),'utf8'));
    assert.equal(installed.version,version.version,`${id} changed: re-audit its feature gates`);
  }
});
test('installed Midi retains awaited native clone hooks, GWM CE selector and stock turn-cost schema',()=>{
  assert.match(midi,/let item = this\.item\.clone\(\{\}, \{ keepId: true \}\)/);
  for(const event of ['preTargeting','preItemRoll','preItemRollV2'])
    assert.ok(midi.includes(`await callActivityHooks(this, "midi-qol.${event}"`),event);
  assert.match(midi,/useCE = this\.activity\.midiProperties\.autoCEEffects/);
  for(const key of ['reaction','reactionsUsed','reactionCombatRound','bonus','bonusActionsUsed','bonusActionCombatRound'])
    assert.ok(midi.includes(`flags.midi-qol.actions.${key}`),key);
  const misc=readFileSync(new URL('../../midi-item-showcase-community/dist/midi-item-showcase-community.mjs',import.meta.url),'utf8');
  assert.match(misc,/await sourceItem2\.setFlag\(MODULE_ID2, "greatWeaponMasterState", STATES\.get\(gwmState\)\)/);
  assert.match(misc,/greatWeaponMasterToggledOn: true/);
});
test('new Midi marker expiry remains native: the real reset does not unconditionally delete it',async()=>{
  const from=midi.indexOf('async function removeReactionUsed(actor, force = false)');
  const to=midi.indexOf('\nfunction hasUsedAction',from);
  assert.ok(from>0&&to>from);
  let updates=0;const actor={flags:{'midi-qol':{actions:{reaction:true}}},update:async()=>updates++};
  const execute=vm.runInNewContext(`(${midi.slice(from,to).trim()})`,{
    debugEnabled:0,MODULE_ID:'midi-qol',foundry:{data:{operators:{ForcedDeletion:class{}}}},
    queueActorEffects:()=>assert.fail('normal reset deleted native marker')
  });
  await execute(actor);assert.equal(updates,1);
  const {game}=fixture();assert.equal(prepareReactionExpiry(actor,{updateSource(){assert.fail();}},{game}),false);
});
test('Foundry 14.370 already tolerates another Combat update without a compatibility wrapper',async()=>{
  const source=readFileSync(new URL('../../../../../foundryvtt/client/applications/sidebar/tabs/combat-tracker.mjs',import.meta.url),'utf8');
  const start=source.indexOf('  async _onRender(context, options)');
  const method=source.slice(start,source.indexOf('\n  /* -------------------------------------------- */',start));
  assert.match(method,/renderData\.find[^\n]+\?\? \{\}/);
  const Class=vm.runInNewContext(`(class extends Base {${method}})`,{Base:class {async _onRender(){}}});
  const tracker=new Class();tracker.viewed={id:'viewed'};
  await tracker._onRender({}, {parts:['tracker'],renderContext:'updateCombat',renderData:[{_id:'other',turn:3}]});
});
test('installed native concentration uses the exact opt-out and modern roll configuration',()=>{
  const start=native.indexOf('  static async onUpdateHP(changed, options, userId)');
  const method=native.slice(start,native.indexOf('\n  }',start));
  assert.match(method,/options\.dnd5e\?\.concentrationCheck !== false/);
  assert.match(method,/userId === game\.userId/);
  assert.match(method,/changes\.total < 0/);
  const roll=native.slice(native.indexOf('  async rollConcentration(config={}, dialog={}, message={})'),native.indexOf('  async rollConcentration(config={}, dialog={}, message={})')+2000);
  assert.match(roll,/target: 10/);assert.match(roll,/config\.rolls/);
  assert.ok(midi.includes('data-type="midi-concentration"'));
  assert.ok(midi.includes('concentrationRolled'));
});

test('concentration registration failure removes its partial hooks/wrapper and publishes no query',()=>{
  const {game,env}=fixture();game.actors=new Map();const previous=globalThis.fromUuidSync;
  globalThis.fromUuidSync=()=>{};const listeners=new Map();let calls=0,removed=0;
  const hooks={on:(name,fn)=>{if(++calls===3)throw Error('hook failed');listeners.set(name,fn);},off:name=>listeners.delete(name)};
  const wrapper={register(){},unregister(){removed++;}};
  try {
    assert.throws(()=>installConcentrationGuard({game,hooks,wrapper,config:env.CONFIG}),/hook failed/);
    assert.equal(listeners.size,0);assert.equal(removed,1);
    assert.equal(env.CONFIG.queries['simone-homebrew.concentrationClient'],undefined);
  } finally {globalThis.fromUuidSync=previous;}
});
