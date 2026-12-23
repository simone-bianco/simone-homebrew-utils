import test from 'node:test';
import assert from 'node:assert/strict';
import {installTargetHighlight} from '../scripts/core/target-highlight.js';
class Container {
 constructor(){this.children=[];this.visible=true;this.position={set(){}};}
 addChild(child){child.parent=this;this.children.push(child);return child;}
 removeChild(child){this.children=this.children.filter(c=>c!==child);child.parent=null;}
 destroy(){this.destroyed=true;}
}
class Graphics extends Container {clear(){return this;}lineStyle(){return this;}drawRoundedRect(){return this;}beginFill(){return this;}endFill(){return this;}}
class Text extends Container {constructor(text,style){super();this.text=text;this.style=style;this.width=70;this.height=16;this.anchor={set(){}};}}
function fixture(){
 let enabled=true,next=0;const listeners=new Map();
 const hooks={on:(name,fn)=>{const id=++next;listeners.set(id,{name,fn});return id;},off:(_name,id)=>listeners.delete(id)};
 const game={version:'14.370',user:{id:'local',targets:new Set()},settings:{get:()=>enabled}};
 const token={w:100,h:100,document:{},targetArrows:new Container()};
 const args={game,hooks,canvas:{dimensions:{uiScale:1}},pixi:{Container,Graphics},Text};
 const api=installTargetHighlight(args);
 const event=(name,...args)=>{for(const l of [...listeners.values()])if(l.name===name)l.fn(...args);};
 return{api,args,game,token,listeners,event,setEnabled:value=>{enabled=value;}};
}
test('only local targets gain an inert overlay; other user pips/selection unchanged',()=>{
 const f=fixture();f.event('targetToken',{id:'remote'},f.token,true);assert.equal(f.api.diagnostics().overlays,0);
 f.game.user.targets.add(f.token);f.event('targetToken',f.game.user,f.token,true);
 assert.equal(f.api.diagnostics().overlays,1);const overlay=f.token.targetArrows.children[0];assert.equal(overlay.eventMode,'none');
 assert.equal(overlay.children[2].text,'Selected');assert.equal(f.game.user.targets.size,1);
 f.game.user.targets.delete(f.token);f.event('targetToken',f.game.user,f.token,false);assert.equal(f.api.diagnostics().overlays,0);
});
test('hidden/secret/native-invisible indicators are not exposed',()=>{
 for(const mode of ['hidden','isSecret','native']){const f=fixture();f.game.user.targets.add(f.token);
  if(mode==='native')f.token.targetArrows.visible=false;else f.token.document[mode]=true;
  f.api.refresh();assert.equal(f.api.diagnostics().overlays,0);}
});
test('multiple targets display current count on every badge; returning to one removes count',()=>{
 const f=fixture(),other={...f.token,targetArrows:new Container()};
 f.game.user.targets.add(f.token);f.event('targetToken',f.game.user,f.token,true);
 f.game.user.targets.add(other);f.event('targetToken',f.game.user,other,true);
 assert.equal(f.token.targetArrows.children[0].children[2].text,'Selected 2');
 assert.equal(other.targetArrows.children[0].children[2].text,'Selected 2');
 f.game.user.targets.delete(other);f.event('targetToken',f.game.user,other,false);
 assert.equal(f.token.targetArrows.children[0].children[2].text,'Selected');
 assert.equal(f.api.diagnostics().overlays,1);
});
test('redraw/resize are idempotent; disabled setting removes owned objects',()=>{
 const f=fixture();f.game.user.targets.add(f.token);f.api.refresh();const overlay=f.token.targetArrows.children[0];
 f.token.w=200;f.event('refreshToken',f.token,{refreshSize:true});f.api.refresh();
 assert.equal(f.token.targetArrows.children[0],overlay);assert.equal(f.api.diagnostics().overlays,1);
 f.setEnabled(false);f.api.refresh();assert.equal(overlay.destroyed,true);assert.equal(f.game.user.targets.size,1);
});
test('native parent replacement, token destruction and scene teardown release owned graphics',()=>{
 const f=fixture();f.game.user.targets.add(f.token);f.api.refresh();const old=f.token.targetArrows.children[0];
 f.token.targetArrows=new Container();f.event('drawToken',f.token);assert.equal(old.destroyed,true);
 f.event('destroyToken',f.token);assert.equal(f.api.diagnostics().overlays,0);
 f.api.refresh();f.event('canvasTearDown');assert.equal(f.api.diagnostics().overlays,0);
});
test('installer is bounded/idempotent and disposal removes hooks',()=>{
 const f=fixture();assert.equal(installTargetHighlight(f.args),f.api);assert.equal(f.listeners.size,6);
 f.api.dispose();assert.equal(f.listeners.size,0);f.args.game.version='changed';assert.equal(installTargetHighlight(f.args),null);
});
