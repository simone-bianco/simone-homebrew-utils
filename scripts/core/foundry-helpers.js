/**
 * Checks whether an actor is an NPC.
 *
 * @param {object | null | undefined} actor - Foundry actor-like object.
 * @returns {boolean} True when the actor type is npc.
 */
export function isNPC(actor) {
  return actor?.type === "npc";
}

/**
 * Reads HP data from an actor without mutating source state.
 *
 * @param {object | null | undefined} actor - Foundry actor-like object.
 * @returns {{ value: number | null, max: number | null, temp: number | null }} Defensive HP snapshot.
 */
export function getHP(actor) {
  const hp = actor?.system?.attributes?.hp;
  return {
    value: Number.isFinite(hp?.value) ? hp.value : null,
    max: Number.isFinite(hp?.max) ? hp.max : null,
    temp: Number.isFinite(hp?.temp) ? hp.temp : null,
  };
}

/**
 * Computes an actor's effective max HP including tempmax.
 *
 * @param {object | null | undefined} actor - Foundry actor-like object.
 * @returns {number | null} Effective max HP, or null when unavailable.
 */
export function getEffectiveMaxHP(actor) {
  const rawHp = actor?.system?.attributes?.hp;
  const hp = getHP(actor);
  if (!Number.isFinite(hp.max)) return null;
  return hp.max + (Number.isFinite(rawHp?.tempmax) ? rawHp.tempmax : 0);
}

/**
 * Clamps a numeric value between a minimum and maximum.
 *
 * @param {number} value - Input value.
 * @param {number} min - Lower bound.
 * @param {number} max - Upper bound.
 * @returns {number} Clamped value.
 */
export function clamp(value, min, max) {
  const numericValue = Number(value);
  const numericMin = Number(min);
  const numericMax = Number(max);

  if (!Number.isFinite(numericValue) || !Number.isFinite(numericMin) || !Number.isFinite(numericMax)) {
    return Number.NaN;
  }

  return Math.min(Math.max(numericValue, numericMin), numericMax);
}

/**
 * Checks whether an actor currently has the defeated special status effect.
 *
 * @param {object | null | undefined} actor - Foundry actor-like object.
 * @returns {boolean} True when the actor reports the defeated status.
 */
export function isEffectivelyDead(actor) {
  const defeatedStatusId = CONFIG?.specialStatusEffects?.DEFEATED;
  if (!actor || !defeatedStatusId) return false;

  if (typeof actor.statuses?.has === "function") {
    return actor.statuses.has(defeatedStatusId);
  }

  if (typeof actor.hasStatusEffect === "function") {
    return actor.hasStatusEffect(defeatedStatusId);
  }

  const statuses = actor.statuses;
  return Array.isArray(statuses) ? statuses.includes(defeatedStatusId) : false;
}

/**
 * Checks whether a Foundry module is installed and active.
 *
 * @param {string} moduleId - Module identifier.
 * @returns {boolean} True when the module is active.
 */
export function hasModule(moduleId) {
  return game?.modules?.get(moduleId)?.active === true;
}
