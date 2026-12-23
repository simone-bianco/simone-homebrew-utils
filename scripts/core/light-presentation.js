const PRODUCERS = ['simone-spell-forge', 'simone-ability-forge'];
const prepared = new WeakSet();
const active = effect => effect?.active === true && !effect.disabled
  && !effect.isSuppressed && effect.duration?.expired !== true;

/** A cast root owns cleanup; a visible local recipient already represents it. */
export function isRedundantLightCastOwner(effect, effects, { tokenUuid } = {}) {
  const actor = effect?.parent;
  if (actor?.documentName !== 'Actor' || effect.type !== 'base' || !active(effect)
    || !effect.uuid || !effect.origin || Array.from(effect.statuses ?? []).length
    || (effect.system?.changes?.length ?? effect.changes?.length ?? 0)
    || effect.flags?.core?.overlay === true) return false;
  return PRODUCERS.some(moduleId => {
    const flags = effect.flags?.[moduleId];
    if (flags?.lightCastOwner?.version !== 1 || flags.lightCastOwner.state !== 'active'
      || typeof flags.castId !== 'string' || !flags.castId) return false;
    return Array.from(effects ?? []).some(child => {
      const recipient = child?.flags?.[moduleId], light = recipient?.light;
      return child !== effect && child.parent === actor && active(child)
        && child.origin === effect.origin && child.showIcon !== 0
        && child.flags?.dnd5e?.dependentOn === effect.uuid && recipient?.castId === flags.castId
        && light?.version === 1 && typeof light.targetTokenUuid === 'string' && !!light.targetTokenUuid
        && (tokenUuid === undefined || light.targetTokenUuid === tokenUuid);
    });
  });
}

/** Prepared icon projection only: keep native lifetime/dependency data intact. */
export function prepareLightCastIcon(effect, effects) {
  if (prepared.has(effect)) { effect.showIcon = effect._source.showIcon; prepared.delete(effect); }
  if (isRedundantLightCastOwner(effect, effects)) { effect.showIcon = 0; prepared.add(effect); }
}
