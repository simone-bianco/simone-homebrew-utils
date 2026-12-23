import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {guardedVideoPlay,installVideoPlayCompatibility} from '../scripts/core/video-play-compat.js';
const helperSource=readFileSync(new URL('../../../../../foundryvtt/client/helpers/media/video-helper.mjs',import.meta.url),'utf8');
const source=helperSource.slice(helperSource.indexOf('  async play(video,'),helperSource.indexOf('\n  /* -------------------------------------------- */',helperSource.indexOf('  async play(video,')));
const native=Function('return new class {'+source+'}')();
const before=Math.clamp;Math.clamp=(x,min,max)=>Math.min(max,Math.max(min,x));
function video(){return Object.assign(new EventTarget(),{readyState:4,networkState:1,duration:5,currentTime:1,currentSrc:'blob:active',paused:false,getAttribute:()=> 'movie.webm',querySelector:()=>null,play:async()=>7,pause(){this.paused=true;}});}
test('actual native playback still queues locked media, seeks finite offsets and pauses normally',async()=>{
 const v=video();native.locked=true;native.pending=new Set();await guardedVideoPlay(native,native.play.bind(native),v,{offset:2});assert.equal(native.pending.size,1);assert.equal(v.currentTime,1);
 native.locked=false;assert.equal(await guardedVideoPlay(native,native.play.bind(native),v,{offset:99}),7);assert.equal(v.currentTime,5);
 await guardedVideoPlay(native,native.play.bind(native),v,{playing:false});assert.equal(v.paused,true);
});
test('destroyed queued native video is not replayed or assigned a NaN currentTime',async()=>{
 const v=video();Object.assign(v,{readyState:0,networkState:0,duration:NaN,getAttribute:()=>'',play:()=>assert.fail('released video played')});
 const time=v.currentTime;await guardedVideoPlay({locked:false},native.play.bind(native),v,{offset:1});assert.equal(v.currentTime,time);
});
test('live video waits for native metadata and releases listeners after acknowledgement',async()=>{
 const v=video();v.readyState=0;v.duration=NaN;let calls=0;
 const pending=guardedVideoPlay({locked:false},async()=>{calls++;return 2;},v,{});await Promise.resolve();assert.equal(calls,0);
 v.duration=6;v.readyState=1;v.dispatchEvent(new Event('loadedmetadata'));assert.equal(await pending,2);assert.equal(calls,1);
});
test('only a native AbortError after pause/release cancels; real failures and unexplained aborts propagate',async()=>{
 const v=video(),abort=Object.assign(Error('interrupted by pause'),{name:'AbortError'});v.paused=true;
 await guardedVideoPlay({locked:false},async()=>{throw abort;},v,{});
 v.paused=false;await assert.rejects(guardedVideoPlay({locked:false},async()=>{throw abort;},v,{}),e=>e===abort);
 const corrupt=Object.assign(Error('bad codec'),{name:'NotSupportedError'});v.paused=true;await assert.rejects(guardedVideoPlay({locked:false},async()=>{throw corrupt;},v,{}),e=>e===corrupt);
});
test('metadata release cancels pending playback and registration is exact-version/idempotent',async()=>{
 const v=video();v.duration=NaN;v.readyState=0;const pending=guardedVideoPlay({locked:false},()=>assert.fail(),v,{});v.dispatchEvent(new Event('emptied'));await pending;
 const paths=[],wrapper={register(_id,path){paths.push(path);}};
 assert.equal(installVideoPlayCompatibility({game:{version:'14.369'},wrapper}),false);
 assert.equal(installVideoPlayCompatibility({game:{version:'14.370'},wrapper}),true);assert.equal(installVideoPlayCompatibility({game:{version:'14.370'},wrapper}),false);assert.deepEqual(paths,['foundry.helpers.media.VideoHelper.prototype.play']);
 Math.clamp=before;
});
