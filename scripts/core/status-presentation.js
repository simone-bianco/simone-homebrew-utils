import {isRedundantLightCastOwner} from './light-presentation.js';
const prepared=new WeakSet();

/** Installed dnd5e status definitions declare implied conditions (e.g. paralysis). */
function expandedStatuses(statuses,config) {
  const result=new Set(statuses),pending=[...result];
  while(pending.length){
    const id=pending.pop(),stock=config?.statusEffects?.find(row=>row.id===id);
    for(const implied of stock?.statuses??[])if(!result.has(implied)){result.add(implied);pending.push(implied);}
  }
  return result;
}

/** Hide only an unmodified DAE mirror whose entire status is already visible. */
export function isRedundantStatusMirror(effect,effects,{config=globalThis.CONFIG}={}) {
  const duration=effect?._source?.duration??effect?.duration;
  if(effect?.flags?.dae?.autoCreated!==true||effect.active!==true||effect.duration?.expired===true
    ||effect.origin||(effect.system?.changes?.length??effect.changes?.length??0)>0
    ||duration?.value!=null||duration?.expiry!=null
    ||effect.flags?.dae?.specialDuration?.length
    ||Object.keys(effect.flags??{}).some(key=>!['dae','core'].includes(key))
    ||Object.keys(effect.flags.dae).some(key=>!['autoCreated','specialDuration'].includes(key))
    ||Object.keys(effect.flags.core??{}).some(key=>key!=='overlay')||effect.flags.core?.overlay===true)return false;
  const stock=config?.statusEffects?.find(row=>row._id===effect.id),statuses=Array.from(effect.statuses??[]);
  if(!stock)return false;
  const expected=expandedStatuses([stock.id],config);
  if(statuses.length!==expected.size||statuses.some(status=>!expected.has(status)))return false;
  return effects.some(other=>{
    if(other===effect||other.active!==true||other.duration?.expired===true
      ||other.showIcon===0||other.flags?.dae?.autoCreated===true)return false;
    const covered=expandedStatuses(other.statuses??[],config);
    return [...expected].every(status=>covered.has(status));
  });
}

export function prepareStatusMirrorIcon(effect,effects,options) {
  if(prepared.has(effect)){effect.showIcon=effect._source.showIcon;prepared.delete(effect);}
  if(isRedundantStatusMirror(effect,effects,options)){effect.showIcon=0;prepared.add(effect);}
}
export const statusPresentationApi=Object.freeze({version:1,isRedundantStatusMirror,isRedundantLightCastOwner});
