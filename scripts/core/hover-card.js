/** One ephemeral card per surface; cancellable hover delay, no document writes. */
export class HoverCard {
  #abort=new AbortController(); #card; #anchor; #epoch=0; #resolve; #timer;
  constructor(root,resolve,{selector='[data-slot-id],[data-hand],[data-common-action],[data-schud-entry]'}={}){
    this.#resolve=resolve;const signal=this.#abort.signal;
    const enter=e=>{
      const anchor=e.target.closest(selector);
      if(!anchor||!root.contains(anchor)||anchor===this.#anchor)return;
      this.hide();this.#anchor=anchor;
      if(anchor.title){anchor.dataset.schudOldTitle=anchor.title;anchor.removeAttribute('title')}
      this.#timer=setTimeout(()=>{this.#timer=undefined;if(anchor.isConnected)void this.show(anchor);else this.hide();},500);
    };
    root.addEventListener('pointerover',enter,{signal});root.addEventListener('focusin',enter,{signal});
    root.addEventListener('pointerout',e=>{if(this.#anchor?.contains(e.target)&&!this.#anchor.contains(e.relatedTarget)&&!this.#card?.contains(e.relatedTarget))this.hide()},{signal});
    root.addEventListener('focusout',e=>{if(!this.#anchor?.contains(e.relatedTarget)&&!this.#card?.contains(e.relatedTarget))this.hide()},{signal});
    root.addEventListener('pointerdown',()=>this.hide(),{signal});
    root.addEventListener('contextmenu',()=>this.hide(),{signal,capture:true});
    root.addEventListener('click',()=>this.hide(),{signal});
    root.addEventListener('scroll',()=>this.hide(),{signal,capture:true});
    const view=root.ownerDocument?.defaultView??window;
    view.addEventListener('resize',()=>this.hide(),{signal});
    view.addEventListener('keydown',e=>{if(e.key==='Escape')this.hide()},{signal});
    view.addEventListener('pointerdown',e=>{if(!this.#anchor?.contains(e.target)&&!this.#card?.contains(e.target))this.hide()},{signal});
  }
  async show(anchor){
    this.hide();this.#anchor=anchor;const epoch=this.#epoch;
    const document=anchor.ownerDocument;
    if(anchor.title){anchor.dataset.schudOldTitle=anchor.title;anchor.removeAttribute('title')}
    const card=document.createElement('aside');this.#card=card;card.className='schud-hover-card';card.role='dialog';
    const header=document.createElement('header'),titleGroup=document.createElement('div'),title=document.createElement('strong');
    titleGroup.className='schud-hover-title-group';
    const italian=globalThis.game?.i18n?.lang==='it';
    const close=document.createElement('button');close.type='button';close.className='schud-hover-close';close.textContent='×';
    close.setAttribute('aria-label',italian?'Chiudi descrizione':'Close description');close.title=close.getAttribute('aria-label');
    close.onclick=()=>this.hide();
    title.textContent=anchor.dataset.label||anchor.getAttribute('aria-label')||'';
    card.setAttribute('aria-label',title.textContent);
    const img=anchor.querySelector('img');if(img){const icon=img.cloneNode();icon.removeAttribute('id');header.append(icon)}
    const symbol=anchor.querySelector('[data-hover-symbol]');
    if(!img&&symbol){const icon=symbol.cloneNode();icon.classList.add('schud-hover-symbol');header.append(icon)}
    titleGroup.append(title);
    header.append(titleGroup,close);card.append(header);document.body.append(card);this.#position();
    card.onpointerleave=e=>{if(!anchor.contains(e.relatedTarget))this.hide()};
    card.onfocusout=e=>{if(!card.contains(e.relatedTarget)&&!anchor.contains(e.relatedTarget))this.hide()};
    try{
      const data=await this.#resolve(anchor);
      if(epoch!==this.#epoch)return;
      if(!anchor.isConnected){this.hide();return;}
      if(!data){this.hide();return}
      title.textContent=data.title||title.textContent;
      card.setAttribute('aria-label',title.textContent);
      if(data.image){let icon=header.querySelector('img');if(!icon){icon=document.createElement('img');header.prepend(icon)}icon.removeAttribute('style');icon.src=data.image;icon.alt='';}
      if(typeof data.subtitle==='string'&&data.subtitle.trim()){
        const sub=document.createElement('p');sub.className='schud-hover-subtitle';sub.textContent=data.subtitle.trim();
        titleGroup.append(sub);
      }
      if(Array.isArray(data.traits)&&data.traits.length){
        const grid=document.createElement('div');grid.className='schud-hover-traits';
        for(const trait of data.traits){
          if(!trait?.label||!trait?.value)continue;
          const cell=document.createElement('div');cell.className='schud-hover-trait';
          const lbl=document.createElement('span');lbl.className='schud-hover-trait-label';lbl.textContent=`${trait.label}:`;
          const val=document.createElement('strong');val.className='schud-hover-trait-value';val.textContent=trait.value;
          cell.append(lbl,val);grid.append(cell);
        }
        if(grid.children.length)card.append(grid);
      }
      if(Array.isArray(data.subtitles)&&data.subtitles.length){
        const subtitles=document.createElement('div');subtitles.className='schud-hover-subtitles';
        for(const text of data.subtitles){if(typeof text!=='string')continue;const line=document.createElement('p');line.textContent=text;subtitles.append(line);}
        card.append(subtitles);
      }
      if(data.tags?.length){const tags=document.createElement('ul');tags.className='schud-hover-tags';
        for(const text of data.tags){const tag=document.createElement('li');tag.textContent=text;tags.append(tag)}
        if(data.subtitle)card.append(tags);else titleGroup.append(tags);}
      if(data.weightLabel){const weight=document.createElement('p');weight.className='schud-hover-weight';weight.textContent=data.weightLabel;card.append(weight);}
      if(Array.isArray(data.enchantments)&&data.enchantments.length){
        const hexColor=v=>typeof v==='string'&&/^#[0-9a-fA-F]{6}$/.test(v.trim())?v.trim().toUpperCase():null;
        const setCssVar=(el,name,value)=>{if(typeof el.style?.setProperty==='function')el.style.setProperty(name,value);else if(el.style)el.style[name]=value;};
        const encSection=document.createElement('section');
        encSection.className='schud-hover-enchantments';
        encSection.setAttribute('aria-label',italian?'Potenziamenti attivi':'Active enchantments');
        const sectionColor=data.enchantments.map(enc=>hexColor(enc?.color)).find(Boolean);
        if(sectionColor)setCssVar(encSection,'--schud-ench-color',sectionColor);
        for(const enc of data.enchantments){
          const row=document.createElement('div');row.className='schud-hover-enchantment';
          const encColor=hexColor(enc?.color);
          if(encColor)setCssVar(row,'--schud-ench-color',encColor);
          const head=document.createElement('div');head.className='schud-hover-enchantment-head';
          const icon=document.createElement('i');icon.className='fa-solid fa-wand-magic-sparkles';icon.setAttribute('aria-hidden','true');
          const name=document.createElement('strong');name.textContent=enc.name||(italian?'Potenziamento':'Enchantment');
          head.append(icon,name);
          if(enc.durationLabel){const dur=document.createElement('span');dur.className='schud-hover-enchantment-duration';dur.textContent=enc.durationLabel;head.append(dur);}
          row.append(head);
          if(enc.sourceLabel){
            const src=document.createElement('p');src.className='schud-hover-enchantment-source';
            src.textContent=italian?`Fonte: ${enc.sourceLabel}`:`Source: ${enc.sourceLabel}`;
            row.append(src);
          }
          if(enc.bonuses?.length){
            const ul=document.createElement('ul');ul.className='schud-hover-enchantment-bonuses';
            for(const b of enc.bonuses){const li=document.createElement('li');li.textContent=b;ul.append(li);}
            row.append(ul);
          }
          if(enc.canRemove&&typeof enc.remove==='function'){
            const removeBtn=document.createElement('button');
            removeBtn.type='button';removeBtn.className='schud-hover-enchantment-remove';
            const xIcon=document.createElement('i');xIcon.className='fa-solid fa-xmark';xIcon.setAttribute('aria-hidden','true');
            const xLabel=document.createElement('span');xLabel.textContent=italian?' Rimuovi potenziamento':' Remove enchantment';
            removeBtn.append(xIcon,xLabel);
            removeBtn.onclick=async e=>{
              e.preventDefault();e.stopPropagation();
              removeBtn.disabled=true;
              try{await enc.remove();}finally{this.hide();}
            };
            row.append(removeBtn);
          }
          encSection.append(row);
        }
        card.append(encSection);
      }
      const body=document.createElement('div');body.className='schud-hover-description';
      body.tabIndex=0;body.setAttribute('role','region');body.setAttribute('aria-label',italian?'Descrizione':'Description');
      // HTML is solely the adapter's native, permission-aware enriched output.
      if(data.content)body.append(data.content);
      else if(data.html)body.innerHTML=data.html;else body.textContent=data.description||'Nessuna descrizione disponibile.';
      card.append(body);this.#position();
    }catch(error){
      if(epoch!==this.#epoch)return;
      console.error('[simone-combat-hud] Hover description',error);
      const status=document.createElement('p');status.textContent='Descrizione non disponibile.';card.append(status);this.#position();
    }
  }
  #position(){
    if(!this.#card||!this.#anchor)return;
    const {innerWidth,innerHeight}=this.#anchor.ownerDocument.defaultView;
    const r=this.#anchor.getBoundingClientRect(),box=this.#card.getBoundingClientRect(),above=r.top-box.height;
    this.#card.style.left=`${Math.max(8,Math.min(r.left+r.width/2-box.width/2,innerWidth-box.width-8))}px`;
    this.#card.style.top=`${Math.max(8,above>=8?above:Math.min(r.bottom,innerHeight-box.height-8))}px`;
  }
  hide(){
    clearTimeout(this.#timer);this.#timer=undefined;
    ++this.#epoch;
    if(this.#anchor?.dataset.schudOldTitle){this.#anchor.title=this.#anchor.dataset.schudOldTitle;delete this.#anchor.dataset.schudOldTitle}
    this.#card?.remove();this.#card=null;this.#anchor=null;
  }
  destroy(){this.hide();this.#abort.abort()}
}
