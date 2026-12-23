import {supportsFeature} from './compatibility.js';
/** Core14.368 terminates only the current scrolling-text animation stage before
 * destroying its container. The async continuation can start another stage.
 * Finish those native continuations before native canvas teardown destroys PIXI.
 * No text renderer, game document or spell behavior is replaced. */
export function createScrollingTextGuard(Animation, {yieldTurn=()=>new Promise(resolve=>setTimeout(resolve,0))}={}) {
 const states=new WeakMap();
 const state=group=>{let s=states.get(group);if(!s){s={pending:new Set(),draining:false};states.set(group,s);}return s;};
 return {
  play(group,original,args){
   const s=state(group);if(s.draining)return Promise.resolve();
   const promise=Promise.resolve(original(...args));s.pending.add(promise);
   promise.then(()=>s.pending.delete(promise),()=>s.pending.delete(promise));
   return promise;
  },
  async teardown(group,original,args){
   if(!group)return original(...args);
   const s=state(group);s.draining=true;
   try{
    // Native text has two stages. Termination resolves each stage rather than
    // abandoning a promise. Other animation contexts remain untouched.
    for(let n=0;s.pending.size;n++){
     if(n>=50)throw Error('SCROLLING_TEXT_TEARDOWN_UNSETTLED');
     for(const key of Reflect.ownKeys(Animation.animations))if(Animation.animations[key]?.context===group)Animation.terminateAnimation(key);
     await yieldTurn();
    }
    return await original(...args);
   }finally{s.draining=false;}
  },
 };
}
let installed=false;
export function installScrollingTextCompatibility({game=globalThis.game,wrapper=globalThis.libWrapper,Animation=globalThis.foundry?.canvas?.animation?.CanvasAnimation}={}){
 if(installed||!supportsFeature('scrollingText',game)||!wrapper?.register||!Animation?.terminateAnimation)return false;
 const guard=createScrollingTextGuard(Animation);
 wrapper.register('simone-homebrew','foundry.canvas.groups.InterfaceCanvasGroup.prototype.createScrollingText',function(original,...args){return guard.play(this,original,args);},'WRAPPER');
 wrapper.register('simone-homebrew','foundry.canvas.Canvas.prototype.tearDown',function(original,...args){return guard.teardown(this.interface,original,args);},'WRAPPER');
 installed=true;return true;
}
