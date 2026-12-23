import {folderDropIntent} from './state.js';
export {buildDirectoryTree} from './tree.js';
export {createCompendiumFolders} from './folders.js';
export * from './state.js';
export const DIRECTORY_TEMPLATE='modules/simone-homebrew/templates/directory-tree.hbs';
let stylesReady;
export async function loadDirectoryWidget(){
  if(globalThis.document?.head)await (stylesReady??=new Promise((resolve,reject)=>{
    const link=document.createElement('link');link.rel='stylesheet';link.href=new URL('../../../styles/directory.css',import.meta.url).href;
    link.dataset.simoneDirectoryStyles='';link.onload=resolve;link.onerror=()=>{link.remove();stylesReady=null;reject(Error('DIRECTORY_STYLE_LOAD_FAILED'));};document.head.append(link);
  }));
  await globalThis.foundry?.applications?.handlebars?.loadTemplates?.([DIRECTORY_TEMPLATE]);
}
export function directoryMenuTarget(element){
  const row=element.closest?.('[data-definition-uuid]'),folder=row?null:element.closest?.('[data-folder-id]');
  return {isDefinition:Boolean(row),isFolder:Boolean(folder),element:row??folder};
}
/** specs = [action, localized label, icon, definition|folder, requiresWrite]. */
export function directoryMenuEntries(specs,canMutate,eventName='simone:directory-action'){
  return specs.map(([action,name,icon,kind,write])=>({name,icon:`<i class="fa-solid fa-${icon}"></i>`,
    condition:element=>{const target=directoryMenuTarget(element);return (kind==='definition'?target.isDefinition:target.isFolder)&&(!write||canMutate());},
    callback:element=>(directoryMenuTarget(element).element??element)?.dispatchEvent?.(new CustomEvent(eventName,{bubbles:true,detail:{action}}))}));
}
const dragEvents=['dragstart','dragover','dragleave','dragend','drop'];
/** Reusable native directory interaction widget. No domain imports, sockets or document scans.
 * The caller supplies validated persistence commands and the external row drag contract.
 */
export class DirectoryWidget{
  #root;#menus=[];#menuRoot;#dragKind;#listener;#pending=false;
  constructor(options){this.options=options;this.#listener=e=>void this.#handle(e).catch(error=>this.options.report(error));}
  async bind(root){
    for(const menu of this.#menus)if(menu.target)await menu.close({animate:false});
    this.#unbind();this.#root=root;if(!root)return;
    const ContextMenu=globalThis.CONFIG?.ux?.ContextMenu;
    if(ContextMenu&&root!==this.#menuRoot){
      const entries=this.options.menuEntries;
      this.#menus=[new ContextMenu(root,'[data-directory-menu]',entries,{eventName:'click',jQuery:false,fixed:true,relative:'target'}),
        new ContextMenu(root,'.smd-entry, .smd-folder-header',entries,{jQuery:false,fixed:true})];
      this.#menuRoot=root;
    }
    for(const type of dragEvents)root.addEventListener(type,this.#listener);
  }
  #unbind(){for(const type of dragEvents)this.#root?.removeEventListener(type,this.#listener);}
  #clear(){this.#root?.querySelectorAll('.smd-drop-before,.smd-drop-after,.smd-drop-inside,.smd-drop-root').forEach(e=>e.classList.remove('smd-drop-before','smd-drop-after','smd-drop-inside','smd-drop-root'));}
  async close(){this.#clear();this.#unbind();for(const menu of this.#menus)if(menu.target)await menu.close({animate:false});this.#menus=[];this.#root=null;this.#menuRoot=null;}
  async #handle(event){
    const target=event.target;if(!target?.closest)return;
    const opts=this.options;
    if(event.type==='dragend'||event.type==='dragleave'){this.#clear();if(event.type==='dragend')this.#dragKind=null;return;}
    if(event.type==='dragstart'){
      const header=target.closest('[data-folder-drag]'),row=target.closest('[data-definition-uuid]');
      if(header){if(!opts.canMutate()){event.preventDefault();return;}this.#dragKind='folder';
        event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',JSON.stringify({type:'SimoneDirectoryFolder',owner:opts.ownerId,folderId:header.closest('[data-folder-id]').dataset.folderId}));}
      else if(row?.draggable){const data=opts.dragData(row);if(!data){event.preventDefault();return;}this.#dragKind='definition';event.dataTransfer.effectAllowed='all';event.dataTransfer.setData('text/plain',JSON.stringify(data));}
      return;
    }
    const zone=target.closest('[data-folder-id], [data-root-drop]');if(!zone||!opts.canMutate())return;
    if(event.type==='dragover'){
      event.preventDefault();event.dataTransfer.dropEffect='move';this.#clear();
      const header=target.closest('.smd-folder-header');
      if(this.#dragKind==='folder'&&header)header.classList.add(`smd-drop-${folderDropIntent(event.clientY,header.getBoundingClientRect())}`);
      else zone.classList.add('smd-drop-root');return;
    }
    if(event.type!=='drop'||this.#pending)return;
    let data;try{data=JSON.parse(event.dataTransfer?.getData('text/plain')||'{}');}catch{this.#clear();return;}
    const folderId=data.type==='SimoneDirectoryFolder'&&data.owner===opts.ownerId?data.folderId:null;
    const entry=opts.parseDrop(data);if(!folderId&&!entry){this.#clear();return;}
    event.preventDefault();event.stopPropagation();this.#pending=true;
    try{
      let result;
      if(folderId){
        const targetId=target.closest('[data-folder-id]')?.dataset.folderId??null;if(targetId===folderId)return;
        const header=target.closest('.smd-folder-header');const intent=header?folderDropIntent(event.clientY,header.getBoundingClientRect()):'inside';
        result=await opts.moveFolder(folderId,targetId?(intent==='inside'?{parentId:targetId}:{targetId,sortBefore:intent==='before'}):{parentId:null});
        if(result.success&&result.parentId)opts.expand(result.parentId);
      }else{
        result=await opts.moveDefinition(entry.uuid,zone.dataset.folderId||null,{expectedRevision:entry.revision});
        if(result.success&&zone.dataset.folderId)opts.expand(zone.dataset.folderId);
      }
      if(!result.success)throw Error([result.code,...result.errors??[]].join(': '));
      await opts.render();
    }finally{this.#clear();this.#dragKind=null;this.#pending=false;}
  }
}
