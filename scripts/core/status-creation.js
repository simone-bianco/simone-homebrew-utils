import {supportsFeature} from './compatibility.js';
const MODULE_ID='simone-homebrew';
const installed=new WeakSet();

/** Verified imported Worg2014 graph references prone on both attack and save.
 * Repair only Midi's execution clone; the failure-only save remains its owner. */
export function prepareWorgSaveCondition(workflow,{game=globalThis.game}={}) {
  const activity=workflow?.activity,item=activity?.item;
  if(!supportsFeature('worgSave',game)||activity?.type!=='attack'
    ||!game.modules?.get?.('midi-qol')?.active||!['14.0.12','14.0.12-simone.1','14.6.8'].includes(game.modules.get('midi-qol').version)
    ||item?.flags?.plutonium?.page!=='monsterAction'||item.flags.plutonium.source!=='MM'
    ||item.flags.plutonium.hash!=='bite_worg_mm_mm'||item.system?.source?.rules!=='2014'
    ||item.flags?.['simone-ability-forge']||item.flags?.['simone-spell-forge']||item.flags?.cat||item.flags?.dae?.macro)return false;
  const save=workflow.otherActivity;
  if(save?.type!=='save'||save.item?.uuid!==item.uuid)return false;
  const owned=item.actor?.items?.get(item.id)?.system?.activities?.get(activity.id);
  if(activity===owned)throw Error('Worg condition repair requires a native execution clone.');
  const failure=new Set(Array.from(save.effects??[]).filter(ref=>ref.onSave===false).map(ref=>ref._id));
  const refs=Array.from(activity.effects??[]),remove=new Set(refs.filter(ref=>{
    const effect=item.effects?.get(ref._id);
    return failure.has(ref._id)&&effect?.statuses?.size===1&&effect.statuses.has('prone')
      &&!effect.system?.changes?.length&&!effect.flags?.cat&&!effect.flags?.dae?.macro;
  }).map(ref=>ref._id));
  if(!remove.size)return false;
  activity.updateSource({effects:refs.filter(ref=>!remove.has(ref._id)).map(ref=>ref.toObject?.()??structuredClone(ref))});
  return true;
}

/** Only untimed stock status mirrors qualify. Authored mechanics never merge. */
export function stockStatusIdentity(data,statuses) {
  const ids=Array.from(data?.statuses??[]);
  const status=statuses?.find(s=>s._id===data?._id&&s.id===ids[0]);
  const duration=data.duration??{};
  if(!status||ids.length!==1||data.origin||data.disabled
    ||(data.system?.changes?.length??data.changes?.length??0)>0
    ||duration.value!=null||duration.expiry!=null
    ||!Object.hasOwn(duration,'value')&&['seconds','rounds','turns'].some(k=>Object.getOwnPropertyDescriptor(duration,k)?.value))return null;
  const flags=data.flags??{};
  if(Object.keys(flags).some(k=>!['dae','core'].includes(k))
    ||Object.keys(flags.dae??{}).some(k=>!['autoCreated','specialDuration'].includes(k))
    ||(flags.dae?.specialDuration?.length??0)>0
    ||Object.keys(flags.core??{}).some(k=>k!=='overlay'))return null;
  return status.id;
}

/** Local provider race adapter, not a distributed lock. The native server still
 * owns uniqueness. Failed/ambiguous writes propagate unchanged: no retry. */
export function createStatusCreationGuard({statuses}) {
  const pending=new Map();
  async function create(original,data=[],operation={}) {
    const actor=operation.parent;
    if(actor?.documentName!=='Actor'||!actor.uuid||operation.keepId!==true
      ||!Array.isArray(data)||!data.some(d=>stockStatusIdentity(d,statuses)))return original(data,operation);
    // Native preCreate mutates data. Separate queued requests even if callers
    // supplied the same object; don't let the first creation change the second.
    data=structuredClone(data);
    const previous=pending.get(actor.uuid)??Promise.resolve();
    const task=previous.catch(()=>{}).then(async()=>{
      const reused=new Map(),fresh=[],seen=new Set();
      for(const row of data){
        const status=stockStatusIdentity(row,statuses),existing=actor.effects?.get(row._id);
        if(status&&seen.has(row._id))throw Error(`Duplicate stock status in one request: ${row._id}`);
        seen.add(row._id);
        if(status&&existing){
          if(stockStatusIdentity(existing.toObject(),statuses)!==status
            ||Boolean(existing.flags?.core?.overlay)!==Boolean(row.flags?.core?.overlay))
            throw Error(`Stock status identity differs: ${actor.uuid}.${row._id}`);
          reused.set(row._id,existing);
        }else fresh.push(row);
      }
      const created=fresh.length?await original(fresh,{...operation}):[];
      const byId=new Map(created.map(e=>[e.id,e]));
      // Preserve native return ordering, including mixed non-status batches.
      const specified=new Set(fresh.map(row=>row._id).filter(Boolean));
      const generated=created.filter(effect=>!specified.has(effect.id));
      return data.map(row=>reused.get(row._id)??(row._id?byId.get(row._id):generated.shift())).filter(Boolean);
    });
    pending.set(actor.uuid,task);
    try{return await task;}finally{if(pending.get(actor.uuid)===task)pending.delete(actor.uuid);}
  }
  return {create,pendingCount:()=>pending.size};
}

export function installStatusCreationCompatibility({game=globalThis.game,wrapper=globalThis.libWrapper,config=globalThis.CONFIG,hooks=globalThis.Hooks}={}) {
  if(!game||installed.has(game)||!supportsFeature('statusCreation',game)||game.system?.id!=='dnd5e'
    ||typeof wrapper?.register!=='function'||!Array.isArray(config?.statusEffects))return null;
  const guard=createStatusCreationGuard({statuses:config.statusEffects});
  wrapper.register(MODULE_ID,'CONFIG.ActiveEffect.documentClass.createDocuments',function(original,data,operation){
    return guard.create(original,data,operation);
  },'MIXED');
  hooks?.on?.('midi-qol.preItemRollV2',({workflow})=>{
    try{prepareWorgSaveCondition(workflow,{game});}
    catch(error){globalThis.ui?.notifications?.error?.(error.message);return false;}
  });
  installed.add(game);
  return Object.freeze({pendingCount:guard.pendingCount});
}
