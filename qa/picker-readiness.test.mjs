import test from 'node:test';
import assert from 'node:assert/strict';
import { createPickerApi } from '../scripts/core/picker-api.js';
import {getAudioCatalog,hydrateAudioCatalog} from '../scripts/pickers/audio/audio-catalog.js';
import {pathToCategory} from '../scripts/pickers/audio/audio-catalog-utils.js';

test('Magic Spell auto location indexes only canonical OGG themes, deduplicates paths and reuses shared metadata',async()=>{
 const previous={game:globalThis.game,foundry:globalThis.foundry};let browses=0;
 try{
 globalThis.game={modules:new Map(),user:{getFlag:()=>[],flags:{}}};
 globalThis.foundry={applications:{apps:{FilePicker:{browse:async(_source,path)=>{
  browses++;
  if(path==='sounds/magic-spell')return {files:['sounds/magic-spell/demo.mp3'],dirs:['sounds/magic-spell/fire','sounds/magic-spell/holy']};
  if(path.endsWith('/fire'))return {files:['sounds/magic-spell/fire/fire_spell_cast_01.ogg','sounds/magic-spell/fire/fire_spell_cast_01.ogg','sounds/magic-spell/fire/alternate.wav'],dirs:[]};
  return {files:['sounds/magic-spell/holy/holy_spell_heal_loop_01.ogg'],dirs:[]};
 }}}}};
 await Promise.all([hydrateAudioCatalog(),hydrateAudioCatalog()]);
 const location=getAudioCatalog().locations.find(l=>l.id==='magic-spell');
 assert.equal(location.label,'Magic Spell — Leonardo Calvo');assert.equal(location.sounds.length,2);
 assert.equal(browses,3,'one hydration traverses the bounded theme tree once');
 assert.ok(location.sounds.every(s=>s.path.endsWith('.ogg')&&s.source==='magic-spell'));
 assert.equal(new Set(location.sounds.map(s=>s.id)).size,2);
 assert.ok(location.sounds.find(s=>s.path.includes('/fire/')).tags.includes('fire'));
 assert.equal(pathToCategory(location.sounds[0].path),'Magic Spell / Fire');
 assert.ok(Object.isFrozen(location));
 }finally{Object.assign(globalThis,previous);}
});

test('public picker function presence is not confused with loaded module readiness', () => {
  const notices = [];
  const api = createPickerApi({animation: null}, {notify: text => notices.push(text)});
  assert.equal(typeof api.setupAnimationPicker, 'function');
  assert.equal(api.version, 1);
  assert.equal(api.readiness('animation').ready, false);
  assert.equal(api.setupChecked('animation', {}).success, false);
  assert.equal(notices.length, 1);
  assert.match(notices[0], /animation picker is unavailable/);
});

test('each existing Core picker is delegated once with exact caller arguments', () => {
  const calls = [];
  const container = {}, options = {callerModuleId: 'simone-spell-forge'};
  const modules = {audio: {setupAudioPicker: (...x) => calls.push(['audio', ...x])},
    animation: {setupAnimationPicker: (...x) => calls.push(['animation', ...x])},
    icon: {setupIconPicker: (...x) => calls.push(['icon', ...x])}};
  const api = createPickerApi(modules);
  assert.equal(api.setupAudioPicker(container, options), undefined);
  assert.equal(api.setupAnimationPicker(container, options), undefined);
  assert.equal(api.setupIconPicker(container), undefined);
  assert.deepEqual(calls, [['audio', container, options], ['animation', container, options], ['icon', container]]);
  assert.ok(Object.isFrozen(api));
});

test('setup exception is explicit and does not render sensitive picker arguments', () => {
  const notices = [], privateMedia = {path: '/private/token-secret.webm'};
  const api = createPickerApi({audio: {setupAudioPicker() { throw new Error('private path'); }}}, {notify: m => notices.push(m)});
  const result = api.setupChecked('audio', {}, privateMedia);
  assert.equal(result.code, 'CORE_PICKER_SETUP_FAILED');
  assert.equal(result.success, false);
  assert.doesNotMatch(notices.join(), /token-secret|private path/);
});

test('animation catalog and invalidation remain Core-owned and preserve successful result shape', () => {
  const catalog = {categories: ['existing'], totalEffects: 12}; let clears = 0;
  const api = createPickerApi({animation: {setupAnimationPicker() {}, getAnimationCatalog: () => catalog, invalidateAnimationCatalog() { clears++; }}});
  assert.equal(api.getAnimationCatalog(), catalog);
  assert.equal(api.invalidateAnimationCatalog().success, true);
  assert.equal(clears, 1);
  assert.equal(api.readiness('unknown').ready, false);
});

test('unavailable catalog is visibly empty and readiness remains false', () => {
  const notices = [];
  const api = createPickerApi({}, {notify: m => notices.push(m)});
  assert.deepEqual(api.getAnimationCatalog(), {categories: [], totalEffects: 0});
  assert.equal(api.readiness('animation').ready, false);
  assert.equal(notices.length, 1);
});

test('new setupChecked reports success synchronously without changing the legacy entrypoints', () => {
  let count = 0;
  const api = createPickerApi({audio: {setupAudioPicker() { count++; }}});
  assert.deepEqual(api.setupChecked('audio', {}), {success: true, code: 'CORE_PICKER_READY', kind: 'audio'});
  assert.equal(count, 1);
});

test('audio preview awaits native Sound and cancels playback that resolves after close', async () => {
  const previous = {game:globalThis.game, foundry:globalThis.foundry};
  const listeners = {}; let resolvePlay, stops = 0;
  class App {
    element = {addEventListener:(name,fn)=>listeners[name]=fn,querySelectorAll:()=>[]};
    async _onRender() {} render() {} async close() {}
  }
  try {
    globalThis.foundry = {applications:{api:{ApplicationV2:App,HandlebarsApplicationMixin:base=>base}}};
    globalThis.game = {user:{getFlag:()=>[]},audio:{play:()=>new Promise(resolve=>{resolvePlay=resolve;})}};
    const {AudioPicker} = await import('../scripts/pickers/audio/audio-picker.js');
    const picker = new AudioPicker(); await picker._onRender({},{});
    const click = () => listeners.click({preventDefault(){},stopPropagation(){},stopImmediatePropagation(){},
      target:{closest:selector=>selector==='[data-preview-audio]'?{closest:()=>({dataset:{audioId:'test',audioPath:'sounds/test.ogg'}})}:null}});
    click(); resolvePlay({playing:true,stop(){stops++;}}); await new Promise(resolve=>setImmediate(resolve));
    await picker.close(); assert.equal(stops,1,'resolved Sound is stopped on close');
    const pending = new AudioPicker(); await pending._onRender({},{}); click(); await pending.close();
    resolvePlay({playing:true,stop(){stops++;}}); await new Promise(resolve=>setImmediate(resolve));
    assert.equal(stops,2,'late Sound is stopped instead of escaping a closed picker');
  } finally { Object.assign(globalThis,previous); }
});
