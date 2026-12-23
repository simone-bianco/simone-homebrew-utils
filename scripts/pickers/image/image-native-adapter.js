/* Simone's optional V14 FilePicker subclass gateway.
 * Image-only (not imagevideo, texture, graphics, tile placement or generic files).
 * Unconfigured libraries, external storage and conflicting overrides retain native behavior.
 */
const MODULE='simone-homebrew';
let previous=null;
let installed=null;
let conflict=false;
let sheetHooksInstalled=false;
const sheetBindings=new WeakMap();

function installStaticPortraitGateway(){
  if(sheetHooksInstalled)return;
  sheetHooksInstalled=true;
  const bind=app=>{
    const root=app.element;
    if(app.document?.documentName!=='Actor'||!root?.addEventListener||typeof app.options?.actions?.editImage!=='function')return;
    sheetBindings.get(root)?.abort();
    const controller=new AbortController();sheetBindings.set(root,controller);
    root.addEventListener('click',event=>{
      const target=event.target.closest?.('[data-action="editImage"][data-edit="img"]');
      if(!target||event.shiftKey||target.dataset.type!=='image'||!app.isEditable||!takeoverAllowed()||CONFIG.ux.FilePicker!==installed)return;
      // Root capture precedes Tokenizer's target capture. Preserve the sheet's own
      // image handler and submit lifecycle; Shift retains deliberate token authoring.
      event.preventDefault();event.stopImmediatePropagation();
      Promise.resolve(app.options.actions.editImage.call(app,event,target)).catch(error=>console.error('[Simone Image Library] Portrait selection failed',error));
    },{capture:true,signal:controller.signal});
  };
  Hooks.on('renderApplicationV2',bind);
  Hooks.on('closeApplicationV2',app=>{if(app.element){sheetBindings.get(app.element)?.abort();sheetBindings.delete(app.element);}});
  for(const app of foundry.applications.instances?.values?.()??[])if(app.rendered)bind(app);
}

function takeoverAllowed() {
  if(game.settings.get(MODULE,'imagePickerNativeOverride')!==true)return false;
  // Do not replace a usable native browse with an empty/unconfigured custom gallery.
  return game.modules.get(MODULE)?.api?.helpers?.pickers?.image?.available?.()===true;
}
export function nativeImageOverrideState(){
  return {installed:Boolean(installed&&CONFIG.ux.FilePicker===installed),
    conflict:conflict||Boolean(installed&&CONFIG.ux.FilePicker!==installed&&CONFIG.ux.FilePicker!==previous)};
}

export function installNativeImagePickerOverride(){
  if(!game.settings.get(MODULE,'imagePickerNativeOverride'))return {installed:false,reason:'disabled'};
  const Base=foundry.applications.apps.FilePicker;
  const Current=Base.implementation;
  if(installed && Current===installed)return {installed:true};
  // Coexist by refusing a third-party override whose lifecycle isn't known.
  if(Current!==Base){
    conflict=true;
    console.warn('[Simone Image Library] Non sostituisco FilePicker di un altro modulo.');
    return {installed:false,reason:'another-picker-override'};
  }
  if(!game.modules.get(MODULE)?.api?.helpers?.pickers?.image?.readiness?.().ready)
    return {installed:false,reason:'core-image-unavailable'};
  previous=Current;
  conflict=false;
  class SimoneImageFilePickerV14 extends Current {
    #opening=null;
    #delivered=false;
    #controller=null;
    #closed=false;
    #ownerHooks=[];
    #canHandle(){
      // Default Actor/Item art normally points to core `public:icons/...`.
      // We still open the unified Data image library for these fields;
      // the old external path is preserved until the user chooses a new image.
      return this.type==='image' && !this.options.tileSize &&
        ['data','public'].includes(this.activeSource) &&
        game.user?.can?.('FILES_BROWSE')===true && takeoverAllowed();
    }
    async browse(target=this.target,options={}){
      if(!this.#canHandle())return super.browse(target,options);
      // Native HTMLFilePickerElement calls browse({render:false}), then render().
      if(options.render===false)return this;
      return this.#openOnce();
    }
    async render(...args){
      // Legacy FilePicker callers render directly, DocumentSheetV2 calls browse().
      if(!this.#canHandle())return super.render(...args);
      return this.#openOnce(typeof args[0]==='object'?args[0]:{});
    }
    async #openOnce(renderOptions={}){
      if(this.#opening || this.#delivered||this.#closed)return this;
      const selected=game.modules.get(MODULE)?.api?.helpers?.pickers?.image;
      if(!selected?.readiness?.().ready)return super.browse();
      const requested=this.request;
      this.#controller=new AbortController();
      if(this.options.document){
        for(const event of ['closeApplicationV2','closeApplication','renderApplicationV2']){
          const id=Hooks.on(event,app=>{if(app.document===this.options.document)void this.close();});
          this.#ownerHooks.push([event,id]);
        }
      }
      this.#opening=selected.open({
        current:requested,mediaType:'image',allowUpload:this.options.allowUpload!==false,
        callerModuleId:MODULE,document:this.options.document,signal:this.#controller.signal,
        window:{...(renderOptions.window??{}),resizable:true}
      }).then(result=>{
        if(result?.status!=='selected' || this.#delivered||this.#closed||this.#controller.signal.aborted)return;
        if(this.field&&!this.field.isConnected)return;
        if(this.options.document?.testUserPermission && !this.options.document.testUserPermission(game.user,'OWNER'))return;
        this.#delivered=true;
        const path=result.path;
        if(this.field){
          this.field.value=path;
          this.field.dispatchEvent(new Event('change',{bubbles:true,cancelable:true}));
        }
        // DocumentSheetV2 and dnd5e own their submit-on-change behavior.
        this.callback?.(path,this);
      }).catch(error=>console.error('[Simone Image Library] Native image callback error',error))
        .finally(()=>{this.#opening=null;void this.close();});
      return this;
    }
    async close(options={}){
      this.#closed=true;this.#controller?.abort();
      for(const [event,id] of this.#ownerHooks)Hooks.off(event,id);
      this.#ownerHooks=[];
      return super.close(options);
    }
  }
  CONFIG.ux.FilePicker=SimoneImageFilePickerV14;
  installed=SimoneImageFilePickerV14;
  installStaticPortraitGateway();
  return {installed:true};
}

export function restoreNativeImagePickerOverride(){
  if(!installed)return false;
  if(CONFIG.ux.FilePicker===installed)CONFIG.ux.FilePicker=previous;
  installed=null;previous=null;conflict=false;
  return true;
}

/** Called by the world setting when the GM changes the gateway toggle. */
export function updateNativeImagePickerOverride(value){
  if(value)return installNativeImagePickerOverride();
  restoreNativeImagePickerOverride();
  return {installed:false,reason:'disabled'};
}
