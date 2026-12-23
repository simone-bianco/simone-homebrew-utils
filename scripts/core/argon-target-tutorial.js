/** Campaign preference: dismiss Argon's onboarding on each browser client.
 * Uses its registered client setting, without changing the native target picker.
 */
export async function dismissArgonTargetTutorial() {
  const moduleId = "enhancedcombathud", key = "targetPickerGuideShown";
  if (!game.modules.get(moduleId)?.active || !game.settings.settings.has(`${moduleId}.${key}`)) return false;
  if (game.settings.get(moduleId, key) !== true) await game.settings.set(moduleId, key, true);
  return true;
}
