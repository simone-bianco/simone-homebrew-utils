const originals=new WeakMap();
export function grapplePresentation(effect) {
  const module=globalThis.game?.modules?.get('chris-premades'),api=module?.api?.combatActions2014;
  return module?.active&&api?.version===1?api.describeEffect?.(effect)??null:null;
}
/** Prepared UI values only; no source, status, dependency or rule mutation. */
export function prepareGrappleIcon(effect) {
  const old=originals.get(effect);
  if(old){effect.showIcon=effect._source.showIcon;effect.img=effect._source.img;originals.delete(effect);}
  const row=grapplePresentation(effect);if(!row)return;
  originals.set(effect,true);
  if(row.hidden)effect.showIcon=0;
  else if(row.showIcon===2)effect.showIcon=2;
  if(row.img)effect.img=row.img;
}
