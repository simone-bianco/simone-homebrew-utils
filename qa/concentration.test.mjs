import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createConcentrationGuard} from '../scripts/core/concentration.js';

const native=fs.readFileSync(new URL('../../../systems/dnd5e/dnd5e.mjs',import.meta.url),'utf8');
const midi=fs.readFileSync((process.env.MIDI_TEST_BUNDLE ?? new URL('../../midi-qol/midi-qol.js',import.meta.url)),'utf8');
const start=native.indexOf('  static async onUpdateHP(changed, options, userId) {');
const method=native.slice(start,native.indexOf('\n  }',start)+4);
const from=midi.indexOf('async function processConcentrationRequestMessage(');
const consumer=midi.slice(from,midi.indexOf('\nfunction setRollOperatorEvaluated(',from));
const ID='simone-homebrew';
function fixture({remote=false,failUpdate=false}={}) {
  const rolls=[],errors=[],requests=[],clients=[];
  const actor={uuid:'Actor.test',concentration:{effects:new Set(['test'])},testUserPermission:()=>true,
    rollConcentration:async(...args)=>{rolls.push(args);return [{}];}};
  const user={id:'gm',isGM:true};
  for(const [index,userId] of (remote?['gm','player','player']:['gm','gm']).entries()) {
    const game={user:{...user,id:userId},modules:new Map([['midi-qol',{active:true}]])};
    const guard=createConcentrationGuard({clientId:`browser-client-${index}`,game,hooks:{on(){}},
      resolveActor:()=>actor,requestData:()=>({dc:10}),notify:m=>errors.push(m)});
    clients.push({game,guard});
  }
  globalThis.MidiQOL={configSettings:()=>({doConcentrationCheck:'chat'}),playerForActor:()=>remote?{
    id:'player',active:true,query:async(name,data)=>clients[1].guard.probe(data,{user})}:null};
  const message=()=>{
    const m={flags:{},author:user,speaker:{actor:'test'},uuid:`ChatMessage.${requests.length}`,
      updateSource(data){for(const [path,value] of Object.entries(data)){
        const [,module,key]=path.split('.');(this.flags[module]??={})[key]=value;
      }},async update(data){
        this.updateSource(data);
        // Simulate committed-but-ack-lost as well as duplicate listener delivery.
        await Promise.all(clients.flatMap(c=>[c.guard.updated(this,data),c.guard.updated(this,data)]));
        if(failUpdate)throw Error('ack lost');return this;
      }};
    clients[0].guard.prepare(m,{});requests.push(m);return m;
  };
  return {actor,clients,message,rolls,errors,requests};
}

test('two same-GM HP consumers preserve native side effects but only initiator challenges concentration',async()=>{
  const f=fixture(),calls=[];
  const context={applyFallProne:async()=>{},game:{userId:'gm',settings:{get:()=>false}},Hooks:{callAll:(...args)=>calls.push(args)}};
  const Fields=vm.runInNewContext(`(class {${method}})`,context);
  const actor={updateDowned:async()=>{},updateBloodied:async()=>{},_displayTokenEffect(){},getConcentrationDC:()=>10,
    challengeConcentration:()=>f.message()};
  const delta={system:{attributes:{hp:{value:29}}}},options={dnd5e:{hp:{value:33,temp:0}}};
  f.clients[0].guard.stampHp(actor,delta,options,'gm');
  await Promise.all(f.clients.map(c=>Fields.onUpdateHP.call({parent:actor,attributes:{hp:{value:29,temp:0,effectiveMax:40}}},
    delta,c.guard.hpOptions(options,'gm'),'gm')));
  assert.equal(f.requests.length,1);assert.equal(calls.length,2,'native damage hooks preserved on both clients');
  assert.equal(options.dnd5e.concentrationCheck,undefined,'shared options unchanged');
  await Promise.all(f.clients.flatMap(c=>[c.guard.created(f.requests[0]),c.guard.created(f.requests[0])]));
  assert.equal(f.rolls.length,1);
});

test('legacy installed Midi consumer cannot auto-execute a guarded request, even with simultaneous renders',async()=>{
  const f=fixture(),message=f.message();let legacyRolls=0;
  const run=vm.runInNewContext(`(${consumer})`,{MODULE_ID:'midi-qol',configSettings:{doConcentrationCheck:'chat'},
    preferredActiveGM:()=>({isSelf:true}),foundry:{utils:{getProperty:(o,p)=>p.split('.').reduce((v,k)=>v?.[k],o)}},
    playerForActor:()=>null,game:{actors:new Map([['test',{rollConcentration:()=>legacyRolls++}]])}});
  const html={querySelectorAll:()=>[{dataset:{action:'concentration',dc:'10',type:'midi-concentration'}}]};
  await Promise.all([run(message,html,{}),run(message,html,{})]);
  assert.equal(legacyRolls,0);await f.clients[0].guard.created(message);assert.equal(f.rolls.length,1);
});

test('two distinct damage requests stay distinct without an Actor cooldown',async()=>{
  const f=fixture();await Promise.all([f.clients[0].guard.created(f.message()),f.clients[0].guard.created(f.message())]);
  assert.equal(f.rolls.length,2);assert.equal(f.errors.length,0);
});

test('preferred player with two clients gets one selected executor; query probing does not roll',async()=>{
  const f=fixture({remote:true}),message=f.message();
  assert.equal(f.rolls.length,0);await f.clients[0].guard.created(message);
  assert.equal(message.flags[ID].concentration.executor,'browser-client-1');assert.equal(f.rolls.length,1);
  assert.equal(f.clients[2].guard.diagnostics().executed,0);
});

test('ambiguous assignment acknowledgment does not reroute or replay the save',async()=>{
  const f=fixture({failUpdate:true}),message=f.message();
  await f.clients[0].guard.created(message);await f.clients[0].guard.created(message);
  assert.equal(f.rolls.length,1);assert.equal(f.errors.length,1);
});

test('manual/no-check flags and unmarked operations retain original semantics',()=>{
  const f=fixture(),options={dnd5e:{concentrationCheck:false}};
  assert.equal(f.clients[1].guard.hpOptions(options,'gm'),options);
  f.clients[0].guard.stampHp(null,{system:{attributes:{hp:{value:1}}}},options,'gm');
  assert.equal(f.clients[0].guard.hpOptions(options,'gm').dnd5e.concentrationCheck,false);
});

test('permission loss and ended concentration cannot execute a save',async()=>{
  for(const permission of [true,false]){
    const f=fixture(),message=f.message();
    if(permission)f.actor.concentration.effects.clear();else f.actor.testUserPermission=()=>false;
    if(!permission)message.author={id:'player',isGM:false};
    await f.clients[0].guard.created(message);assert.equal(f.rolls.length,0);
  }
});
