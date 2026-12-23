import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createScrollingTextGuard,installScrollingTextCompatibility} from '../scripts/core/scrolling-text-compat.js';

test('exact native two-stage scrolling implementation drains before destruction, including paused ticker',async()=>{
 const src=readFileSync(new URL('../../../../../foundryvtt/client/canvas/groups/interface.mjs',import.meta.url),'utf8');
 const method=src.slice(src.indexOf('  async createScrollingText('),src.lastIndexOf('\n}')).trim();
 for(const stage of [0,1]){
  let destroyed=false,serial=0,foreign=0;
  const group={},container={addChild:x=>x,removeChild:()=>{assert.equal(destroyed,false);}};
  const Animation={animations:{foreign:{context:{}}},terminateAnimation(key){if(key==='foreign'){foreign++;return;}this.animations[key]?.resolve(false);},easeInOutCosine(){},
   animate(attrs,{context,ontick}){assert.equal(destroyed,false);for(const a of attrs)assert.ok(a.parent);ontick?.();const key=Symbol('text'+serial++);return new Promise(resolve=>{this.animations[key]={context,resolve:v=>{delete this.animations[key];resolve(v);}};});}};
  class Text{constructor(){this.width=20;this.height=10;this.position={x:0,y:0,set(x,y){this.x=x;this.y=y;}};this.scale={};this.anchor={set(){}};}static getTextStyle(){return {};}destroy(){assert.equal(destroyed,false);}}
  const native=Function('CanvasAnimation','PreciseText','canvas','game','CONST','container',`return new class {#scrollingText=container;${method}}()`)(Animation,Text,{dimensions:{uiScale:1}},{settings:{get:()=>true}},{TEXT_ANCHOR_POINTS:{CENTER:0,BOTTOM:1,TOP:2,LEFT:3,RIGHT:4}},container);
  const guard=createScrollingTextGuard(Animation);
  const good=guard.play(native,native.createScrollingText.bind(native),[{x:0,y:0},'Buff']);
  if(stage===1){for(const key of Reflect.ownKeys(Animation.animations))if(Animation.animations[key].context===native)Animation.terminateAnimation(key);await Promise.resolve();}
  await guard.teardown(native,async()=>{destroyed=true;return 7;},[]);
  await good;assert.equal(destroyed,true);assert.equal(foreign,0);assert.ok(Animation.animations.foreign);
 }
});
test('teardown suppresses new text only during drain and preserves failures',async()=>{
 const group={},Animation={animations:{},terminateAnimation(){}};let finish;
 const guard=createScrollingTextGuard(Animation),p=guard.play(group,()=>new Promise(r=>finish=r),[]);
 const closing=guard.teardown(group,async()=>3,[]);
 assert.equal(await guard.play(group,()=>assert.fail('new text during teardown'),[]),undefined);
 finish();assert.equal(await closing,3);await p;
 assert.equal(await guard.play(group,async()=>9,[]),9);
 await assert.rejects(guard.play(group,async()=>{throw Error('real failure');},[]),/real failure/);
});
test('only exact core version installs the two wrappers once',()=>{
 const paths=[],wrapper={register(_id,path){paths.push(path);}},Animation={terminateAnimation(){}};
 assert.equal(installScrollingTextCompatibility({game:{version:'14.369'},wrapper,Animation}),false);
 assert.equal(installScrollingTextCompatibility({game:{version:'14.370'},wrapper,Animation}),true);
 assert.equal(installScrollingTextCompatibility({game:{version:'14.370'},wrapper,Animation}),false);
 assert.equal(paths.length,2);
});

test('14.370 terminateAll still snapshots one stage; scrolling drain must finish its continuation',async()=>{
 const source=readFileSync(new URL('../../../../../foundryvtt/client/canvas/animation/canvas-animation.mjs',import.meta.url),'utf8');
 const start=source.indexOf('  static async terminateAll()');
 const method=source.slice(start,source.indexOf('\n  /* -------------------------------------------- */',start));
 assert.ok(start>0);
 const Animation=Function(`return class {static animations={};${method}}`)();
 const group={};let id=0;
 const stage=()=>{const key=++id;let release;const promise=new Promise(r=>{release=r;});
   Animation.animations[key]={context:group,promise,resolve:()=>{delete Animation.animations[key];release(false);}};return promise;};
 Animation.terminateAnimation=key=>Animation.animations[key]?.resolve(false);
 const guard=createScrollingTextGuard(Animation);let finished=false;
 const text=guard.play(group,async()=>{await stage();await stage();finished=true;},[]);
 await Animation.terminateAll();
 assert.equal(finished,false,'native teardown can leave the next scrolling stage pending');
 assert.equal(Reflect.ownKeys(Animation.animations).length,1);
 await guard.teardown(group,async()=>{assert.equal(finished,true);},[]);await text;
 assert.equal(Reflect.ownKeys(Animation.animations).length,0);
});
