/** Core14.368 assumes updateCombat renderData contains the viewed Combat.
 * Another encounter can update while the tracker remains on the current one.
 * Supply an empty diff for that view; no document or turn state is changed. */
export function combatRenderOptions(viewedId, options) {
  if (options?.renderContext !== 'updateCombat' || !Array.isArray(options.renderData)
    || options.renderData.some(data => data?._id === viewedId)) return options;
  return {...options, renderData: [...options.renderData, {_id: viewedId}]};
}
let installed=false;
export function installCombatRenderCompatibility({game=globalThis.game,wrapper=globalThis.libWrapper}={}) {
  if(installed || game?.version !== '14.368' || !wrapper?.register) return false;
  wrapper.register('simone-homebrew','CONFIG.ui.combat.prototype._onRender',function(original,context,options){
    return original(context,combatRenderOptions(this.viewed?.id,options));
  },'WRAPPER');
  installed=true;return true;
}
