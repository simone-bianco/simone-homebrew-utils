import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import vm from 'node:vm';
import {withVision5eLOS, visibilityContract, installVisibilityCompatibility} from '../scripts/core/visibility-compat.js';

const gameFixture = () => ({version: '14.368', system: {id: 'dnd5e', version: '5.3.3'},
  modules: new Map([['midi-qol', {active: true, version: '14.0.12'}],
    ['vision-5e', {active: true, version: '3.2.2'}]]), settings: {get: () => true}});

test('exact installed compatibility boundary, including inactive/3D/upgrade controls', () => {
  assert.equal(visibilityContract(gameFixture()), true);
  const local = gameFixture();local.modules.get('midi-qol').version='14.0.12-simone.1';
  assert.equal(visibilityContract(local),false);
  globalThis.MidiQOL={attackOutcomeInterventions:{version:1}};
  assert.equal(visibilityContract(local),true);
  delete globalThis.MidiQOL;
  for (const change of [g => g.version = '14.369', g => g.system.version = '5.3.4',
    g => g.modules.get('vision-5e').active = false,
    g => g.modules.get('vision-5e').version = '3.2.3',
    g => g.modules.get('midi-qol').version = '14.0.13',
    g => g.modules.set('levels-3d-preview', {active: true})]) {
    const game = gameFixture(); change(game); assert.equal(visibilityContract(game), false);
  }
});

test('cache isolation, argument preservation, sync result/exception and no-cache fast path', () => {
  const source = {getLOS() {}}, other = {}, mode = {}, point = {};
  const config = {object: {}, level: {}, tests: [{point, los: new Map([[source, true], [other, false]])}]};
  const delegate = (s, m, c) => {
    assert.equal(s, source); assert.equal(m, mode); assert.equal(c.object, config.object);
    assert.equal(c.level, config.level); assert.equal(c.tests[0].point, point);
    assert.equal(c.tests[0].los.has(source), false); assert.equal(c.tests[0].los.get(other), false);
    c.tests[0].los.set(source, false); return false;
  };
  assert.equal(withVision5eLOS(delegate, source, mode, config), false);
  assert.equal(config.tests[0].los.get(source), true);
  assert.equal(withVision5eLOS((_s, _m, c) => c, source, {enabled: false}, config), config);
  const error = Error('delegate failed');
  assert.throws(() => withVision5eLOS(() => {throw error;}, source, mode, config), e => e === error);
  assert.equal(config.tests[0].los.get(source), true);
  config.tests[0].los.delete(source);
  assert.equal(withVision5eLOS((_s, m, c) => {
    c.tests[0].los.set(source, true);
    return c;
  }, source, mode, config), config);
  assert.equal(config.tests[0].los.get(source), true);
  assert.equal(withVision5eLOS((_s, _m, c) => c, source, mode, config), config,
    'verified LOS populated by an earlier wrapped mode in the same pass is reused without cloning');
});

// Execute exact installed core cache consumer and Vision5e basicSight subclass.
// Geometry/range/status inputs are controlled here; canvas remains a separate live gate.
function installedMode() {
  const core = readFileSync(new URL('../../../../../foundryvtt/client/canvas/perception/detection-mode.mjs', import.meta.url), 'utf8');
  const vision = readFileSync(new URL('../../vision-5e/script.js', import.meta.url), 'utf8');
  const start = core.indexOf('  _testLOS(visionSource, mode, target, test) {');
  const end = core.indexOf('\n  /* -------------------------------------------- */', start);
  assert.ok(start > 0 && end > start);
  const subclass = vision.slice(vision.indexOf('class DetectionModeDarkvision extends'), vision.indexOf('const{Token:B}'));
  assert.ok(subclass.endsWith('}'));
  class Token {constructor(statuses = []) {this.document = {hasStatusEffect: s => statuses.includes(s)};}}
  const context = {V: Token, CONFIG: {specialStatusEffects: new Proxy({}, {get: (_o, key) => key})}};
  const factory = vm.runInNewContext(`(Token => {
    class DetectionMode {
      static DETECTION_TYPES = {SIGHT: 1};
      constructor(data) {Object.assign(this, data); this.walls = this.angle = true;}
      static _testCollision(source, test, polygon) {return test.blocked || !polygon.contains(test.point.x, test.point.y);}
      ${core.slice(start, end)}
      testVisibility(source, mode, config) {
        return mode.enabled && this._canDetect(source, config.object)
          && config.tests.some(t => t.inRange !== false && this._testLOS(source, mode, config.object, t));
      }
    }
    ${subclass}
    return new DetectionModeDarkvision();
  })`, context);
  return {mode: factory(Token), Token};
}

const installedSources = ['../../../../../foundryvtt/client/canvas/perception/detection-mode.mjs', '../../vision-5e/script.js']
  .every(path => existsSync(new URL(path, import.meta.url)));
test('installed core/Vision5e: reproduce precached false positive, preserve darkness/Devils Sight/status/range',
  {skip: installedSources ? false : 'Installed Foundry/Vision5e source unavailable in standalone Core checkout'}, () => {
  const {mode, Token} = installedMode();
  const polygon = visible => ({contains: () => visible});
  const source = {object: new Token(), data: {angle: 360}, los: polygon(false), getLOS: () => polygon(true)};
  const config = {object: new Token(), tests: [{point: {x: 50, y: 0}, los: new Map([[source, true]])}]};
  const settings = {enabled: true};
  const original = mode.testVisibility.bind(mode);
  assert.equal(original(source, settings, config), true, 'baseline reproduces magic darkness bypass');
  assert.equal(withVision5eLOS(original, source, settings, config), false);
  source.los = polygon(true);
  assert.equal(withVision5eLOS(original, source, settings, config), true, 'ordinary darkvision/light');
  config.tests[0].blocked = true;
  assert.equal(withVision5eLOS(original, source, settings, config), false, 'collision is still delegated');
  config.tests[0].blocked = false; source.los = polygon(false);
  source.object = new Token(['DEVILS_SIGHT']);
  assert.equal(withVision5eLOS(original, source, settings, config), true);
  config.tests[0].inRange = false;
  assert.equal(withVision5eLOS(original, source, settings, config), false);
  config.tests[0].inRange = true;
  config.object = new Token(['INVISIBLE']);
  assert.equal(withVision5eLOS(original, source, settings, config), false);
  config.object = new Token(); source.object = new Token(['BLINDED', 'DEVILS_SIGHT']);
  assert.equal(withVision5eLOS(original, source, settings, config), false);
});

test('one install, disabled no-op, guards, and atomic rollback of partial registrations', () => {
  const names = {basicSight: 'DetectionModeDarkvision', lightPerception: 'DetectionModeLightPerception',
    devilsSight: 'DetectionModeDevilsSight', seeAll: 'DetectionModeTruesight', thermalVision: 'DetectionModeThermalVision'};
  const modes = Object.fromEntries(Object.entries(names).map(([id, name]) => [id,
    {constructor: {name}, testVisibility() {}}]));
  const game = gameFixture(), config = {Canvas: {detectionModes: modes}}, calls = [], callbacks = [];
  const wrapper = {register: (...args) => {calls.push(args[1]); callbacks.push(args[2]);}, unregister() {}};
  const api = installVisibilityCompatibility({game, config, wrapper});
  assert.equal(installVisibilityCompatibility({game, config, wrapper}), api); assert.equal(calls.length, 5);
  game.settings.get = () => false;
  const input = {tests: []};
  assert.equal(callbacks[0].call(modes.basicSight, (_s, _m, c) => c, {}, {}, input), input);
  assert.equal(api.diagnostics().calls, 0);
  const removed = []; let registered = 0;
  assert.throws(() => installVisibilityCompatibility({game: gameFixture(), config, wrapper: {
    register() {if (++registered === 3) throw Error('conflict');}, unregister: (_id, path) => removed.push(path)
  }}), /conflict/);
  assert.deepEqual(removed, calls.slice(0, 2).reverse());
});
