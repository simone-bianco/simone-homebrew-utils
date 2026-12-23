import {supportsFeature} from './compatibility.js';
const ID = 'simone-homebrew';
export const VISIBILITY_SETTING = 'midiVision5eLOS';
const MODE_CLASSES = Object.freeze({
  basicSight: 'DetectionModeDarkvision',
  lightPerception: 'DetectionModeLightPerception',
  devilsSight: 'DetectionModeDevilsSight',
  seeAll: 'DetectionModeTruesight',
  thermalVision: 'DetectionModeThermalVision',
});
const installations = new WeakMap();

export function visibilityContract(game) {
  return supportsFeature('visibility',game) && game.system?.id === 'dnd5e'
    && game.modules.get('midi-qol')?.active === true
    && game.modules.get('vision-5e')?.active === true
    && game.modules.get('vision-5e')?.version === '3.2.2'
    && !game.modules.get('levels-3d-preview')?.active;
}

const verifiedLos = new WeakMap();

function hasUnverifiedLos(test, source) {
  if (!(test?.los instanceof Map) || !test.los.has(source)) return false;
  const verified = verifiedLos.get(test.los);
  return !(verified instanceof WeakMap && verified.has(source) && verified.get(source) === test.los.get(source));
}

function markVerifiedLos(losMap, source) {
  if (!(losMap instanceof Map) || !losMap.has(source)) return;
  let verified = verifiedLos.get(losMap);
  if (!verified) {
    verified = new WeakMap();
    verifiedLos.set(losMap, verified);
  }
  verified.set(source, losMap.get(source));
}

/** Midi's precache has wall/surface semantics, not Vision5e's darkness polygon.
 * Recompute via the registered mode, using call-local maps: never leak a sight
 * result into another sense or destroy a caller's cache. No rules implemented here.
 * Synchronous contract, including exceptions and the original Boolean result.
 */
export function withVision5eLOS(wrapped, source, mode, config) {
  if (mode?.enabled === false || typeof source?.getLOS !== 'function' || !Array.isArray(config?.tests)) {
    return wrapped(source, mode, config);
  }
  if (!config.tests.some(test => hasUnverifiedLos(test, source))) {
    const emptyMaps = config.tests
      .map(test => test?.los)
      .filter(los => los instanceof Map && !los.has(source));
    const result = wrapped(source, mode, config);
    for (const los of emptyMaps) markVerifiedLos(los, source);
    return result;
  }
  const tests = config.tests.map(test => {
    if (!hasUnverifiedLos(test, source)) return test;
    const los = new Map(test.los);
    los.delete(source);
    return {...test, los};
  });
  return wrapped(source, mode, {...config, tests});
}

export function installVisibilityCompatibility({game = globalThis.game,
  config = globalThis.CONFIG, wrapper = globalThis.libWrapper} = {}) {
  if (!game || !visibilityContract(game) || typeof wrapper?.register !== 'function') return null;
  if (installations.has(game)) return installations.get(game);
  const modes = config?.Canvas?.detectionModes;
  if (!Object.entries(MODE_CLASSES).every(([id, name]) => modes?.[id]?.constructor.name === name
    && typeof modes[id].testVisibility === 'function')) return null;
  const paths = [];
  let calls = 0;
  try {
    for (const id of Object.keys(MODE_CLASSES)) {
      const target = modes[id];
      const path = `CONFIG.Canvas.detectionModes.${id}.testVisibility`;
      wrapper.register(ID, path, function(original, source, mode, testConfig) {
        if (this !== target || !visibilityContract(game)
          || game.settings.get(ID, VISIBILITY_SETTING) !== true) return original(source, mode, testConfig);
        calls++;
        return withVision5eLOS(original, source, mode, testConfig);
      }, 'WRAPPER');
      paths.push(path);
    }
  } catch (error) {
    // A partially installed compatibility boundary is not a supported state.
    for (const path of paths.reverse()) wrapper.unregister(ID, path);
    throw error;
  }
  const api = Object.freeze({diagnostics: () => ({calls, modes: Object.keys(MODE_CLASSES),
    compatible: visibilityContract(game), enabled: game.settings.get(ID, VISIBILITY_SETTING) === true})});
  installations.set(game, api);
  return api;
}
