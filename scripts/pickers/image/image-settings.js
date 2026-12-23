import {EMPTY_REGISTRY,validateRegistry,newRoot} from './image-roots.js';
import {normalizeDataDirectory,normalizeLibraryDirectory,directoryCommand,decodedProviderSegments} from './image-paths.js';
import {invalidateImageCatalog} from './image-catalog.js';
import {updateNativeImagePickerOverride} from './image-native-adapter.js';
const ID='simone-homebrew',KEY='imageLibraries';
const {ApplicationV2,HandlebarsApplicationMixin,DialogV2}=foundry.applications.api;

export function getImageRegistry() {
  try{return validateRegistry(game.settings.get(ID,KEY));}
  catch(e){console.warn('[Simone Image Library] Invalid library settings',e);return EMPTY_REGISTRY;}
}
export function getImageRecent(){try{return game.settings.get(ID,'imageRecent')??{recent:[],pinned:[]};}catch{return {recent:[],pinned:[]};}}
export async function saveImageRecent(value){await game.settings.set(ID,'imageRecent',{recent:(value.recent??[]).slice(0,12),pinned:(value.pinned??[]).slice(0,30)});}

async function commitRegistry(next) {
  if(!game.user?.isGM)throw Error('Only GM can manage image libraries');
  const prev=getImageRegistry();
  const verified=validateRegistry({...next,revision:prev.revision+1});
  await game.settings.set(ID,KEY,{version:1,revision:verified.revision,roots:verified.roots.map(x=>({...x})),defaults:{...verified.defaults}});
  return verified;
}
const escapeHTML=text=>String(text??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');

async function editRoot(original=null) {
  const current=original??{label:'',path:'assets/',source:'data',visibility:'gm',writable:true};
  const content=`<div class="sip-image-form">
    <label>Nome libreria (facoltativo)<input name="label" type="text" maxlength="80" value="${escapeHTML(current.label)}"></label>
    <label>Directory relativa a Data<input name="path" type="text" required value="${escapeHTML(current.path)}"></label>
    <label>Sorgente<select name="source"><option value="data" ${current.source!=='public'?'selected':''}>Data</option><option value="public" ${current.source==='public'?'selected':''}>Core / public (sola lettura)</option></select></label>
    <label>Visibilità<select name="visibility"><option value="gm" ${current.visibility==='gm'?'selected':''}>Solo GM (nella libreria)</option><option value="player" ${current.visibility==='player'?'selected':''}>Condivisa GM + Player</option></select></label>
    <label><input name="writable" type="checkbox" ${current.writable?'checked':''}> Consenti upload tramite il picker (richiede permessi Foundry)</label>
    <p class="hint">La visibilità non protegge l'URL del file sul server. La cartella deve esistere.</p></div>`;
  const result=await DialogV2.prompt({window:{title:original?'Modifica libreria immagini':'Aggiungi libreria immagini'},content,
    ok:{label:'Verifica e salva',callback:(_e,_b,d)=>{
      const el=d.element;
      return {label:el.querySelector('[name="label"]').value.trim(),path:el.querySelector('[name="path"]').value.trim(),source:el.querySelector('[name="source"]').value,visibility:el.querySelector('[name="visibility"]').value,writable:el.querySelector('[name="writable"]').checked};
    }},close:()=>null});
  if(!result)return null;
  if(result.source==='public')result.writable=false;
  const path=result.writable?normalizeDataDirectory(result.path):normalizeLibraryDirectory(result.path);
  if(!path)throw Error('Directory Data invalida. Indicare un percorso relativo, es. assets/PG/Portraits.');
  const listed=await foundry.applications.apps.FilePicker.browse(result.source,directoryCommand(path));
  if(decodedProviderSegments(listed?.target)?.join('/')!==path||!Array.isArray(listed.files)||!Array.isArray(listed.dirs))throw Error('IMAGE_ROOT_BROWSE_INVALID');
  return original?{...original,...result,path}:{...newRoot({...result,path})};
}

export class ImageLibraryManager extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS={id:'simone-image-manager',classes:['sip-image-manager'],window:{title:'Gestione librerie immagini Simone',resizable:true},position:{width:730,height:530}};
  static PARTS={body:{template:`modules/${ID}/templates/pickers/image-library-manager.hbs`,scrollable:['']}};
  #controller=null;
  async _prepareContext(options){const c=await super._prepareContext(options),reg=getImageRegistry();return {...c,roots:reg.roots.map(root=>({...root,gm:root.visibility==='gm',player:root.visibility==='player',public:root.source==='public',gmDefault:reg.defaults.gm===root.id,playerDefault:reg.defaults.player===root.id})),hasRoots:Boolean(reg.roots.length)};}
  async _onRender(context,options){await super._onRender(context,options);this.#controller?.abort();const controller=new AbortController();this.#controller=controller;
    this.element.addEventListener('click',event=>{const button=event.target.closest('[data-sip-action]');if(!button)return;event.preventDefault();void this.#act(button.dataset.sipAction,button.dataset.id).catch(e=>ui.notifications.error(e.message));},{signal:controller.signal});
  }
  async #act(action,id){let registry=getImageRegistry(),roots=registry.roots.map(x=>({...x})),defaults={...registry.defaults};
    if(action==='add'){const created=await editRoot();if(!created)return;roots.push(created);}
    else if(action==='edit'){const index=roots.findIndex(x=>x.id===id);if(index<0)return;const edited=await editRoot(roots[index]);if(!edited)return;roots[index]=edited;}
    else if(action==='remove'){
      const root=roots.find(x=>x.id===id);if(!root)return;
      const yes=await DialogV2.confirm({window:{title:'Rimuovere libreria?'} ,content:`Rimuovere <strong>${escapeHTML(root.label||root.path)}</strong> dalla libreria? I file e gli URL esistenti non saranno modificati.`});
      if(!yes)return;roots=roots.filter(x=>x.id!==id);for(const role of ['gm','player'])if(defaults[role]===id)defaults[role]=null;
    } else if(action==='default-gm'||action==='default-player'){
      const role=action==='default-gm'?'gm':'player';const root=roots.find(x=>x.id===id);
      if(!root?.writable || (role==='player'&&root.visibility!=='player'))throw Error('Default upload non consentito per questa libreria');
      defaults[role]=defaults[role]===id?null:id;
    } else return;
    await commitRegistry({...registry,roots,defaults});await this.render({force:true});
  }
  async close(options={}){this.#controller?.abort();return super.close(options);}
}

export function registerImageSettings(){
  Hooks.on('updateUser',(user,changes)=>{
    if(user.id===game.user?.id&&Object.keys(changes).some(key=>key==='role'||key==='permissions'||key.startsWith('permissions.'))){invalidateImageCatalog();Hooks.callAll('simoneImageLibrariesChanged');}
  });
  game.settings.register(ID,KEY,{name:'Image Library Roots',scope:'world',config:false,type:Object,default:{version:1,revision:0,roots:[],defaults:{gm:null,player:null}},onChange:()=>{invalidateImageCatalog();Hooks.callAll('simoneImageLibrariesChanged');}});
  game.settings.register(ID,'imageRecent',{name:'Image Library Recent Paths',scope:'client',config:false,type:Object,default:{recent:[],pinned:[]}});
  game.settings.register(ID,'imageViewMode',{name:'Image Library Display Mode',scope:'client',config:false,type:String,default:'large'});
  game.settings.register(ID,'imageSortMode',{name:'Image Library Sort Mode',scope:'client',config:false,type:String,default:'created-desc'});
  game.settings.register(ID,'imagePickerSize',{name:'Image Picker Window Size',scope:'client',config:false,type:Object,default:{}});
  game.settings.register(ID,'imageUploadJournal',{name:'Image Library Pending Uploads',scope:'client',config:false,type:Object,default:{jobs:[]}});
  game.settings.register(ID,'imagePickerNativeOverride',{
    name:'Simone Image Picker per le immagini Foundry',
    hint:'Intercetta i picker image quando esistono librerie configurate. File generici, audio, video, textures/tiles e storage S3 restano nativi. Disattivabile senza modificare gli asset.',
    scope:'world',config:true,type:Boolean,default:true,
    onChange: value=>updateNativeImagePickerOverride(value)
  });
  game.settings.registerMenu(ID,'imageLibraryManager',{name:'Librerie immagini Simone',label:'Gestisci librerie immagini',hint:'Configura cartelle GM, condivise e upload predefiniti.',icon:'fa-solid fa-images',type:ImageLibraryManager,restricted:true});
}
