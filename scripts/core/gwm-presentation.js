import {supportsFeature} from './compatibility.js';
import {verifiedGwmItem,gwmEffectOriginMatches} from './gwm-toggle-compat.js';
import {prepareGrappleIcon} from './grapple-presentation.js';
import {prepareTurnCostIcon} from './turn-cost-presentation.js';
import {prepareStatusMirrorIcon} from './status-presentation.js';
import {prepareLightCastIcon} from './light-presentation.js';
const MISC='midi-item-showcase-community',installed=new WeakSet(),prepared=new WeakSet(),pending=new Set();

function owner(effect,game) {
  const parent=effect?.parent;
  const actor=parent?.documentName==='Item'?parent.actor:parent;
  if(actor?.documentName!=='Actor')return null;
  const item=parent.documentName==='Item'?parent:actor.items?.get(effect.origin?.split('.Item.').at(-1));
  if(!verifiedGwmItem(item,game)||actor.items?.get(item.id)!==item||item.actor?.uuid!==actor.uuid
    ||(parent.documentName==='Actor'&&!gwmEffectOriginMatches(effect,item,game)))return null;
  return {actor,item};
}

/** Strict source/shape classification; no names, world scans or persisted UI flags. */
export function gwmEffectRole(effect,{game=globalThis.game}={}) {
  const source=owner(effect,game);if(!source)return null;
  const changes=effect.system?.changes??[],statuses=Array.from(effect.statuses??[]);
  if(statuses.length)return null; // Do not collapse extra conditions/riders.
  const isToggle=effect.flags?.[MISC]?.greatWeaponMasterToggledOn===true;
  if(isToggle&&changes.length===0&&effect.transfer===false)return {...source,role:'toggle'};
  if(effect.transfer===false&&changes.length===2&&changes.every(c=>c.type==='add')
    && changes.some(c=>c.key==='system.bonuses.mwak.attack'&&String(c.value)==='-5')
    && changes.some(c=>c.key==='system.bonuses.mwak.damage'&&String(c.value)==='+10'))return {...source,role:'bonus'};
  const expected=new Set(['flags.midi-qol.onUseMacroName:ItemMacro,preItemRoll',
    'flags.midi-qol.onUseMacroName:ItemMacro,preAttackRoll',
    'flags.midi-qol.onUseMacroName:ItemMacro,postActiveEffects','macro.itemMacro:']);
  if(effect.parent===source.item&&effect.transfer===true&&changes.length===4
    && changes.every(c=>c.type==='custom'&&expected.delete(`${c.key}:${c.value}`))&&expected.size===0)
    return {...source,role:'automation'};
  return null;
}

const activeMarker=(actor,item,game)=>Array.from(actor.effects?.values?.()??actor.effects??[]).some(effect=>gwmEffectOriginMatches(effect,item,game)
  && effect.active===true&&effect.flags?.[MISC]?.greatWeaponMasterToggledOn===true
  && effect.transfer===false&&!(effect.system?.changes?.length)&&!Array.from(effect.statuses??[]).length);
const toggleFor=item=>{
  const rows=Array.from(item.system?.activities?.values?.()??[]).filter(a=>a.identifier==='toggle'&&a.midiProperties?.toggleEffect===true);
  return rows.length===1?rows[0]:null;
};

export function describeGwmEffect(effect,{game=globalThis.game}={}) {
  const row=gwmEffectRole(effect,{game});if(!row)return null;
  return {role:row.role,hidden:row.role==='automation'||(row.role==='bonus'&&activeMarker(row.actor,row.item,game)),
    name:row.role==='toggle'?`${row.item.name} (attivo)`:effect.name,
    html:row.role==='toggle'?'<p>Great Weapon Master attivo: −5 al tiro per colpire e +10 ai danni sugli attacchi in mischia con un’arma pesante competente (2014). Il bonus viene applicato solo agli attacchi eleggibili.</p><p>La X disattiva il talento tramite il suo Toggle.</p>':'',
    removable:row.role==='toggle'&&row.actor.isOwner===true&&row.item.isOwner!==false
      && !!toggleFor(row.item)&&[0,1].includes(row.item.getFlag(MISC,'greatWeaponMasterState'))};
}

/** X delegates to the complete native workflow, never deletes the marker alone. */
export async function deactivateGwm(effect,{game=globalThis.game,midi=globalThis.MidiQOL,isCurrent=()=>true}={}) {
  const row=gwmEffectRole(effect,{game});
  if(row?.role!=='toggle')throw Error('Great Weapon Master: indicatore non riconosciuto.');
  const {actor,item}=row,uuid=item.uuid;
  if(!isCurrent()||pending.has(uuid))return {cancelled:true};
  if(actor.effects?.get(effect.id)!==effect||effect.active!==true||!describeGwmEffect(effect,{game})?.removable)
    throw Error('Great Weapon Master: disattivazione non disponibile.');
  const toggle=toggleFor(item);
  if(toggle?.canUse!==true||typeof midi?.completeActivityUse!=='function')throw Error('Great Weapon Master: Toggle nativo non disponibile.');
  pending.add(uuid);
  try {
    if(!isCurrent())return {cancelled:true};
    const workflow=await midi.completeActivityUse(toggle,{}, {configure:false},{});
    if(!workflow||workflow.aborted)return {cancelled:true};
    if(actor.items.get(item.id)?.getFlag(MISC,'greatWeaponMasterState')!==0||activeMarker(actor,item,game))
      throw Error('Great Weapon Master: disattivazione non confermata. Nessun tentativo automatico.');
    return {success:true};
  } finally {pending.delete(uuid);}
}

/** Only prepared showIcon changes. _source/flags/changes stay untouched. */
export function prepareGwmIcon(effect,{game=globalThis.game}={}) {
  if(prepared.has(effect)){effect.showIcon=effect._source.showIcon;prepared.delete(effect);}
  if(describeGwmEffect(effect,{game})?.hidden) {effect.showIcon=0;prepared.add(effect);}
}

function prepareAuraIcon(effect,game){
  const module=game?.modules?.get?.('simone-aura-forge'),api=module?.api?.effectPresentation;
  if(module?.active&&api?.version===1)api.prepareIcon(effect);
}
export function installGwmPresentation({game=globalThis.game,hooks=globalThis.Hooks,wrapper=globalThis.libWrapper}={}) {
  if(installed.has(game)||!supportsFeature('effectPresentation',game)||!wrapper?.register)return;
  // Actor preparation finishes Item preparation and suppression before projection.
  wrapper.register('simone-homebrew','CONFIG.Actor.documentClass.prototype.prepareDerivedData',function(original,...args){
    const result=original(...args);
    const effects=Array.from(this.allApplicableEffects());
    for(const effect of effects){prepareGwmIcon(effect,{game});prepareGrappleIcon(effect);prepareTurnCostIcon(effect,{game});prepareStatusMirrorIcon(effect,effects);prepareAuraIcon(effect,game);prepareLightCastIcon(effect,effects);}
    return result;
  },'WRAPPER');
  installed.add(game);
  const refresh=token=>{
    let changed=false;
    const effects=Array.from(token.actor?.allApplicableEffects?.()??[]);
    for(const effect of effects){const old=effect.showIcon,img=effect.img;prepareGwmIcon(effect,{game});prepareGrappleIcon(effect);prepareTurnCostIcon(effect,{game});prepareStatusMirrorIcon(effect,effects);prepareAuraIcon(effect,game);prepareLightCastIcon(effect,effects);changed||=old!==effect.showIcon||img!==effect.img;}
    if(changed)void token.drawEffects().catch(error=>console.error('[Simone Core][GWM icons]',error));
  };
  hooks.on('drawToken',refresh);
  for(const token of globalThis.canvas?.tokens?.placeables??[])refresh(token);
  return true;
}

export const gwmPresentationApi=Object.freeze({version:1,describe:describeGwmEffect,deactivate:deactivateGwm});
