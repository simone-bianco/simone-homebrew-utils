import {allowedRoots,findAllowedRoot} from './image-roots.js';
import {getImageRegistry,getImageRecent,saveImageRecent,ImageLibraryManager} from './image-settings.js';
import {ensureImageRoot,imageCatalogStats,invalidateImageCatalog,patchImageRoot} from './image-catalog.js';
import {queryAssets,autocompleteDirectory,normalizeSearch} from './image-query.js';
import {parseRelativeDirectory} from './image-paths.js';
import {uploadImages,uploadDestination,createImageDirectory,reconcileUploadIntents,unresolvedUploads} from './image-upload.js';
import {ImageThumbnailSession} from './image-thumbnails.js';
export {invalidateImageCatalog,imageCatalogStats} from './image-catalog.js';

const ID='simone-homebrew';
const {ApplicationV2,HandlebarsApplicationMixin}=foundry.applications.api;

export class SimoneImagePicker extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS={classes:['sip-image-picker'],window:{title:'Simone Image Library',resizable:true,contentClasses:['sip-image-content']},position:{width:990,height:720}};
  static PARTS={
    header:{template:`modules/${ID}/templates/pickers/image-picker-header.hbs`},
    gallery:{template:`modules/${ID}/templates/pickers/image-picker-gallery.hbs`,scrollable:['']},
    footer:{template:`modules/${ID}/templates/pickers/image-picker-footer.hbs`}
  };
  #registry;#current;#resolve;#settled=false;#mediaType;#allowUpload;
  #rootId='all';#scope='/';#pathDraft='/';#query='';#view='large';#page=0;
  #snapshots=new Map();#allCache=null;#filterCache=null;#revision=0;
  #selectedKey=null;#selectedPath='';#progress='Pronto';#uploadMessage='';
  #loading=false;#loadGeneration=0;#loadStarted=false;#uploadBusy=false;
  #listener=null;#boundElement=null;#hooksId=null;#thumbs;#observer=null;#searchTimer=null;
  #recent;#comboIndex=-1;
  #confirming=false;
  #sizeTimer=null;
  #sort='created-desc';
  #resultFrame=null;
  #previewApp=null;

  constructor({current='',onResult,mediaType='image',allowUpload=true,...options}={}) {
    const size=game.settings.get(ID,'imagePickerSize')?.[game.user.id]??{};
    const width=Math.min(window.innerWidth-32,Math.max(620,Number(size.width)||990));
    const height=Math.min(window.innerHeight-32,Math.max(450,Number(size.height)||720));
    super({...options,position:{width,height,...options.position}});
    this.#registry=getImageRegistry();this.#current=String(current||'');
    this.#selectedPath=this.#current;
    this.#resolve=typeof onResult==='function'?onResult:()=>{};
    this.#mediaType=mediaType;this.#allowUpload=allowUpload!==false;
    this.#recent=getImageRecent();
    const saved=game.settings.get(ID,'imageViewMode');
    this.#view=['large','huge','list'].includes(saved)?saved:'large';
    this.#sort=game.settings.get(ID,'imageSortMode')==='name'?'name':'created-desc';
    this.#thumbs=new ImageThumbnailSession(JSON.stringify([game.world?.id,game.user.id,game.user.isGM,this.#registry.revision]));
  }

  #roots(){return game.user.can?.('FILES_BROWSE')?allowedRoots(this.#registry,game.user):[];}
  #visibleImages(){
    const signature=[game.user.id,game.user.isGM,this.#revision,this.#rootId,this.#registry.revision].join(':');
    if(this.#allCache?.signature===signature)return this.#allCache.images;
    const images=new Map();
    for(const root of this.#roots()) {
      if(this.#rootId!=='all' && this.#rootId!==root.id)continue;
      for(const item of this.#snapshots.get(root.id)?.images??[])if(!images.has(item.key))images.set(item.key,item);
    }
    const value=[...images.values()];
    this.#allCache={signature,images:value};
    return value;
  }
  #results(){
    const key=JSON.stringify([this.#revision,this.#rootId,this.#scope,this.#query,this.#page,this.#sort]);
    if(this.#filterCache?.key===key)return this.#filterCache.result;
    const result=queryAssets(this.#visibleImages(),{query:this.#query,scope:this.#scope,rootId:this.#rootId,page:this.#page,pageSize:144,sort:this.#sort});
    this.#page=result.page;
    this.#filterCache={key,result};
    return result;
  }
  #recentChips(){
    const keys=[...(this.#recent.pinned??[]),...(this.#recent.recent??[])];
    const known=new Set(),out=[];
    for(const entry of keys){
      const root=findAllowedRoot(this.#registry,game.user,entry?.rootId);
      if(!root || typeof entry?.path!=='string')continue;
      const path=String(entry.path),id=`${root.id}:${path}`;
      if(!parseRelativeDirectory(path)||known.has(id))continue;
      known.add(id);out.push({rootId:root.id,path,index:out.length,label:`${root.label||root.path} ${path==='/'?'':path}`.slice(-34),fullLabel:`${this.#libraryText(root)} ${path}`});
      if(out.length>=12)break;
    }
    return out;
  }
  async _prepareContext(options){
    const base=await super._prepareContext(options),roots=this.#roots();
    const result=this.#results(),selected=roots.find(x=>x.id===this.#rootId);
    const dest=uploadDestination({registry:this.#registry,user:game.user,rootId:this.#rootId,scope:this.#scope,allowUpload:this.#allowUpload});
    const libraryText=root=>root?`${root.label?`${root.label} · `:''}${root.source==='public'?'[public] ':''}${root.path}`:'Tutte / All';
    const status=!game.user.can('FILES_BROWSE')?'Permesso di sfogliare i file revocato':this.#loading?this.#progress:(roots.length===0?'Nessuna libreria configurata':
      [...this.#snapshots.values()].some(s=>!s.complete)?'Catalogo incompleto: alcune directory non sono disponibili':
      [...this.#snapshots.values()].some(s=>s.cached)?'Catalogo dalla cache · aggiorna se hai aggiunto file esternamente':'Catalogo pronto');
    const selectedItem=this.#visibleImages().find(x=>x.key===this.#selectedKey);
    const pageSet=new Set([0,result.pages-1]);
    for(let p=Math.max(0,result.page-2);p<=Math.min(result.pages-1,result.page+2);p++)pageSet.add(p);
    const pageButtons=[];let previousPage=-1;
    for(const index of [...pageSet].sort((a,b)=>a-b)){if(previousPage>=0&&index>previousPage+1)pageButtons.push({ellipsis:true});pageButtons.push({index,label:index+1,current:index===result.page});previousPage=index;}
    return {...base,appId:this.id,isGM:game.user.isGM,isAll:this.#rootId==='all',relative:this.#pathDraft,query:this.#query,
      libraries:[{id:'all',label:'Tutte / All',selected:this.#rootId==='all'},...roots.map(r=>({id:r.id,label:libraryText(r),selected:this.#rootId===r.id}))],
      activeLibraryLabel:libraryText(selected),recentChips:this.#recentChips(),
      large:this.#view==='large',huge:this.#view==='huge',list:this.#view==='list',view:this.#view,
      sortCreated:this.#sort==='created-desc',sortName:this.#sort==='name',
      images:result.items.map(x=>({...x,selected:x.key===this.#selectedKey})),hasImages:result.items.length>0,
      emptyMessage:!game.user.can('FILES_BROWSE')?'Non hai il permesso di sfogliare i file.':roots.length===0?'Configura una libreria immagini dalle impostazioni Simone':this.#loading?'Indicizzazione in corso...':this.#query?'Nessuna immagine corrisponde alla ricerca':'Nessuna immagine in questa libreria o cartella',
      canManage:game.user.isGM && !roots.length,
      statusLabel:imageCatalogStats().diskCache==='unavailable'?`${status} · Cache disco non disponibile`:status,resultCount:result.total,displayPage:result.page+1,pageCount:result.pages,
      hasPrev:result.page>0,hasNext:result.page<result.pages-1,
      pageButtons,showStatus:this.#loading||!roots.length||[...this.#snapshots.values()].some(s=>!s.complete)||imageCatalogStats().diskCache==='unavailable',
      hasSelection:!!selectedItem,selectedPath:selectedItem?.url??this.#selectedPath,
      canUpload:!!dest&&!this.#uploadBusy&&this.#pathDraft===this.#scope,
      canCreateDirectory:game.user.isGM&&!!dest&&this.#rootId!=='all'&&this.#allowUpload,
      uploadDestinationLabel:this.#pathDraft!==this.#scope?'Percorso non confermato: premi Invio prima di caricare':dest?`Destinazione: ${dest.dir}`:'Upload non disponibile: configura directory e permessi',
      uploadMessage:this.#uploadMessage,uploadBusy:this.#uploadBusy,pendingUploadCount:unresolvedUploads().length};
  }
  async _onRender(context,options){
    await super._onRender(context,options);
    const el=this.element;
    if(this.#boundElement!==el){
      this.#listener?.abort();this.#listener=new AbortController();this.#boundElement=el;
      const resize=el.querySelector('.window-resize-handle');
      resize?.addEventListener('pointerdown',event=>{if(event.button===0)resize.setPointerCapture(event.pointerId);},{signal:this.#listener.signal});
      el.addEventListener('input',e=>this.#input(e),{signal:this.#listener.signal});
      el.addEventListener('keydown',e=>this.#keydown(e),{signal:this.#listener.signal});
      el.addEventListener('click',e=>this.#click(e),{signal:this.#listener.signal});
      el.addEventListener('focusin',e=>{
        if(e.target.name==='imageLibrarySearch'){
          const current=this.#libraryText(this.#roots().find(x=>x.id===this.#rootId));
          this.#filterLibraries(e.target.value===current?'':e.target.value);
        }
        if(e.target.name==='imageRelative')this.#showSuggestions();
      },{signal:this.#listener.signal});
      el.addEventListener('focusout',event=>{
        const combo=event.target.closest?.('.sip-image-library-combo');
        if(combo&&!combo.contains(event.relatedTarget))this.#closeLibraries();
        const row=event.target.closest?.('.sip-image-relative-row');
        if(row&&!row.contains(event.relatedTarget)){row.querySelector('[data-sip-suggestions]').hidden=true;row.querySelector('input').setAttribute('aria-expanded','false');}
      },{signal:this.#listener.signal});
      el.addEventListener('pointerdown',event=>{if(!event.target.closest?.('.sip-image-library-combo'))this.#closeLibraries();},{signal:this.#listener.signal});
      el.addEventListener('dblclick',e=>{const item=e.target.closest('[data-sip-image-key]');if(item){this.#choose(item.dataset.sipImageKey);void this.#confirm();}},{signal:this.#listener.signal});
      el.addEventListener('change',e=>{if(e.target.matches('[data-sip-files]'))void this.#upload(Array.from(e.target.files??[]));
        if(e.target.name==='imageSort'){this.#sort=e.target.value==='name'?'name':'created-desc';this.#page=0;this.#filterCache=null;void game.settings.set(ID,'imageSortMode',this.#sort);void this.render({parts:['gallery','footer']});}
      },{signal:this.#listener.signal});
      window.addEventListener('dragover',e=>this.#dragOver(e),{capture:true,signal:this.#listener.signal});
      window.addEventListener('drop',e=>this.#drop(e),{capture:true,signal:this.#listener.signal});
      this.#hooksId=Hooks.on('simoneImageLibrariesChanged',()=>this.#policyChanged());
    }
    this.#attachThumbnails();
    const upload=this.element.querySelector('[data-sip-action="pick-upload"]');
    if(upload)upload.disabled=!uploadDestination({registry:this.#registry,user:game.user,rootId:this.#rootId,scope:this.#scope,allowUpload:this.#allowUpload})||this.#uploadBusy||this.#pathDraft!==this.#scope;
    if(!this.#loadStarted){this.#loadStarted=true;void this.#load();}
  }

  #libraryText(root){return root?`${root.label?`${root.label} · `:''}${root.source==='public'?'[public] ':''}${root.path}`:'Tutte / All';}

  _onPosition(position){
    super._onPosition(position);
    clearTimeout(this.#sizeTimer);
    if(position.width>=620&&position.height>=450)this.#sizeTimer=setTimeout(()=>this.#saveSize(position),250);
  }
  #saveSize(position=this.position){
    if(position.width<620||position.height<450)return;
    const sizes=game.settings.get(ID,'imagePickerSize')??{};
    void game.settings.set(ID,'imagePickerSize',{...sizes,[game.user.id]:{width:Math.round(position.width),height:Math.round(position.height)}}).catch(()=>{});
  }

  async #load(refresh=false){
    const current=++this.#loadGeneration;this.#loading=true;this.#progress='Indicizzazione immagini...';
    const roots=this.#roots().filter(root=>this.#rootId==='all'||root.id===this.#rootId);
    let done=0;
    const onProgress=progress=>{if(current!==this.#loadGeneration)return;
      if(progress.status==='stale')this.#progress='Cache scaduta · aggiornamento...';
      else if(progress.visited)this.#progress=`Scansione: ${progress.visited}/${progress.queued} cartelle`;
    };
    await Promise.all(roots.map(async root=>{
      const snapshot=await ensureImageRoot(root,this.#registry,game.user,{refresh,onProgress});
      if(current!==this.#loadGeneration)return;
      if(snapshot)this.#snapshots.set(root.id,snapshot);
      done++;this.#progress=`Librerie indicizzate: ${done}/${roots.length}`;
      this.#revision++;this.#filterCache=null;this.#allCache=null;
      this.#queueResultsRender();
    }));
    if(current!==this.#loadGeneration)return;
    this.#loading=false;
    if(this.#current&&!this.#selectedKey) {
      const found=this.#visibleImages().find(x=>x.url===this.#current);
      if(found){this.#selectedKey=found.key;this.#selectedPath=found.url;}
    }
    this.#queueResultsRender();
  }
  #queueResultsRender(){
    if(this.#resultFrame!==null||!this.rendered)return;
    this.#resultFrame=requestAnimationFrame(()=>{this.#resultFrame=null;if(this.rendered&&!this.#settled)void this.render({parts:['gallery','footer']});});
  }
  #policyChanged(){
    this.#registry=getImageRegistry();this.#loadGeneration++;
    if(this.#rootId!=='all'&&!findAllowedRoot(this.#registry,game.user,this.#rootId))this.#rootId='all';
    this.#snapshots.clear();this.#revision++;this.#filterCache=null;this.#allCache=null;this.#selectedKey=null;
    this.#selectedPath='';this.#current='';
    this.#uploadMessage='';void this.#previewApp?.close();this.#previewApp=null;
    this.#thumbs.dispose();this.#thumbs=new ImageThumbnailSession(JSON.stringify([game.world?.id,game.user.id,game.user.isGM,this.#registry.revision]));
    if(this.rendered){void this.render({force:true});void this.#load();}
  }
  #input(e){
    if(e.target.name==='imageSearch'){
      this.#query=e.target.value;this.#page=0;this.#filterCache=null;
      clearTimeout(this.#searchTimer);
      this.#searchTimer=setTimeout(()=>{if(this.rendered)void this.render({parts:['gallery','footer']});},135);
    } else if(e.target.name==='imageRelative') {
      this.#pathDraft=e.target.value;this.#showSuggestions();
      // A draft path must NEVER silently upload into the previously committed folder.
      const zone=this.element.querySelector('.sip-image-drop-zone small');
      if(zone && this.#pathDraft!==this.#scope)zone.textContent='Percorso non confermato: premi Invio prima di caricare';
      const button=this.element.querySelector('[data-sip-action="pick-upload"]');
      if(button)button.disabled=this.#pathDraft!==this.#scope;
    } else if(e.target.name==='imageLibrarySearch')this.#filterLibraries(e.target.value);
  }
  #filterLibraries(value){
    const list=this.element.querySelector('.sip-image-library-options');if(!list)return;
    const normalize=normalizeSearch(value),options=[...list.querySelectorAll('[data-sip-root]')];
    for(const node of options)node.hidden=!!normalize&&!normalizeSearch(node.textContent).includes(normalize);
    list.hidden=false;this.element.querySelector('[name="imageLibrarySearch"]')?.setAttribute('aria-expanded','true');this.#comboIndex=-1;
  }
  #closeLibraries(){const list=this.element.querySelector('.sip-image-library-options');if(list)list.hidden=true;
    const input=this.element.querySelector('[name="imageLibrarySearch"]');if(input){input.setAttribute('aria-expanded','false');input.value=this.#libraryText(this.#roots().find(x=>x.id===this.#rootId));input.removeAttribute('aria-activedescendant');}}
  #showSuggestions(){
    const box=this.element.querySelector('[data-sip-suggestions]');if(!box||this.#rootId==='all')return;
    const folders=this.#snapshots.get(this.#rootId)?.folders??[];
    const recents=(this.#recent.recent??[]).filter(x=>x.rootId===this.#rootId).map(x=>x.path.slice(1));
    const suggestions=autocompleteDirectory(folders,this.#pathDraft,recents,8,{scope:this.#scope,browsing:this.#pathDraft===this.#scope});
    box.replaceChildren();box.hidden=!suggestions.length;
    this.element.querySelector('[name="imageRelative"]')?.setAttribute('aria-expanded',String(suggestions.length>0));
    for(const dir of suggestions){const b=document.createElement('button');b.type='button';b.dataset.sipSuggestion=`/${dir}`;b.textContent=`/${dir}`;box.appendChild(b);}
  }
  #keydown(e){
    const name=e.target.name;
    if(e.target.hasAttribute?.('data-sip-suggestion')){
      if(e.key==='ArrowDown'){e.preventDefault();(e.target.nextElementSibling??e.target).focus();return;}
      if(e.key==='ArrowUp'){e.preventDefault();(e.target.previousElementSibling??this.element.querySelector('[name="imageRelative"]')).focus();return;}
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.element.querySelector('[name="imageRelative"]').focus();this.element.querySelector('[data-sip-suggestions]').hidden=true;return;}
    }
    if(name==='imageRelative'){
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.element.querySelector('[data-sip-suggestions]').hidden=true;e.target.setAttribute('aria-expanded','false');return;}
      if(e.key==='Enter'){e.preventDefault();this.#commitScope(this.#pathDraft);}
      if(e.key==='ArrowDown'){const first=this.element.querySelector('[data-sip-suggestion]');if(first){e.preventDefault();first.focus();}}
    } else if(name==='imageLibrarySearch'){
      const list=this.element.querySelector('.sip-image-library-options');
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.#closeLibraries();return;}
      if(e.key==='Tab'){this.#closeLibraries();return;}
      if(!['ArrowDown','ArrowUp','Home','End','Enter'].includes(e.key))return;
      e.preventDefault();if(list.hidden)this.#filterLibraries('');
      const options=[...list.querySelectorAll('[data-sip-root]')].filter(n=>!n.hidden);
      if(!options.length)return;
      if(e.key==='Enter'){const selected=options[Math.max(0,this.#comboIndex)];this.#setRoot(selected.dataset.sipRoot);return;}
      if(e.key==='Home')this.#comboIndex=0;
      else if(e.key==='End')this.#comboIndex=options.length-1;
      else this.#comboIndex=this.#comboIndex<0?(e.key==='ArrowDown'?0:options.length-1):(this.#comboIndex+(e.key==='ArrowDown'?1:-1)+options.length)%options.length;
      options.forEach((node,i)=>{node.classList.toggle('focused',i===this.#comboIndex);node.id=`${this.id}-option-${i}`;});
      options[this.#comboIndex].scrollIntoView({block:'nearest'});
      e.target.setAttribute('aria-activedescendant',options[this.#comboIndex].id);
    }
  }
  #commitScope(input){
    if(!game.user.isGM || this.#rootId==='all')return false;
    if(!parseRelativeDirectory(input)){
      this.#uploadMessage='Percorso relativo non valido';void this.render({parts:['footer']});return false;
    }
    this.#scope=input;this.#pathDraft=input;this.#page=0;this.#filterCache=null;
    const root=this.#snapshots.get(this.#rootId);
    if(root?.folders.includes(input.slice(1)))void this.#saveRecent(this.#rootId,input);
    this.element.querySelector('[data-sip-suggestions]')?.setAttribute('hidden','');
    void this.render({parts:['gallery','footer']});
    return true;
  }
  async #saveRecent(rootId,path){
    if(!findAllowedRoot(this.#registry,game.user,rootId)||!parseRelativeDirectory(path))return;
    const recent=[{rootId,path},...(this.#recent.recent??[]).filter(x=>x.rootId!==rootId||x.path!==path)].slice(0,12);
    this.#recent={...this.#recent,recent};await saveImageRecent(this.#recent);
  }
  #setRoot(rootId){if(rootId!=='all'&&!findAllowedRoot(this.#registry,game.user,rootId))return;
    this.#rootId=rootId;this.#scope='/';this.#pathDraft='/';this.#page=0;this.#filterCache=null;this.#allCache=null;
    this.#closeLibraries();void this.render({force:true});void this.#load();
  }
  #choose(key){const item=this.#visibleImages().find(x=>x.key===key);if(!item)return;
    this.#selectedKey=key;this.#selectedPath=item.url;
    for(const card of this.element.querySelectorAll('[data-sip-image-key]')){
      const selected=card.dataset.sipImageKey===key;
      card.classList.toggle('selected',selected);card.setAttribute('aria-pressed',String(selected));
    }
    void this.render({parts:['footer']});
  }
  async #click(e){const root=e.target.closest('[data-sip-root]');if(root){e.preventDefault();this.#setRoot(root.dataset.sipRoot);return;}
    const suggestion=e.target.closest('[data-sip-suggestion]');if(suggestion){e.preventDefault();this.#commitScope(suggestion.dataset.sipSuggestion);const field=this.element.querySelector('[name="imageRelative"]');if(field){field.value=this.#scope;field.focus();}return;}
    const recent=e.target.closest('[data-sip-recent]');if(recent){e.preventDefault();const entry=this.#recentChips()[Number(recent.dataset.sipRecent)];if(entry){this.#rootId=entry.rootId;this.#scope=entry.path;this.#pathDraft=entry.path;this.#page=0;void this.render({force:true});void this.#load();}return;}
    const card=e.target.closest('[data-sip-image-key]');if(card){e.preventDefault();this.#choose(card.dataset.sipImageKey);return;}
    const page=e.target.closest('[data-sip-page]');if(page){e.preventDefault();this.#page=Number(page.dataset.sipPage)||0;this.#filterCache=null;void this.render({parts:['gallery','footer']});return;}
    const view=e.target.closest('[data-sip-view]');if(view){e.preventDefault();this.#view=view.dataset.sipView;void game.settings.set(ID,'imageViewMode',this.#view).catch(()=>{});void this.render({parts:['header','gallery']});return;}
    const button=e.target.closest('[data-sip-action]');if(!button)return;e.preventDefault();
    switch(button.dataset.sipAction){
      case 'manage':if(game.user.isGM)void new ImageLibraryManager().render({force:true});break;
      case 'refresh':void this.#load(true);break;
      case 'reconcile':void this.#reconcile();break;
      case 'prev':if(this.#page>0){this.#page--;this.#filterCache=null;void this.render({parts:['gallery','footer']});}break;
      case 'next':this.#page++;this.#filterCache=null;void this.render({parts:['gallery','footer']});break;
      case 'cancel':void this.close();break;
      case 'confirm':void this.#confirm();break;
      case 'preview':this.#preview();break;
      case 'pick-upload':this.element.querySelector('[data-sip-files]')?.click();break;
      case 'pin':void this.#pin();break;
      case 'create-directory':if(this.#commitScope(this.#pathDraft))void this.#createDirectory();break;
    }
  }
  async #pin(){
    if(this.#rootId==='all'||!game.user.isGM)return;
    if(!this.#snapshots.get(this.#rootId)?.folders.includes(this.#scope.slice(1))){
      this.#uploadMessage='Prima crea o seleziona una directory esistente.';
      if(this.rendered)void this.render({parts:['footer']});return;
    }
    const entry={rootId:this.#rootId,path:this.#scope},pinned=[...(this.#recent.pinned??[])];
    const pos=pinned.findIndex(x=>x.rootId===entry.rootId&&x.path===entry.path);
    if(pos>=0)pinned.splice(pos,1);else pinned.unshift(entry);
    this.#recent={...this.#recent,pinned:pinned.slice(0,30)};await saveImageRecent(this.#recent);
    void this.render({parts:['header']});
  }
  #preview(){const src=this.#selectedPath;if(!src)return;
    void this.#previewApp?.close();
    this.#previewApp=new foundry.applications.apps.ImagePopout({src,window:{title:src.split('/').at(-1)}});
    this.#previewApp.addEventListener('close',()=>this.element?.querySelector('[data-sip-action="preview"]')?.focus(),{once:true});
    void this.#previewApp.render({force:true});
  }
  #dragOver(e){if(!e.composedPath().includes(this.element)||!Array.from(e.dataTransfer?.types??[]).includes('Files'))return;
    const gallery=this.element.querySelector('.sip-image-gallery-container'),inside=e.composedPath().includes(gallery);
    e.preventDefault();e.stopImmediatePropagation();e.dataTransfer.dropEffect=inside?'copy':'none';gallery?.classList.toggle('is-file-drop',inside);
  }
  #drop(e){if(!e.composedPath().includes(this.element)||!Array.from(e.dataTransfer?.types??[]).includes('Files'))return;
    const gallery=this.element.querySelector('.sip-image-gallery-container'),inside=e.composedPath().includes(gallery);
    const files=[...(e.dataTransfer?.files??[])];e.preventDefault();e.stopImmediatePropagation();gallery?.classList.remove('is-file-drop');
    if(inside)void this.#upload(files);else{this.#uploadMessage='Trascina le immagini nella galleria.';void this.render({parts:['footer']});}
  }
  async #upload(files){
    if(this.#uploadBusy)return;
    if(this.#pathDraft!==this.#scope){
      this.#uploadMessage='Premi Invio per confermare il percorso prima dell’upload.';
      if(this.rendered)void this.render({parts:['footer']});return;
    }
    const registry=this.#registry,roleUser=game.user,roleId=roleUser.id;
    const rootId=this.#rootId,scope=this.#scope;
    const dest=uploadDestination({registry,user:roleUser,rootId,scope,allowUpload:this.#allowUpload});
    if(!dest){this.#uploadMessage='Destinazione non autorizzata o non configurata';void this.render({parts:['footer']});return;}
    this.#uploadBusy=true;
    this.#uploadMessage=`Caricamento in ${dest.dir}...`;
    if(this.rendered)void this.render({parts:['footer']});
    try {
      const result=await uploadImages({registry,user:roleUser,rootId,scope,files,allowUpload:this.#allowUpload});
      if(this.#settled||game.user.id!==roleId||getImageRegistry().revision!==registry.revision)return;
      const first=result.find(x=>x.status==='uploaded');
      this.#uploadMessage=result.some(x=>x.status==='uncertain')?'Upload non confermato: riconciliare prima di riprovare.':`${result.length} file caricati e verificati.`;
      if(first && findAllowedRoot(getImageRegistry(),game.user,dest.root.id)){
        const snapshot=await ensureImageRoot(dest.root,registry,roleUser);
        if(this.#settled||game.user.id!==roleId||getImageRegistry().revision!==registry.revision)return;
        if(snapshot)this.#snapshots.set(dest.root.id,snapshot);
        this.#revision++;this.#allCache=null;this.#filterCache=null;
        const file=this.#visibleImages().find(x=>x.url===first.url);
        if(file){this.#selectedKey=file.key;this.#selectedPath=file.url;}
        await this.#saveRecent(dest.root.id,rootId==='all'?'/':scope);
      }
    }catch(error){if(!this.#settled)this.#uploadMessage=error.message??'Upload fallito';}
    finally{this.#uploadBusy=false;if(this.rendered&&!this.#settled)void this.render({parts:['gallery','footer']});}
  }
  async #reconcile(){
    if(this.#uploadBusy)return;
    this.#uploadBusy=true;
    this.#uploadMessage='Verifica upload incerti sul server...';
    if(this.rendered)void this.render({parts:['footer']});
    try {
      const results=await reconcileUploadIntents();
      if(this.#settled)return;
      const recovered=results.filter(item=>item.status==='found');
      for(const item of recovered){
        const root=findAllowedRoot(getImageRegistry(),game.user,item.rootId);
        if(root){
          patchImageRoot(root,this.#registry,game.user,item.url);
          const snapshot=await ensureImageRoot(root,this.#registry,game.user);
          if(!this.#settled&&snapshot)this.#snapshots.set(root.id,snapshot);
        }
      }
      this.#uploadMessage=`Riconciliati ${recovered.length} file · ${results.length-recovered.length} operazioni ancora da verificare.`;
      if(recovered.length){
        // A single explicit refresh reconciles externally completed, stale scans.
        this.#allCache=null;this.#filterCache=null;this.#revision++;
      }
    }catch(error){if(!this.#settled)this.#uploadMessage=error.message??'Errore di verifica';}
    finally{this.#uploadBusy=false;if(this.rendered&&!this.#settled)void this.render({parts:['gallery','footer']});}
  }
  async #createDirectory(){
    if(!game.user.isGM||this.#rootId==='all'||!this.#allowUpload)return;
    try {
      const directory=await createImageDirectory({registry:this.#registry,user:game.user,rootId:this.#rootId,scope:this.#scope});
      const root=findAllowedRoot(this.#registry,game.user,this.#rootId);
      if(root){const snapshot=await ensureImageRoot(root,this.#registry,game.user);if(snapshot)this.#snapshots.set(root.id,snapshot);}
      this.#uploadMessage=`Directory verificata: ${directory}`;
      await this.#saveRecent(this.#rootId,this.#scope);
      this.#revision++;this.#filterCache=null;this.#allCache=null;
    }catch(error){this.#uploadMessage=error.message??'Impossibile creare directory';}
    if(this.rendered)void this.render({parts:['header','gallery','footer']});
  }
  #attachThumbnails(){
    this.#observer?.disconnect();
    if(typeof IntersectionObserver==='undefined')return;
    // A single per-page lookup: no O(totalAssets) Array.find for each thumbnail.
    const visible=new Map(this.#results().items.map(asset=>[asset.key,asset]));
    this.#observer=new IntersectionObserver(entries=>{
      for(const entry of entries){
        if(!entry.isIntersecting)continue;
        const img=entry.target;this.#observer?.unobserve(img);
        const key=img.dataset.sipThumb,asset=visible.get(key);
        if(!asset)continue;
        if(asset.url.toLowerCase().endsWith('.svg')){
          img.src=asset.url;img.closest('.sip-image-card-preview')?.classList.add('ready');
          continue; // Trusted existing vector: <img>, never inline SVG execution.
        }
        void this.#thumbs.urlFor(asset).then(url=>{
          if(url&&img.isConnected&&img.dataset.sipThumb===key){
            img.src=url;img.closest('.sip-image-card-preview')?.classList.add('ready');
          }
        });
      }
    },{rootMargin:'160px'});
    for(const img of this.element.querySelectorAll('[data-sip-thumb]'))this.#observer.observe(img);
  }
  async #confirm(){if(this.#settled||this.#confirming)return;
    const item=this.#visibleImages().find(x=>x.key===this.#selectedKey);
    if(!item || !game.user.can('FILES_BROWSE') || !findAllowedRoot(getImageRegistry(),game.user,item.rootId))return;
    this.#confirming=true;
    const revision=this.#registry.revision;
    try{
      const response=await fetch(item.url,{method:'HEAD',cache:'no-store',signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw Error('Immagine non disponibile sul server. Aggiorna la libreria.');
      if(this.#settled||getImageRegistry().revision!==revision||!game.user.can('FILES_BROWSE')||!findAllowedRoot(getImageRegistry(),game.user,item.rootId))return;
      this.#settled=true;this.#resolve({status:'selected',path:item.url,source:item.source??'data',key:item.key});await this.close();
    }catch(error){this.#uploadMessage=error.message;if(this.rendered&&!this.#settled)void this.render({parts:['footer']});}
    finally{this.#confirming=false;}
  }
  async close(options={}){
    await this.#previewApp?.close();this.#previewApp=null;
    if(this.#resultFrame!==null)cancelAnimationFrame(this.#resultFrame);this.#resultFrame=null;
    clearTimeout(this.#sizeTimer);if(this.rendered)this.#saveSize();
    if(!this.#settled){this.#settled=true;this.#resolve({status:'cancelled'});}
    clearTimeout(this.#searchTimer);this.#listener?.abort();this.#observer?.disconnect();
    if(this.#hooksId!==null){Hooks.off('simoneImageLibrariesChanged',this.#hooksId);this.#hooksId=null;}
    this.#thumbs.dispose();this.#loadGeneration++;
    return super.close(options);
  }
}

export function hasVisibleImageLibrary(){
  return allowedRoots(getImageRegistry(),game.user).length>0;
}

export function openImagePicker(options={}){
  if(!game.user?.can?.('FILES_BROWSE'))return Promise.resolve({status:'denied',code:'IMAGE_BROWSE_DENIED'});
  if(options.mediaType && options.mediaType!=='image')
    return Promise.resolve({status:'unavailable',code:'IMAGE_UNSUPPORTED_MEDIA_TYPE'});
  const {signal,ownerApplication,...pickerOptions}=options;
  if(signal?.aborted)return Promise.resolve({status:'cancelled'});
  return new Promise(resolve=>{
    const origin=document.activeElement;
    const ownerHooks=[];
    let ownerFrame=null;
    let settled=false;
    const finish=result=>{
      if(settled)return;settled=true;
      signal?.removeEventListener('abort',abort);
      for(const [event,id] of ownerHooks)Hooks.off(event,id);
      if(ownerFrame!==null)cancelAnimationFrame(ownerFrame);
      resolve(result);
      requestAnimationFrame(()=>{if(origin?.isConnected)origin.focus({preventScroll:true});});
    };
    const app=new SimoneImagePicker({...pickerOptions,onResult:finish});
    const abort=()=>{void app.close().catch(error=>console.warn('[Simone Image Picker] Abort cleanup',error));};
    if(ownerApplication){
      ownerHooks.push(['renderApplicationV2',Hooks.on('renderApplicationV2',owner=>{if(owner!==ownerApplication)return;if(ownerFrame!==null)cancelAnimationFrame(ownerFrame);ownerFrame=requestAnimationFrame(()=>{ownerFrame=null;if(!settled&&app.rendered)app.bringToFront();});})]);
      ownerHooks.push(['closeApplicationV2',Hooks.on('closeApplicationV2',owner=>{if(owner===ownerApplication)abort();})]);
    }
    signal?.addEventListener('abort',abort,{once:true});
    if(signal?.aborted){abort();return;}
    Promise.resolve(app.render({force:true})).catch(error=>{
      console.error('[Simone Image Picker] Open failed',error);
      finish({status:'error',code:'IMAGE_PICKER_RENDER_FAILED'});
      void app.close().catch(()=>{});
    });
  });
}
