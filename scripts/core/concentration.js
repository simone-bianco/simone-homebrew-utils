import {supportsFeature} from './compatibility.js';
const ID='simone-homebrew';
export const CONCENTRATION_QUERY=`${ID}.concentrationClient`;
const flag=message=>message.flags?.[ID]?.concentration;
const validClient=id=>typeof id==='string' && /^[a-zA-Z0-9-]{16,64}$/.test(id);

/** Browser ownership, not a distributed lock. No automatic replay after ambiguous delivery. */
export function createConcentrationGuard({clientId,game,hooks,resolveActor,requestData,notify}) {
  const dispatched=new WeakSet(),executed=new WeakSet();
  const counts={suppressedHp:0,assigned:0,executed:0,failed:0,cancelled:0};
  const authorized=(actor,user)=>!!actor && !!user && (user.isGM || actor.testUserPermission(user,'OWNER'));
  const fail=()=>{counts.failed++;notify('Concentrazione: esecuzione non confermata. Controllare la richiesta e i tiri prima di riprovare.');};
  const mode=()=>game.modules.get('midi-qol')?.active && globalThis.MidiQOL?.configSettings?.().doConcentrationCheck==='chat';
  function stampHp(actor,changes,options,userId) {
    if(userId!==game.user.id)return;
    if(!changes.system?.attributes?.hp && !Object.keys(changes).some(k=>k.startsWith('system.attributes.hp.')))return;
    options[ID]={...options[ID],hpClient:clientId};
  }
  function hpOptions(options,userId) {
    const owner=options?.[ID]?.hpClient;
    if(userId===game.user.id && validClient(owner) && owner!==clientId) {
      counts.suppressedHp++;
      return {...options,dnd5e:{...options.dnd5e,concentrationCheck:false}};
    }
    return options;
  }
  function prepare(message,data) {
    if(!mode())return;
    const request=requestData(message,data);if(!request)return;
    const actor=resolveActor(message.speaker ?? data.speaker);
    if(!authorized(actor,game.user))return;
    // Persist BEFORE any render. Midi's read-then-setFlag path cannot execute this card.
    message.updateSource({[`flags.${ID}.concentration`]:{version:1,creator:clientId,actorUuid:actor.uuid,
      dc:request.dc,state:'pending'},'flags.midi-qol.concentrationRolled':true});
  }
  function probe({actorUuid},{user}) {
    if(typeof actorUuid!=='string' || actorUuid.length>256)throw Error('Invalid concentration Actor');
    const actor=resolveActor(actorUuid);
    if(!authorized(actor,user) || !authorized(actor,game.user))throw Error('Concentration permission denied');
    return {clientId,userId:game.user.id}; // Read-only: first server acknowledgment selects a browser.
  }
  async function created(message) {
    const request=flag(message);
    if(request?.version!==1 || request.creator!==clientId || request.state!=='pending'
      || message.author?.id!==game.user.id || dispatched.has(message))return;
    dispatched.add(message);
    try {
      const actor=resolveActor(request.actorUuid);
      if(!authorized(actor,game.user))throw Error('Concentration permission lost');
      const preferred=globalThis.MidiQOL?.playerForActor?.(actor);
      const recipient=preferred?.active ? preferred : game.user;
      const selection=recipient.id===game.user.id ? {clientId,userId:game.user.id}
        : await recipient.query(CONCENTRATION_QUERY,{actorUuid:actor.uuid},{timeout:10000});
      if(!validClient(selection?.clientId) || selection.userId!==recipient.id)throw Error('Invalid client selection');
      // One author/browser owns allocation. Unconfirmed update is never retried or reassigned.
      await message.update({[`flags.${ID}.concentration`]:{...request,state:'assigned',
        executor:selection.clientId,executorUser:recipient.id}});
      counts.assigned++;
    } catch {fail();}
  }
  async function updated(message,changes) {
    const request=flag(message);
    const changed=changes?.flags?.[ID]?.concentration ?? changes?.[`flags.${ID}.concentration`];
    if(!changed || request?.state!=='assigned' || request.executor!==clientId
      || request.executorUser!==game.user.id || executed.has(message))return;
    executed.add(message); // Synchronous local admission after explicit single-browser allocation.
    try {
      const actor=resolveActor(request.actorUuid);
      if(!authorized(actor,message.author) || !authorized(actor,game.user)
        || !Number.isFinite(request.dc) || request.dc<=0)throw Error('Invalid concentration request');
      if(!actor.concentration?.effects?.size){counts.cancelled++;return;}
      counts.executed++;
      await actor.rollConcentration({legacy:false,target:request.dc},{},{create:true,rollMode:'gm',
        data:{flags:{[ID]:{concentrationRequest:message.uuid}}}});
    } catch {fail();}
  }
  return {stampHp,hpOptions,prepare,probe,created,updated,diagnostics:()=>({...counts}),
    register(){
  const listeners=[];
  try {
    for(const [name,fn] of [['preUpdateActor',stampHp],['preCreateChatMessage',prepare],
      ['createChatMessage',message=>{void created(message);}],
      ['updateChatMessage',(message,changes)=>{void updated(message,changes);}]]) {
      hooks.on(name,fn);listeners.push([name,fn]);
    }
  } catch(error) {for(const [name,fn] of listeners)hooks.off?.(name,fn);throw error;}
    }};
}

/** Exact installed adapter. Native HP callback and roll execution remain the mechanical producers. */
export function installConcentrationGuard({game=globalThis.game,hooks=globalThis.Hooks,
  config=globalThis.CONFIG,wrapper=globalThis.libWrapper,clientId=crypto.randomUUID()}={}) {
  if(!supportsFeature('concentration',game) || !game.modules.get('midi-qol')?.active
    || typeof wrapper?.register!=='function')return null;
  const fields=game.system.dataModels?.actor?.AttributesFields;
  if(typeof fields?.onUpdateHP!=='function' || !hooks?.on || !config?.queries
    || typeof game.actors?.get!=='function' || typeof globalThis.fromUuidSync!=='function')return null;
  const resolveActor=value=>{
    if(typeof value==='string')return globalThis.fromUuidSync(value);
    if(value?.scene && value.token)return game.scenes.get(value.scene)?.tokens.get(value.token)?.actor;
    return game.actors.get(value?.actor);
  };
  const guard=createConcentrationGuard({clientId,game,hooks,resolveActor,
    notify:message=>globalThis.ui?.notifications?.error(message,{permanent:true}),
    requestData:(message,data)=>{
      const template=document.createElement('template');template.innerHTML=message.content ?? data.content ?? '';
      const cards=template.content.querySelectorAll('[data-action="concentration"][data-type="midi-concentration"]');
      if(cards.length!==1)return null;
      const dc=Number(cards[0].dataset.dc);return Number.isFinite(dc) && dc>0 ? {dc} : null;
    }});
  const path='game.system.dataModels.actor.AttributesFields.onUpdateHP';
  wrapper.register(ID,path,function(original,changed,options,userId){
    return original(changed,guard.hpOptions(options,userId),userId);
  },'WRAPPER');
  try {guard.register();}
  catch(error){wrapper.unregister?.(ID,path);throw error;}
  config.queries[CONCENTRATION_QUERY]=guard.probe;
  return Object.freeze({diagnostics:guard.diagnostics});
}
