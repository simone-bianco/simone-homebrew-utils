import {verifiedMidiBuild} from './midi-version.js';

const LEGACY = ['14.368', '5.3.3'];
const CURRENT = ['14.370', '6.0.6'];
export const HOMEBREW_FEATURES = Object.freeze([
  'concentration', 'visibility', 'gwmToggle', 'effectPresentation', 'statusCreation',
  'worgSave', 'turnCosts', 'reactionExpiry', 'animationSequencing', 'importPriority',
  'combatRender', 'videoPlayback', 'scrollingText', 'targetHighlight'
]);
const dependencies = {
  concentration: {'midi-qol': '14.6.8'},
  gwmToggle: {'midi-qol': '14.6.8', 'midi-item-showcase-community': '2.0.2'},
  worgSave: {'midi-qol': '14.6.8', plutonium: '2.20.2.v14'},
  turnCosts: {'midi-qol': '14.6.8'},
  animationSequencing: {'midi-qol': '14.6.8', autoanimations: '8.0.6', sequencer: '4.3.0'}
};
const unavailable = {
  gwmToggle: 'MISC 2.0.2 / Midi 14.6.8 can create duplicate GWM toggle markers and leave one after deactivation; provider must be fixed before this adapter is qualified.',
  visibility: 'Midi 14.6.8 caches level/surface collisions: the legacy LOS replacement is not verified for these blockers; native visibility retained.',
  reactionExpiry: 'Midi 14.6.8 removeReactionUsed does not delete the marker on normal reset: native expiry must remain enabled.',
  combatRender: 'Fixed in Foundry 14.370: renderData.find now falls back to an empty object; no wrapper needed.',
  importPriority: 'Plutonium 2.20.2.v14 importComplete producer/summary contract not verified; automatic Forge replacement inactive.'
};

/** Version support is distinct from successful installation and live verification. */
export function featureContract(feature, game = globalThis.game) {
  const no = reason => ({supported: false, reason});
  if (!HOMEBREW_FEATURES.includes(feature)) return no('Unknown compatibility feature.');
  const pair = [game?.version, game?.system?.version];
  const current = CURRENT.every((v, i) => pair[i] === v);
  const legacy = LEGACY.every((v, i) => pair[i] === v);
  const coreOnly = ['combatRender', 'videoPlayback', 'scrollingText', 'targetHighlight'].includes(feature);
  if (coreOnly ? ![LEGACY[0], CURRENT[0]].includes(pair[0])
    : !(legacy || current) || (current && game?.system?.id !== 'dnd5e'))
    return no(`Unverified runtime: Foundry ${pair[0] ?? 'missing'}, ${game?.system?.id ?? 'system'} ${pair[1] ?? 'missing'}.`);
  if (pair[0] === CURRENT[0] && unavailable[feature]) return no(unavailable[feature]);
  if (current) for (const [id, version] of Object.entries(dependencies[feature] ?? {})) {
    const module = game?.modules?.get?.(id);
    if (module?.active !== true || module.version !== version)
      return no(`${id} requires active verified build ${version}; found ${module?.version ?? 'missing'} (${module?.active ? 'active' : 'inactive'}).`);
  }
  if (legacy && ['concentration', 'visibility', 'reactionExpiry', 'animationSequencing'].includes(feature)
    && !verifiedMidiBuild(game)) return no('Unverified legacy Midi build/capability.');
  if (legacy && feature === 'animationSequencing'
    && (game?.system?.id !== 'dnd5e' || game.modules?.get?.('autoanimations')?.active !== true
      || game.modules.get('autoanimations').version !== '7.1.3'
      || game.modules.get('midi-qol')?.active !== true)) return no('Legacy sequencing requires active AA 7.1.3 and verified Midi.');
  return {supported: true, reason: null};
}
export const supportsFeature = (feature, game) => featureContract(feature, game).supported;

export function runtimeContract(feature, game = globalThis.game, env = globalThis) {
  const no = reason => ({ready:false, reason});
  if (game?.version !== CURRENT[0]) return {ready:true, reason:null};
  const {CONFIG:config, libWrapper:wrapper, Hooks:hooks} = env;
  const wrappers = ['concentration','statusCreation','effectPresentation','videoPlayback','scrollingText'];
  if (wrappers.includes(feature) && typeof wrapper?.register !== 'function') return no('libWrapper.register unavailable.');
  const hooked = ['concentration','statusCreation','worgSave','gwmToggle','effectPresentation','animationSequencing','targetHighlight'];
  if (hooked.includes(feature) && typeof hooks?.on !== 'function') return no('Hooks.on unavailable.');
  if (feature === 'concentration' && (typeof game.system?.dataModels?.actor?.AttributesFields?.onUpdateHP !== 'function'
    || typeof config?.Actor?.documentClass?.prototype?.rollConcentration !== 'function'
    || !config?.queries || typeof env.fromUuidSync !== 'function'
    || typeof env.MidiQOL?.configSettings !== 'function')) return no('Concentration HP/roll/query/Midi API changed or unavailable.');
  if (feature === 'statusCreation' && (typeof config?.ActiveEffect?.documentClass?.createDocuments !== 'function'
    || !Array.isArray(config?.statusEffects))) return no('ActiveEffect.createDocuments/statusEffects API unavailable.');
  if (['effectPresentation','turnCosts'].includes(feature)
    && (typeof config?.Actor?.documentClass?.prototype?.prepareDerivedData !== 'function'
      || typeof config?.Actor?.documentClass?.prototype?.allApplicableEffects !== 'function')) return no('Actor effect preparation API unavailable.');
  if (feature === 'animationSequencing') {
    if (typeof env.Sequencer?.Database?.entryExists !== 'function') return no('Sequencer.Database.entryExists unavailable.');
    if (typeof game.settings?.get !== 'function') return no('AA settings API unavailable.');
    if (game.settings.get('autoanimations','playonDamageCore') === true
      || game.settings.get('autoanimations','playonmiss') === false)
      return no('AA requires playonDamageCore=false and playonmiss=true; user settings preserved.');
  }
  if (feature === 'videoPlayback' && typeof env.foundry?.helpers?.media?.VideoHelper?.prototype?.play !== 'function')
    return no('VideoHelper.play unavailable.');
  if (feature === 'scrollingText' && typeof env.foundry?.canvas?.animation?.CanvasAnimation?.terminateAnimation !== 'function')
    return no('CanvasAnimation.terminateAnimation unavailable.');
  if (feature === 'targetHighlight' && (typeof env.PIXI?.Graphics !== 'function'
    || typeof env.foundry?.canvas?.containers?.PreciseText !== 'function')) return no('PIXI/PreciseText unavailable.');
  return {ready:true, reason:null};
}

/** Optional adapter failure cannot prevent the shared Core from becoming ready. */
export function createCompatibilityDiagnostics(game = globalThis.game, env = globalThis) {
  const states = new Map();
  return Object.freeze({
    install(feature, install, {enabled = true} = {}) {
      const contract = featureContract(feature, game);
      if (!contract.supported || !enabled) {
        states.set(feature, {installed: false, reason: contract.reason ?? 'Disabled by user setting.'});
        return null;
      }
      try {
        const runtime = runtimeContract(feature, game, env);
        if (!runtime.ready) {states.set(feature, {installed:false,reason:runtime.reason});return null;}
        const value = install();
        states.set(feature, {installed: value != null && value !== false,
          reason: value != null && value !== false ? null : 'Required runtime API unavailable or adapter already installed.'});
        return value;
      } catch (error) {
        states.set(feature, {installed: false, reason: String(error?.message ?? error)});
        console.error(`[Simone Core][${feature}] Optional adapter failed`, error);
        return null;
      }
    },
    diagnostics: () => Object.fromEntries(HOMEBREW_FEATURES.map(feature => [feature, {
      ...featureContract(feature, game), ...states.get(feature),
      installed: states.get(feature)?.installed ?? false,
      enabled: feature === 'visibility' ? game?.settings?.get?.('simone-homebrew','midiVision5eLOS') === true
        : feature === 'reactionExpiry' ? game?.settings?.get?.('simone-homebrew','midiReactionTurnExpiry') === true
          : states.get(feature)?.installed ?? false,
      liveVerified: false
    }]))
  });
}
