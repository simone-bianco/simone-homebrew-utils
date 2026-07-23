/**
 * Registers a Foundry setting for a module.
 *
 * @param {string} moduleId - Module identifier.
 * @param {string} key - Setting key.
 * @param {object} config - Foundry setting configuration.
 * @returns {void}
 */
export function registerSetting(moduleId, key, config) {
  game.settings.register(moduleId, key, config);
}

/**
 * Gets a Foundry setting value.
 *
 * @param {string} moduleId - Module identifier.
 * @param {string} key - Setting key.
 * @returns {unknown} Stored setting value.
 */
export function getSetting(moduleId, key) {
  return game.settings.get(moduleId, key);
}

/**
 * Sets a Foundry setting value.
 *
 * @param {string} moduleId - Module identifier.
 * @param {string} key - Setting key.
 * @param {unknown} value - Value to store.
 * @returns {Promise<unknown>} Promise resolving to the stored value.
 */
export async function setSetting(moduleId, key, value) {
  return await game.settings.set(moduleId, key, value);
}
