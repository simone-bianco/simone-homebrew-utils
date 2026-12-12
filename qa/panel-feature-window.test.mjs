import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createFeatureWindow,windowRenderOptions} from '../scripts/core/panel-feature-window.js';

const storage = new Map();
globalThis.localStorage = {getItem: key=>storage.get(key),setItem: (key,value)=>storage.set(key,value)};
globalThis.game = {world:{id:'qa'},user:{id:'gm'}};
globalThis.innerWidth=800; globalThis.innerHeight=600;
const mainView={screenX:0,screenY:0,outerWidth:800,outerHeight:640,innerWidth:800,innerHeight:600,document:{}};
const windows=new Map();
function makePopup(id){const win={id,closed:false,document:{},close(){this.closed=true;windows.delete(id);}};windows.set(id,{window:win,applications:new Map()});return win;}
let openWindow=async({id})=>makePopup(id);
class App {
  element={ownerDocument:{defaultView:mainView},getBoundingClientRect:()=>({left:0,top:0,width:400,height:300})}; window={}; rendered=false; children=new Map();
  get id(){return this.constructor.DEFAULT_OPTIONS.id;}
  get title(){return this.constructor.DEFAULT_OPTIONS.window.title;}
  bringToFront(){}
  async _prepareContext(){return {base:true};}
  async _onRender(){}
  async _preClose(){}
  _onClose(){}
  _configureRenderOptions(options){if(options.window?.windowId)options.window.host=windows.get(options.window.windowId)?.window;}
  async render(options={}){
    if(options.panelWorkspaceMove)this.beforeMove?.();
    this._configureRenderOptions(options);
    const id=options.window?.windowId;
    if(id){const descriptor=windows.get(id);if(!descriptor||descriptor.window.closed)throw Error('popup closed');this.window.windowId=id;descriptor.applications.set(this.id,this);return this;}
    const data=await this._prepareContext(options);this.rendered=true;await this._onRender(data,options);return this;
  }
  async close(options={}){if(!this.rendered)return;await this._preClose(options);const descriptor=windows.get(this.window.windowId);descriptor?.applications.delete(this.id);if(descriptor&&!descriptor.applications.size)descriptor.window.close();delete this.window.windowId;this.rendered=false;this._onClose(options);}
  setPosition(next){return next;}
  _onDetach(){}
  _onAttach(){}
  async detachWindow(){throw Error("native private unawaited path must not be used");}
  async attachWindow(){const descriptor=windows.get(this.window.windowId);descriptor?.applications.delete(this.id);if(descriptor&&!descriptor.applications.size)descriptor.window.close();delete this.window.windowId;this._onAttach();return this;}
}
globalThis.foundry={applications:{api:{ApplicationV2:App,HandlebarsApplicationMixin:base=>base},detached:{windows,openWindow:options=>openWindow(options)}}};
function setup(id='test') {
  const events=[];
  const app=createFeatureWindow({id,title:'Feature',parts:{body:{template:'test.hbs'}},
    prepare:async()=>{events.push('prepare');return {feature:true};},
    bind:async(root,ctx)=>{assert.equal(root,app.element);assert.equal(ctx.base,true);assert.equal(ctx.feature,true);events.push('bind');return async()=>events.push('cleanup');},
    onClosed:()=>events.push('closed')});
  return {app,events};
}

test('one binding per native window; cleanup before render and close; one close notification',async()=>{
  const {app,events}=setup();
  await app.render();await app.render();await app.close();await app.close();
  assert.deepEqual(events,['prepare','bind','cleanup','prepare','bind','cleanup','closed']);
});
test('programmatic transfer cleans without reattach; native movement keeps existing binding',async()=>{
  const {app,events}=setup('transfer');await app.render();await app.detachWindow();await app.attachWindow();
  assert.deepEqual(events,['prepare','bind']);await app.close({panelTransfer:true});
  assert.deepEqual(events,['prepare','bind','cleanup']);
});
test('position is per feature and clamped; popup coordinates never overwrite internal preferences',async()=>{
  const {app}=setup('position');await app.render();app.setPosition({left:900,top:900,width:1000,height:1000});
  await app.detachWindow();app.setPosition({left:0,top:0,width:20,height:20});
  const other=setup('position').app.constructor.DEFAULT_OPTIONS.position;
  assert.deepEqual(other,{width:800,height:600,left:0,top:552});
  assert.deepEqual(setup('other').app.constructor.DEFAULT_OPTIONS.position,{width:410,height:'auto'});
});

test('secondary dialogs target only a currently registered native detached document',()=>{
  const view={id:'feature-window'};
  windows.set(view.id,{window:view});
  assert.deepEqual(windowRenderOptions({ownerDocument:{defaultView:view}}),{window:{windowId:view.id}});
  assert.deepEqual(windowRenderOptions({ownerDocument:{defaultView:{id:view.id}}}),{});
  windows.delete(view.id);
  assert.deepEqual(windowRenderOptions({ownerDocument:{defaultView:view}}),{});
  assert.deepEqual(windowRenderOptions(null),{});
});

test('native move restores focused input and selection without a second binding',async()=>{
  const {app,events}=setup('focus');let restored=0;
  const input={selectionStart:2,selectionEnd:4,selectionDirection:'forward',focus:()=>restored++,setSelectionRange:(start,end,direction)=>assert.deepEqual([start,end,direction],[2,4,'forward'])};
  app.element={ownerDocument:{activeElement:input,defaultView:mainView},contains:value=>value===input,getBoundingClientRect:()=>({left:0,top:0,width:400,height:300})};
  await app.render();await app.detachWindow();await app.attachWindow();
  assert.equal(restored,2);assert.deepEqual(events,['prepare','bind']);
});

test('failed cleanup blocks another binding and close; explicit successful retry releases ownership',async()=>{
  let live=0,fail=true,closed=0;
  const app=createFeatureWindow({id:'failed-cleanup',title:'Feature',parts:{body:{template:'test.hbs'}},prepare:async()=>({}),bind:async()=>{++live;return async()=>{if(fail)throw Error('cleanup failed');--live;};},onClosed:()=>closed++});
  await app.render();await assert.rejects(app.render(),/cleanup failed/);
  assert.equal(live,1);await assert.rejects(app.close(),/cleanup failed/);
  assert.equal(app.rendered,true);assert.equal(closed,0);assert.equal(live,1);
  fail=false;await app.close();assert.equal(live,0);assert.equal(closed,1);
});
test('native popup completion is awaited and concurrent requests share one native open',async()=>{
  const {app,events}=setup('pending');await app.render();let resolve,calls=0;
  openWindow=({id})=>{calls++;return new Promise(r=>{resolve=()=>r(makePopup(id));});};
  try {
    const a=app.requestNativePopout(),b=app.detachWindow();
    assert.equal(a,b);assert.equal(calls,1);assert.equal(app.window.windowId,undefined);
    resolve();await a;assert.equal(app.window.windowId,'pending');assert.deepEqual(events,['prepare','bind']);
    await app.close();assert.equal(windows.has('pending'),false);
  } finally {openWindow=async({id})=>makePopup(id);}
});
test('asynchronous native popup rejection keeps internal binding and permits retry',async()=>{
  const {app,events}=setup('reject');await app.render();let reject;
  openWindow=()=>new Promise((resolve,r)=>{reject=r;});
  try {
    const pending=app.requestNativePopout();reject(Error('blocked by browser'));await pending;
    assert.equal(app.window.windowId,undefined);assert.equal(app.rendered,true);assert.deepEqual(events,['prepare','bind']);
    openWindow=async({id})=>makePopup(id);await app.requestNativePopout();assert.equal(app.window.windowId,'reject');await app.close();
  } finally {openWindow=async({id})=>makePopup(id);}
});
test('close during pending open cancels transfer and disposes a late empty popup',async()=>{
  const {app,events}=setup('closing');await app.render();let resolve;
  openWindow=({id})=>new Promise(r=>{resolve=()=>r(makePopup(id));});
  try {
    const pending=app.requestNativePopout();await app.close({panelTransfer:true});await pending;
    assert.equal(app.rendered,false);assert.equal(app.window.windowId,undefined);
    resolve();await new Promise(r=>setImmediate(r));assert.equal(windows.has('closing'),false);
    assert.deepEqual(events,['prepare','bind','cleanup']);
  } finally {openWindow=async({id})=>makePopup(id);}
});

test('a replacement window with the same id cannot race a cancelled previous native open',async()=>{
  const first=setup('same-native-id').app;await first.render();let resolve,calls=0;
  openWindow=({id})=>{calls++;return new Promise(r=>{resolve=()=>r(makePopup(id));});};
  try {
    const pending=first.requestNativePopout();await first.close({panelTransfer:true});await pending;
    const replacement=setup('same-native-id').app;await replacement.render();await replacement.requestNativePopout();
    assert.equal(calls,1);assert.equal(replacement.window.windowId,undefined);
    resolve();await new Promise(r=>setImmediate(r));assert.equal(windows.has('same-native-id'),false);
    openWindow=async({id})=>makePopup(id);await replacement.requestNativePopout();
    assert.equal(replacement.window.windowId,'same-native-id');await replacement.close();
  } finally {openWindow=async({id})=>makePopup(id);}
});

test('native harness deadline keeps the internal surface and disposes a late opening',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {app,events}=setup('late-harness');await app.render();let resolve,calls=0;
  openWindow=({id})=>{calls++;return new Promise(r=>{resolve=()=>r(makePopup(id));});};
  try {
    const pending=app.requestNativePopout();t.mock.timers.tick(12001);await pending;
    assert.equal(app.rendered,true);assert.equal(app.window.windowId,undefined);assert.equal(calls,1);
    await app.requestNativePopout();assert.equal(calls,1);
    resolve();await new Promise(r=>setImmediate(r));assert.equal(windows.has('late-harness'),false);
    assert.deepEqual(events,['prepare','bind']);await app.close();
  } finally {openWindow=async({id})=>makePopup(id);t.mock.timers.reset();}
});

test('closed target while adoption is queued cannot fall through to a second native popout',async()=>{
  const {app,events}=setup('closed-before-adopt');await app.render();
  app.beforeMove=()=>windows.get(app.id).window.close();
  await app.requestNativePopout();assert.equal(app.rendered,true);assert.equal(app.window.windowId,undefined);
  assert.deepEqual(events,['prepare','bind']);await app.close();
});
test('attach during pending opening cancels the request without rebinding',async()=>{
  const {app,events}=setup('attach-cancel');await app.render();let resolve;
  openWindow=({id})=>new Promise(r=>{resolve=()=>r(makePopup(id));});
  try{
    const pending=app.requestNativePopout();await app.attachWindow();await pending;
    resolve();await new Promise(r=>setImmediate(r));assert.equal(windows.has('attach-cancel'),false);
    assert.deepEqual(events,['prepare','bind']);await app.close();
  }finally{openWindow=async({id})=>makePopup(id);}
});
