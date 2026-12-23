import {supportsFeature} from './compatibility.js';
/** Core14.368 replays queued videos after their canvas resource was destroyed.
 * Keep native playback, but do not seek a released resource or reject an expected stop. */
const released=video=>video.readyState===0&&video.networkState===0&&!video.getAttribute('src')&&!video.querySelector?.('source[src]')&&!video.srcObject;
function metadata(video,{timeout=15000}={}){
 if(!Number.isNaN(video.duration))return Promise.resolve(true);
 if(released(video))return Promise.resolve(false);
 return new Promise((resolve,reject)=>{
  let timer;const events=['loadedmetadata','error','emptied','abort'];
  const finish=(value,error)=>{clearTimeout(timer);for(const name of events)video.removeEventListener(name,changed);error?reject(error):resolve(value);};
  const changed=event=>{
   if(released(video)||['emptied','abort'].includes(event.type))return finish(false);
   if(event.type==='error')return finish(false,Error('VIDEO_METADATA_FAILED'));
   if(!Number.isNaN(video.duration))finish(true);
  };
  for(const name of events)video.addEventListener(name,changed);
  timer=setTimeout(()=>finish(false,Error('VIDEO_METADATA_TIMEOUT')),timeout);
 });
}
export async function guardedVideoPlay(helper,original,video,options={}){
 if(options.playing===false||helper.locked)return original(video,options);
 if(!await metadata(video))return;
 const source=video.currentSrc;
 try{return await original(video,options);}
 catch(error){
  // Only browser cancellation after a real pause/release/source replacement.
  if(error?.name==='AbortError'&&(video.paused||released(video)||source!==video.currentSrc))return;
  throw error;
 }
}
let installed=false;
export function installVideoPlayCompatibility({game=globalThis.game,wrapper=globalThis.libWrapper}={}){
 if(installed||!supportsFeature('videoPlayback',game)||!wrapper?.register)return false;
 wrapper.register('simone-homebrew','foundry.helpers.media.VideoHelper.prototype.play',function(original,video,options){return guardedVideoPlay(this,original,video,options);},'WRAPPER');
 installed=true;return true;
}
