import {supportsFeature} from './compatibility.js';
const MISC = 'midi-item-showcase-community';
const installations = new WeakSet();

export function verifiedGwmItem(item,game=globalThis.game) {
  return supportsFeature('gwmToggle',game)
    && game.modules?.get(MISC)?.active===true && game.modules.get(MISC).version==='2.0.2'
    && ['14.0.12','14.0.12-simone.1','14.6.8'].includes(game.modules.get('midi-qol')?.version)
    && (game.system.version !== '6.0.6' || item?.system?.source?.rules === '2014')
    && item?.type==='feat' && item.system?.identifier==='great-weapon-master'
    && item.flags?.dae?.macro?.command?.includes('MISC.macros.features.greatWeaponMaster(params)');
}

/** ActorDelta can inherit a marker whose origin still names the base Item.
 * Accept that origin only through its concrete token/base Actor and effect ID. */
export function gwmEffectOriginMatches(effect,item,game=globalThis.game) {
  if(effect?.origin===item?.uuid)return true;
  const actor=item?.actor,token=actor?.token,base=token?.baseActor;
  const baseItem=base?.items?.get(item?.id);
  return actor?.isToken===true&&token.actor===actor&&token.isLinked===false
    &&verifiedGwmItem(baseItem,game)&&effect?.origin===baseItem.uuid
    &&base.effects?.get(effect.id)?.origin===effect.origin;
}

function isGwmToggle(activity, game) {
  return verifiedGwmItem(activity?.item,game)
    && activity.identifier==='toggle' && activity.midiProperties?.toggleEffect===true;
}

/** MISC's imported Toggle has range Self but an empty affects.type. Normalize
 * only Midi's execution clone; do not convert range-Self cones or bonus attacks. */
export function prepareGwmSelfTarget(activity,{game=globalThis.game}={}) {
  if(!verifiedGwmItem(activity?.item,game))return;
  if(activity===activity.item?.actor?.items?.get(activity.item.id)?.system?.activities?.get(activity.id)) {
    throw Error('Great Weapon Master: attesa una copia di esecuzione per il targeting.');
  }
  // Midi14 consumes Activity.autoCEEffects, not the imported forceCEOff Item
  // flag. MISC already owns the bonus: auto matching the CE doubles -5/+10.
  activity.updateSource({'midiProperties.autoCEEffects':'none'});
  if(isGwmToggle(activity,game))activity.updateSource({'target.override':true,'target.affects.type':'self'});
}

/** Remove only the exact redundant stock CE during an explicit GWM use.
 * No name matching, world migration, hidden modifier or general CE cleanup. */
export async function removeDuplicateGwmCe(activity,{game=globalThis.game}={}) {
  if(!verifiedGwmItem(activity?.item,game)||activity.item.actor?.isOwner!==true)return;
  const actor=activity.item.actor;
  for(const effect of actor.effects?.values?.()??[]) {
    const ce=effect.flags?.['dfreds-convenient-effects'],changes=effect.system?.changes??[];
    if(ce?.ceEffectId!=='ce-great-weapon-master'||ce.isConvenient!==true||effect.origin
      ||Array.from(effect.statuses??[]).length||changes.length!==2||!changes.every(c=>c.type==='add')
      ||!changes.some(c=>c.key==='system.bonuses.mwak.attack'&&String(c.value)==='-5')
      ||!changes.some(c=>c.key==='system.bonuses.mwak.damage'&&String(c.value)==='+10'))continue;
    if(actor.effects.get(effect.id)!==effect)continue;
    await effect.delete();
    if(actor.effects.get(effect.id))throw Error('Great Weapon Master: rimozione del doppio provider rifiutata; utilizzo interrotto.');
  }
}

/** MISC owns the toggle/bonuses. Repair only its stale persisted toggle state
 * before the awaited native use; manual effect removal must not eat a click. */
export async function reconcileGwmToggle(activity, {game = globalThis.game} = {}) {
  const workflowItem = activity?.item, actor = workflowItem?.actor;
  // Midi prepares an Item clone for use. Confirm writes on the real owned
  // document, not that clone's stale flags after the native database update.
  const item = actor?.items?.get(workflowItem?.id);
  if (!verifiedGwmItem(item,game)
    || game.modules?.get(MISC)?.active !== true || game.modules.get(MISC).version !== '2.0.2'
    || !['14.0.12', '14.0.12-simone.1', '14.6.8'].includes(game.modules.get('midi-qol')?.version)
    || actor?.isOwner !== true || !item || item.uuid !== workflowItem.uuid || item.isOwner === false
    || item.type !== 'feat' || item.system?.identifier !== 'great-weapon-master'
    || activity.identifier !== 'toggle'
    || activity.midiProperties?.toggleEffect !== true
    || !item.flags?.dae?.macro?.command?.includes('MISC.macros.features.greatWeaponMaster(params)')) return;
  const state = item.getFlag(MISC, 'greatWeaponMasterState');
  if (![0, 1].includes(state)) return; // Prompt mode is a distinct provider mode.
  const on = Array.from(actor.effects?.values?.()??actor.effects??[]).some(effect => gwmEffectOriginMatches(effect,item,game)
    && effect.active === true && effect.getFlag(MISC, 'greatWeaponMasterToggledOn') === true);
  const expected = on ? 1 : 0;
  if (state === expected) return;
  await item.setFlag(MISC, 'greatWeaponMasterState', expected);
  if (actor.items.get(item.id)?.getFlag(MISC, 'greatWeaponMasterState') !== expected) {
    throw Error('Great Weapon Master: stato non salvato; utilizzo interrotto.');
  }
}

export function installGwmToggleCompatibility({game = globalThis.game, hooks = globalThis.Hooks} = {}) {
  if (!game || !supportsFeature('gwmToggle',game) || !hooks?.on || installations.has(game)) return false;
  installations.add(game);
  hooks.on('midi-qol.preTargeting', ({activity}) => {
    try { prepareGwmSelfTarget(activity,{game}); }
    catch(error) {
      console.error('[Simone Core][GWM]',error);
      globalThis.ui?.notifications?.error(error.message);
      return false;
    }
  });
  hooks.on('midi-qol.preItemRoll', async ({activity}) => {
    try { await removeDuplicateGwmCe(activity,{game});await reconcileGwmToggle(activity, {game}); }
    catch (error) {
      console.error('[Simone Core][GWM]', error);
      globalThis.ui?.notifications?.error(error.message);
      return false;
    }
  });
  return true;
}
