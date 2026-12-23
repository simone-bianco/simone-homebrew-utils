import {supportsFeature} from './compatibility.js';
export const REACTION_EXPIRY_SETTING = 'midiReactionTurnExpiry';

/** Midi14.0.12 deletes its default reaction marker at turn start. Core14 expiry
 * simultaneously updates it. Adapt the fresh marker via Midi's awaited public hook;
 * no vendor patches, stale-update retries or existing-effect migration. */
export function prepareReactionExpiry(actor, effect, {game = globalThis.game} = {}) {
  if (!supportsFeature('reactionExpiry',game) || game.system?.id !== 'dnd5e' || game.modules.get('times-up')?.active) return false;
  const reset = actor?.getFlag?.('midi-qol', 'actions')?.reactionsReset;
  if (reset && reset !== 'turn') return false;
  const special = effect?.flags?.dae?.specialDuration ?? [];
  // Prepared indefinite duration.value is NaN in V14; validate serialized source.
  const duration = effect?._source?.duration ?? effect?.duration;
  const native = duration?.expiry === 'targetStart';
  const legacy = duration?.expiry == null && special.includes('turnStart');
  if (effect?.id !== 'dnd5ereaction000' || effect.origin !== actor?.uuid
    || (!native && !legacy) || duration.value != null
    || !effect.system?.changes?.some(c => c.key === 'flags.midi-qol.actions.reaction')) return false;
  // This hook precedes DAE's pre-create migration of turnStart to targetStart.
  effect.updateSource({'duration.expiry': null,
    'flags.dae.specialDuration':special.filter(value => value !== 'turnStart')});
  return true;
}

export function installReactionExpiryAdapter() {
  return globalThis.Hooks.on('midi-qol.preSetReactionUsed', (actor, effect) => {
    if (globalThis.game.settings.get('simone-homebrew', REACTION_EXPIRY_SETTING) === true)
      prepareReactionExpiry(actor, effect);
    // Notification contract: never return false (which would veto the reaction).
  });
}
