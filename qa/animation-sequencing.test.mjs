import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createAnimationBarrier, installAnimationSequencing, guardAnimationAssets, weaponExtraNames} from '../scripts/core/animation-sequencing.js';

test('missing AA logical assets stop presentation without mutating recognition or mechanics', () => {
    const recognition = {primary:{video:{enableCustom:true,customPath:'jb2a.missing'},sound:{enable:true,file:'psfx.missing'}},
        source:{enable:false,video:{enableCustom:true,customPath:'jb2a.disabled'}}};
    const before = structuredClone(recognition), data = {item:{uuid:'Actor.A.Item.B'}}, warnings=[];
    guardAnimationAssets(data, recognition, {entryExists:()=>false}, value=>warnings.push(value));
    assert.equal(data.stopWorkflow,true); assert.deepEqual(recognition,before);
    assert.equal(warnings.length,1); assert.match(warnings[0],/jb2a.missing/); assert.match(warnings[0],/psfx.missing/);
    assert.doesNotMatch(warnings[0],/disabled/); assert.equal(data.item.uuid,'Actor.A.Item.B');
});
test('valid logical keys, physical files and inactive/3D-only assets are untouched', () => {
    const data={};guardAnimationAssets(data,{primary:{video:{enableCustom:true,customPath:'jb2a.present'},
        sound:{enable:true,file:'modules/sounds/laughter.mp3'}},levels3d:{data:{spritePath:'jb2a.unrelated'}}},
        {entryExists:key=>key==='jb2a.present'},()=>assert.fail('Unexpected warning'));
    assert.equal(data.stopWorkflow,undefined);
});

const provider = {flags: {cat: {macros: {roll: [{source: 'chris-premades', rules: '2014', identifier: 'sneak-attack'}]}}}};
const workflow = (uuid = 'Activity.attack') => ({activity: {uuid, hasAttack: true}, actor: {items: new Map([['feature', provider]])}});
function setup(options = {}) {
    const scheduled = new Map(); let id = 0;
    return {scheduled, barrier: createAnimationBarrier({schedule: fn => {scheduled.set(++id, fn); return id;},
        unschedule: key => scheduled.delete(key), ...options})};
}
function animation(barrier, wf, phase = 'rollAttackHook') {
    const data = {activity: wf.activity, [phase]: {}};
    barrier.capture(data);
    barrier.defer(data);
    return data;
}
test('animation waits for the post-reaction damage application boundary', async () => {
        const {barrier, scheduled} = setup(); const wf = workflow();
        barrier.begin(wf);
        const data = animation(barrier, wf);
        let played = false;
        const playback = Promise.allSettled(data.deferrals).then(() => {played = !data.stopWorkflow;});
        await Promise.resolve(); assert.equal(played, false);
        barrier.finish(wf); await playback;
        assert.equal(played, true); assert.equal(scheduled.size, 0);
});
test('abort and timeout suppress presentation without blocking mechanics', async () => {
    for (const reason of ['abort', 'timeout']) {
        const {barrier, scheduled} = setup(); const wf = workflow(); barrier.begin(wf);
        const data = animation(barrier, wf);
        if (reason === 'abort') {wf.aborted = true; barrier.finish(wf);}
        else [...scheduled.values()][0]();
        await Promise.allSettled(data.deferrals); assert.equal(data.stopWorkflow, true);
        barrier.finish(wf); assert.equal(data.stopWorkflow, true);
    }
});
test('miss/no damage releases at terminal cleanup; utility-only activities are untouched', async () => {
    const {barrier} = setup(); const miss = workflow(); barrier.begin(miss);
    const data = animation(barrier, miss); barrier.finish(miss);
    await Promise.allSettled(data.deferrals); assert.notEqual(data.stopWorkflow, true);
    const other = workflow('Activity.other'); other.activity.hasAttack = false; barrier.begin(other);
    assert.equal(animation(barrier, other).deferrals, undefined);
});
test('independent attacks do not share choices; overlapping Activity payloads fail closed', async () => {
    const {barrier} = setup(); const first = workflow('Activity.one'), second = workflow('Activity.two');
    barrier.begin(first); barrier.begin(second);
    const a = animation(barrier, first), b = animation(barrier, second);
    let finished = false; const pending = Promise.allSettled(b.deferrals).then(() => {finished = true;});
    barrier.finish(first); await Promise.allSettled(a.deferrals); assert.equal(finished, false);
    barrier.begin(workflow('Activity.two'));
    assert.equal(animation(barrier, second).stopWorkflow, true);
    barrier.finish(second); await pending;
});
test('capacity eviction suppresses pending animation; duplicate start/finish are idempotent', async () => {
    const {barrier, scheduled} = setup({capacity: 1}); const first = workflow();
    barrier.begin(first); barrier.begin(first); assert.equal(scheduled.size, 1);
    const data = animation(barrier, first); barrier.begin(workflow('Activity.other'));
    await Promise.allSettled(data.deferrals); assert.equal(data.stopWorkflow, true);
    barrier.finish(first); assert.equal(scheduled.size, 1);
});
test('installed AA consumer awaits deferrals before starting playback', async t => {
    const path = new URL('../../autoanimations/dist/autoanimations.js', import.meta.url);
    if (!fs.existsSync(path)) return t.skip('Installed AA source unavailable in standalone fork');
    const source = fs.readFileSync(path, 'utf8');
    // Execute the installed minified consumer's real awaited deferral boundary.
  const start = source.indexOf('if(Hooks.callAll("AutomatedAnimations-WorkflowStart",clonedData,animationData)');
  const end = source.indexOf('let newAnimationData;', start);
  assert.ok(start > 0 && end > start, 'AA deferral consumer changed: review the installed bundle');
  const boundary = source.slice(start, end);
  assert.match(boundary, /await Promise\.allSettled\(clonedData\.deferrals\)/);
  const debugName = boundary.match(/\(0,([A-Za-z0-9_$]+)\.debug\)/)?.[1];
  assert.ok(debugName, 'AA debug import boundary changed');
  const consumer = new (Object.getPrototypeOf(async function() {}).constructor)(
    'Hooks', 'clonedData', 'animationData', debugName, boundary + 'return "play";');
  const {barrier} = setup(); const wf = workflow(); barrier.begin(wf);
    const data = {activity: wf.activity, rollAttackHook: {}}; barrier.capture(data);
    let result; const pending = consumer({callAll: (_hook, payload) => barrier.defer(payload)}, data, {}, {debug(){}}).then(v => {result = v;});
    await Promise.resolve(); assert.equal(result, undefined);
    barrier.finish(wf); await pending; assert.equal(result, 'play');
});
test('installed CAT event cannot finalize before the optional damage chooser closes', async t => {
    const path = new URL('../../cat/dist/main.js.map', import.meta.url);
    if (!fs.existsSync(path)) return t.skip('Installed CAT source unavailable in standalone fork');
    const map = JSON.parse(fs.readFileSync(path, 'utf8'));
    const index = map.sources.findIndex(name => name.endsWith('/scripts/events/workflow.mjs'));
    assert.ok(index >= 0);
    const source = map.sourcesContent[index], start = source.indexOf('async function damageRollComplete(workflow)');
    const end = source.indexOf('\nasync function ', start + 1);
    assert.ok(start >= 0 && end > start);
    const passes = [];
    let choose;
    const choice = new Promise(resolve => {choose = resolve;});
    const context = vm.createContext({constants: {workflowPasses: {damageRoll: 'roll', damageRollBonuses: 'bonuses', damageRollComplete: 'complete'}},
        Events: {WorkflowEvent: class {constructor(pass) {this.pass = pass;} async run() {passes.push(this.pass);}}},
        weapon: {damageRollComplete: async () => {}}, optionalBonus: {damage: async () => {await choice;}}, manualRolls: {manualDamageRolls: async () => {}},
        game: {settings: {get: () => false}}});
    vm.runInContext(source.slice(start, end) + '\nglobalThis.run = damageRollComplete;', context);
    const pending = context.run({});
    await Promise.resolve(); await Promise.resolve();
    assert.equal(passes.includes('complete'), false);
    choose(); await pending; assert.equal(passes.at(-1), 'complete');
});

test('Shield final hit evidence replaces the native pre-reaction animation snapshot', async () => {
    const {barrier} = setup(); const wf = workflow();
    const first = {id: 'protected'}, second = {id: 'hit'};
    wf.targets = new Set([first, second]);
    wf.hitTargets = new Set([first, second]);
    barrier.begin(wf);
    const data = {activity: wf.activity, rollAttackHook: {}, hit: true, targets: [first, second]};
    barrier.capture(data); barrier.defer(data);
    wf.hitTargets.delete(first); // Shield changed the result while AA is waiting.
    barrier.finish(wf); await Promise.allSettled(data.deferrals);
    assert.deepEqual(data.hitTargets, [second]); assert.deepEqual(data.targets, [first, second]);
    assert.equal(data.hit, true);
    barrier.begin(wf); const miss = animation(barrier, wf);
    wf.hitTargets.clear(); barrier.finish(wf); await Promise.allSettled(miss.deferrals);
    assert.equal(miss.hit, false); assert.deepEqual(miss.hitTargets, []);
});

test('native area animation waits from targeting until the saving-throw workflow completes', async () => {
    const {barrier} = setup();
    const wf = {activity: {uuid: 'Activity.area', hasSave: true}};
    barrier.begin(wf);
    const data = {activity: wf.activity, isTemplate: true, templateData: {uuid: 'Scene.s.Region.area'}};
    barrier.capture(data); barrier.defer(data);
    let played = false;
    const pending = Promise.allSettled(data.deferrals).then(() => {played = !data.stopWorkflow;});
    await Promise.resolve(); assert.equal(played, false);
    barrier.finish(wf); await pending; assert.equal(played, true);
    assert.equal(data.templateData.uuid, 'Scene.s.Region.area');
});

test('installed Midi separates all awaited damage reactions from target application hooks', t => {
    const path = (process.env.MIDI_TEST_BUNDLE ?? new URL('../../midi-qol/midi-qol.js', import.meta.url));
    if (!fs.existsSync(path)) return t.skip('Installed Midi source unavailable');
    const source = fs.readFileSync(path, 'utf8');
    const start = source.indexOf('async function processDamageRoll(workflow, defaultDamageType)');
    const boundary = source.indexOf('const preDamageList = Object.values(damagePerActor);', start);
    const application = source.indexOf('await workflow?.callDamageHooksAndMacros(damageDetails, token);', boundary);
    const reaction = source.indexOf('await doReactions(token, workflow.tokenUuid', start);
    assert.ok(start >= 0 && reaction > start && boundary > reaction && application > boundary);
    assert.match(source.slice(start, reaction), /for \(let token of theTargets\)/);
    assert.match(source.slice(boundary, application), /for \(let token of theTargets\)/);
    assert.doesNotMatch(source.slice(boundary, application), /doReactions/);
});
test('generic integration releases after damage reactions, not DamageRollComplete; rerolls get a fresh barrier', async () => {
    const callbacks = new Map(), settings = new Map([['autoanimations.playonDamageCore', false], ['autoanimations.playonmiss', true]]);
    globalThis.game = {
        version: '14.370',
        system: {id: 'dnd5e', version: '6.0.6'},
        users: {activeGM: {isSelf: true}},
        settings: {
            get: (ns, key) => settings.get(`${ns}.${key}`),
            set: (ns, key, val) => {settings.set(`${ns}.${key}`, val); return Promise.resolve(val);}
        },
        modules: new Map([['sequencer', {active:true,version:'4.3.0'}], ['autoanimations', {active: true, version: '8.0.6'}], ['midi-qol', {active: true, version: '14.6.8'}]])
    };
    globalThis.Hooks = {on: (name, fn) => callbacks.set(name, fn)};
    assert.equal(installAnimationSequencing(), true);
    assert.equal(settings.get('autoanimations.playonDamageCore'), false);
    assert.equal(settings.get('autoanimations.playonmiss'), true);
    const wf = workflow();
    wf.actor.items.clear(); // No CPR binding is required by the general adapter.
    for (let attempt = 0; attempt < 2; attempt++) {
        callbacks.get('midi-qol.preAttackRollConfig')(wf);
        const data = {activity: wf.activity, rollAttackHook: {}};
        callbacks.get('aa.getRequiredData')(data);
        callbacks.get('AutomatedAnimations-WorkflowStart')(data);
        let played = false;
        const pending = Promise.allSettled(data.deferrals).then(() => {played = !data.stopWorkflow;});
        assert.equal(callbacks.has('midi-qol.DamageRollComplete'), false);
        await Promise.resolve(); assert.equal(played, false);
        assert.equal(callbacks.get('midi-qol.preTargetDamageApplication')({}, {workflow: wf}), undefined);
        await pending; assert.equal(played, true);
    }
});

test('weapon attacks always receive fallback extraNames, authoritative source token, and supersede mid-workflow rerolls', async () => {
    const {barrier} = setup();
    const attacker = {id: 'npc-token'}, target = {id: 'pc-token'};
    const item = {type: 'weapon', name: 'Spada Lunga', system: {identifier: 'spada-lunga', type: {baseItem: '', value: 'martialM'}}};
    const wf = {activity: {uuid: 'Activity.weapon', type: 'attack', hasAttack: true}, token: attacker, targets: new Set([target]), hitTargets: new Set()};
    barrier.begin(wf);
    const firstRoll = {activity: wf.activity, item, rollAttackHook: {}};
    barrier.capture(firstRoll); barrier.defer(firstRoll);
    assert.deepEqual(firstRoll.extraNames, ['spada lunga', 'longsword']);
    assert.equal(firstRoll.token, attacker);
    // Mid-workflow reroll before finish cancels the superseded roll and plays only the final miss roll.
    barrier.begin(wf);
    await Promise.allSettled(firstRoll.deferrals);
    assert.equal(firstRoll.stopWorkflow, true);
    const secondRoll = {activity: wf.activity, item, rollAttackHook: {}};
    barrier.capture(secondRoll); barrier.defer(secondRoll);
    barrier.finish(wf);
    await Promise.allSettled(secondRoll.deferrals);
    assert.notEqual(secondRoll.stopWorkflow, true);
    assert.equal(secondRoll.hit, false);
    assert.deepEqual(secondRoll.targets, [target]);
    assert.deepEqual(secondRoll.hitTargets, []);
    assert.equal(secondRoll.token, attacker);
    assert.deepEqual(weaponExtraNames({type: 'spell', name: 'Fire Bolt'}), []);
    assert.deepEqual(weaponExtraNames({type: 'weapon', name: 'Balestra Leggera', system: {identifier: 'light-crossbow', type: {baseItem: 'lightcrossbow', value: 'simpleR'}}}),
        ['lightcrossbow', 'light crossbow', 'longbow']);
});
