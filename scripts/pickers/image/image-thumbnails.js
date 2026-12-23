import {getThumbnailCache,putThumbnailCache} from './image-cache.js';

let busy=0;
const waiting=[];
async function slot(signal) {
  signal?.throwIfAborted();
  if(busy<2){busy++;return;}
  await new Promise((resolve,reject)=>{
    const ready=()=>{signal?.removeEventListener('abort',abort);resolve();};
    const abort=()=>{const index=waiting.indexOf(ready);if(index>=0)waiting.splice(index,1);reject(signal.reason);};
    waiting.push(ready);signal?.addEventListener('abort',abort,{once:true});
  });
}
function free() {const next=waiting.shift();if(next)next();else busy--;}

async function makePreviewBlob(url,signal) {
  const response=await fetch(url,{credentials:'same-origin',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
  if(!response.ok)throw Error('IMAGE_PREVIEW_NOT_READABLE');
  const length=Number(response.headers.get('content-length')||0);
  if(length>18*1024*1024)throw Error('IMAGE_PREVIEW_TOO_LARGE');
  const blob=await response.blob();
  if(blob.size>18*1024*1024)throw Error('IMAGE_PREVIEW_TOO_LARGE');
  let bitmap;
  try {
    // Preserve the source aspect ratio; specifying both resize axes stretches portraits.
    bitmap=await createImageBitmap(blob,{resizeWidth:220,resizeQuality:'high'});
    if(bitmap.width>5000 || bitmap.height>5000)throw Error('IMAGE_PREVIEW_UNBOUNDED');
    const canvas=document.createElement('canvas');
    const size=220;
    canvas.width=size;canvas.height=size;
    const context=canvas.getContext('2d',{alpha:true});
    if(!context)throw Error('IMAGE_PREVIEW_CANVAS_UNAVAILABLE');
    const scale=Math.min(size/bitmap.width,size/bitmap.height);
    const w=Math.max(1,Math.round(bitmap.width*scale)), h=Math.max(1,Math.round(bitmap.height*scale));
    context.drawImage(bitmap,Math.floor((size-w)/2),Math.floor((size-h)/2),w,h);
    return await new Promise((resolve,reject)=>canvas.toBlob(out=>out?resolve(out):reject(Error('IMAGE_PREVIEW_ENCODE_FAILED')),'image/webp',0.78));
  } finally {bitmap?.close?.();}
}

/** Thumb URLs are owned by this picker instance, and revoked on close/refresh. */
export class ImageThumbnailSession {
  #urls=new Map();
  #inFlight=new Map();
  static MAX_URLS=72;
  #releaseOldUrls(){
    while(this.#urls.size>ImageThumbnailSession.MAX_URLS){
      const [key,url]=this.#urls.entries().next().value;
      this.#urls.delete(key);URL.revokeObjectURL(url);
    }
  }
  #closed=false;
  #namespace;
  #abort=new AbortController();
  constructor(namespace){this.#namespace=namespace;}
  async urlFor(asset) {
    if(this.#closed)return null;
    if(this.#urls.has(asset.key)){
      const url=this.#urls.get(asset.key);
      this.#urls.delete(asset.key);this.#urls.set(asset.key,url);
      return url;
    }
    if(this.#inFlight.has(asset.key))return this.#inFlight.get(asset.key);
    const key=JSON.stringify([this.#namespace,asset.key]);
    const promise=(async()=>{
      let blob=await getThumbnailCache(key);
      if(!blob) {
        await slot(this.#abort.signal);
        try {if(this.#closed)return null;blob=await makePreviewBlob(asset.url,this.#abort.signal);void putThumbnailCache(key,blob).catch(()=>{});}
        finally {free();}
      }
      if(this.#closed || !blob)return null;
      const url=URL.createObjectURL(blob);
      this.#urls.set(asset.key,url);
      this.#releaseOldUrls();
      return url;
    })().catch(()=>null).finally(()=>this.#inFlight.delete(asset.key));
    this.#inFlight.set(asset.key,promise);
    return promise;
  }
  dispose(){
    this.#closed=true;this.#abort.abort();
    for(const url of this.#urls.values())URL.revokeObjectURL(url);
    this.#urls.clear();this.#inFlight.clear();
  }
}
