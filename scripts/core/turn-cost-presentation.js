import {supportsFeature} from './compatibility.js';
const prepared=new WeakSet();
const fields={action:['action'],bonusaction:['bonus','bonusActionsUsed','bonusActionCombatRound'],reaction:['reaction','reactionsUsed','reactionCombatRound']};
/** Exact stock Midi marker only. Customized mechanics remain visible. */
export function describeTurnCostEffect(effect,{game=globalThis.game}={}) {
  if(!supportsFeature('turnCosts',game)||!game.modules?.get('midi-qol')?.active
    ||!['14.0.12','14.0.12-simone.1','14.6.8'].includes(game.modules.get('midi-qol').version))return null;
  const actor=effect?.parent;if(actor?.documentName!=='Actor'||effect.type!=='base')return null;
  const id=Object.keys(fields).find(key=>`dnd5e${key}`.padEnd(16,'0').slice(0,16)===effect.id);if(!id)return null;
  const inherited=actor.isToken&&actor.token?.baseActor?.effects?.get(effect.id)?.origin===effect.origin;
  if(effect.origin!==actor.uuid&&!inherited)return null;
  if(Array.from(effect.statuses??[]).some(status=>status!==id))return null;
  const changes=effect.system?.changes??[];
  if(!changes.length||!changes.some(c=>c.key===`flags.midi-qol.actions.${fields[id][0]}`)
    ||!changes.every(c=>fields[id].some(field=>c.key===`flags.midi-qol.actions.${field}`)
      &&['override','custom','add'].includes(c.type)&&/^(?:true|false|\d+)$/.test(String(c.value))))return null;
  return {hidden:true,role:'turn-cost',resource:id==='bonusaction'?'bonus':id};
}
/** Prepared UI only: neither disable/delete the marker nor change its source. */
export function prepareTurnCostIcon(effect,{game=globalThis.game}={}) {
  if(prepared.has(effect)){effect.showIcon=effect._source.showIcon;prepared.delete(effect);}
  if(describeTurnCostEffect(effect,{game})?.hidden){effect.showIcon=0;prepared.add(effect);}
}
export const turnCostPresentationApi=Object.freeze({version:1,describe:describeTurnCostEffect});
