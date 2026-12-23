import {supportsFeature} from './compatibility.js';
const ID='simone-homebrew';
export const TARGET_HIGHLIGHT_SETTING='enhancedTargetIndicator';
const installations=new WeakMap();

/** Local presentation only. Native UserTargets and targetArrows own targeting
 * and privacy; the overlay inherits their transforms and visibility. */
export function installTargetHighlight({game=globalThis.game,hooks=globalThis.Hooks,
 canvas=globalThis.canvas,pixi=globalThis.PIXI,
 Text=globalThis.foundry?.canvas?.containers?.PreciseText}={}) {
 if(!supportsFeature('targetHighlight',game)||!hooks?.on||!pixi?.Graphics||!Text)return null;
 if(installations.has(game))return installations.get(game);
 const records=new Map(),listeners=[];
 const enabled=()=>game.settings.get(ID,TARGET_HIGHLIGHT_SETTING)===true;
 function remove(token) {
  const record=records.get(token);if(!record)return;
  records.delete(token);
  if(!record.container.destroyed){record.container.parent?.removeChild(record.container);record.container.destroy({children:true});}
 }
 function refreshToken(token) {
  const parent=token?.targetArrows;
  if(!enabled()||!game.user?.targets?.has(token)||!parent||parent.destroyed
   ||parent.visible===false||token.document?.isSecret
   ||(token.document?.hidden&&!game.user.isGM)){remove(token);return;}
  const scale=canvas.dimensions?.uiScale??1,w=token.w,h=token.h;
  if(!(w>0&&h>0))return;
  let record=records.get(token);
  if(record&&(record.container.destroyed||record.container.parent!==parent)){remove(token);record=null;}
  if(!record){
   const container=new pixi.Container();container.name='simone-target-highlight';container.eventMode='none';
   const outline=container.addChild(new pixi.Graphics()),badge=container.addChild(new pixi.Graphics());
   const label=container.addChild(new Text('Selected',{fontFamily:'Arial',fontWeight:'bold',fill:0xf3e8ff,fontSize:16*scale}));
   label.anchor.set(0.5);label.eventMode='none';parent.addChild(container);
   record={container,outline,badge,label};records.set(token,record);
  }
  const count=game.user?.targets?.size??0;
  const label=count>1?`Selected ${count}`:'Selected';
  const key=`${w}:${h}:${scale}:${label}`;if(record.layout===key)return;record.layout=key;
  record.label.text=label;
  const margin=5*scale,radius=8*scale;
  record.outline.clear().lineStyle(8*scale,0x111111,0.95).drawRoundedRect(-margin,-margin,w+2*margin,h+2*margin,radius)
   .lineStyle(4*scale,0xc084fc,1).drawRoundedRect(-margin,-margin,w+2*margin,h+2*margin,radius);
  record.label.style.fontSize=16*scale;
  const y=-22*scale,width=record.label.width+18*scale,height=record.label.height+8*scale;
  record.label.position.set(w/2,y);
  record.badge.clear().lineStyle(2*scale,0xc084fc,1).beginFill(0x151515,0.96)
   .drawRoundedRect((w-width)/2,y-height/2,width,height,5*scale).endFill();
 }
 function refresh(){for(const token of new Set([...records.keys(),...(game.user?.targets??[])]))refreshToken(token);}
 const on=(name,callback)=>listeners.push([name,hooks.on(name,callback)]);
 on('targetToken',user=>{if(user.id===game.user?.id)refresh();});
 on('drawToken',refreshToken);
 on('refreshToken',(token,flags)=>{
  if(flags?.refreshTarget||flags?.refreshSize||flags?.refreshShape||flags?.refreshState)refreshToken(token);
 });
 on('destroyToken',remove);
 on('canvasTearDown',()=>{for(const token of [...records.keys()])remove(token);});
 on('canvasReady',refresh);
 const api=Object.freeze({refresh,diagnostics:()=>({overlays:records.size}),
  dispose(){for(const[name,id]of listeners)hooks.off(name,id);for(const token of [...records.keys()])remove(token);installations.delete(game);}});
 installations.set(game,api);refresh();return api;
}
