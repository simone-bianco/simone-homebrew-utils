import {catalogCacheKey,readCatalogCache,writeCatalogCache,imageCacheStatus} from './image-cache.js';
import {decodedProviderSegments,directoryCommand,isWithin,isViewableImage,validatedProviderFile} from './image-paths.js';
import {createIndexedImage} from './image-query.js';

const MAX_IMAGES=50000,MAX_FOLDERS=50000,MAX_DEPTH=32,MAX_BROWSE=4, TIMEOUT_MS=18000;
let activeBrowse=0;
const pendingBrowse=[];
const rootStates=new Map();

function reserveBrowse(timeoutMs) {
  if(activeBrowse<MAX_BROWSE){activeBrowse++;return Promise.resolve();}
  return new Promise((resolve,reject)=>{
    const ticket=()=>{clearTimeout(timer);resolve();};
    const timer=setTimeout(()=>{const i=pendingBrowse.indexOf(ticket);if(i>=0)pendingBrowse.splice(i,1);reject(Error('IMAGE_BROWSE_QUEUE_TIMEOUT'));},timeoutMs);
    pendingBrowse.push(ticket);
  });
}
function releaseBrowse() {
  const next=pendingBrowse.shift();
  if(next)next(); else activeBrowse--;
}

/** Timeout aborts consumer progress, not underlying native request or its semaphore permit. */
export async function boundedNativeBrowse(source,path,{timeoutMs=TIMEOUT_MS,api=null}={}) {
  await reserveBrowse(timeoutMs);
  const browse=api?.browse ?? foundry.applications.apps.FilePicker.browse;
  let request;
  try {request=Promise.resolve().then(()=>browse.call(api??foundry.applications.apps.FilePicker,source,path));}
  catch(e){releaseBrowse();throw e;}
  request.then(releaseBrowse,releaseBrowse); // Important: never free a timed-out *underlying* browse slot.
  let timer;
  try {
    return await Promise.race([request,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('IMAGE_BROWSE_TIMEOUT')),timeoutMs);})]);
  } finally {clearTimeout(timer);}
}

const goodDir=(raw,root)=>{
  const segments=decodedProviderSegments(raw);
  if(!segments)return null;
  const path=segments.join('/');
  return isWithin(root.path,path)?path:null;
};

export async function scanImageRoot(root,{browse=boundedNativeBrowse,onProgress=()=>{},signal,maxFiles=MAX_IMAGES,maxFolders=MAX_FOLDERS}={}) {
  const nodes=[{path:root.path,depth:0}];
  const queued=new Set([root.path]);
  const files=new Set(),folders=new Set(['']);
  const stats={visited:0,errors:[],truncated:false};
  let cursor=0,halt=false;
  while(!halt && cursor<nodes.length) {
    if(signal?.aborted){halt=true;break;}
    // Batched breadth-first traversal: after root completes, up to four
    // sibling directories may browse concurrently. Global pool still limits 4.
    const batch=nodes.slice(cursor,cursor+4);
    cursor+=batch.length;
    const responses=await Promise.all(batch.map(async node=>{
      try{return {node,result:await browse(root.source??'data',directoryCommand(node.path))};}
      catch(error){return {node,error};}
    }));
    if(signal?.aborted){halt=true;break;}
    for(const {node,result,error} of responses) {
      if(error){stats.errors.push(`${node.path}: ${error.message??error}`);halt=true;break;}
      const target=decodedProviderSegments(result?.target)?.join('/');
      if(target!==node.path || !Array.isArray(result?.files) || !Array.isArray(result?.dirs)) {
        stats.errors.push(`IMAGE_BROWSE_ENVELOPE_INVALID: ${node.path}`);halt=true;break;
      }
      stats.visited++;
      for(const url of result.files) {
        if(!isViewableImage(url))continue;
        const file=validatedProviderFile(url,root.path);
        if(!file || file.folder!==target){stats.errors.push('IMAGE_INVALID_FILE_CHILD');halt=true;break;}
        if(!files.has(file.url)&&files.size>=maxFiles){stats.truncated=true;halt=true;break;}
        files.add(file.url);
      }
      if(halt)break;
      for(const dir of result.dirs) {
        const child=goodDir(dir,root);
        if(!child || child.split('/').length!==node.path.split('/').length+1 || !isWithin(node.path,child)){stats.errors.push('IMAGE_INVALID_DIRECTORY_CHILD');halt=true;break;}
        if(['modules','systems'].includes(root.path.split('/')[0])&&child.split('/').at(-1)==='node_modules')continue;
        const relative=child.slice(root.path.length+1);
        folders.add(relative);
        if(queued.has(child))continue;
        if(queued.size>=maxFolders || node.depth>=MAX_DEPTH){stats.truncated=true;halt=true;break;}
        queued.add(child);nodes.push({path:child,depth:node.depth+1});
      }
      if(halt)break;
      onProgress({visited:stats.visited,queued:queued.size,files:files.size});
    }
  };
  const complete=!stats.truncated&&!stats.errors.length&&!signal?.aborted;
  return {files:[...files],folders:[...folders],complete,stats};
}

function hydrate(root,raw,{cached=false,age=0}={}) {
  const images=[];
  if(!Array.isArray(raw.dates??[])||(raw.dates?.length??0)>50000)throw Error('IMAGE_CACHE_DATES_INVALID');
  const dates=new Map();
  for(const entry of raw.dates??[]){if(!Array.isArray(entry)||!validatedProviderFile(entry[0],root.path)||!Number.isFinite(entry[1])||entry[1]<0)throw Error('IMAGE_CACHE_DATES_INVALID');dates.set(entry[0],entry[1]);}
  for(const url of raw.files??[]) {
    if(!isViewableImage(url)||!validatedProviderFile(url,root.path))throw Error('IMAGE_CACHE_FILE_INVALID');
    const item=createIndexedImage(url,root,dates.get(url)??0);
    if(item)images.push(item);
  }
  const folders=raw.folders??[];
  if(folders.some(s=>typeof s!=='string'||(s!==''&&s.split('/').some(x=>!x||x==='.'||x==='..'||/[\\\x00-\x1f]/.test(x)))))throw Error('IMAGE_CACHE_DIRECTORY_INVALID');
  return Object.freeze({rootId:root.id,path:root.path,images:Object.freeze(images),folders:Object.freeze(folders),complete:raw.complete===true,cached,age,savedAt:raw.savedAt??Date.now(),status:raw.complete?'ready':'partial',stats:raw.stats??null});
}

function keyOf({root,registry,user,worldId}) {return catalogCacheKey({root,registry,user,worldId});}
export function invalidateImageCatalog() {
  for(const state of rootStates.values())state.abort?.abort();
  rootStates.clear();
}
export function imageCatalogStats() {return {roots:rootStates.size,activeBrowse,pendingBrowse:pendingBrowse.length,diskCache:imageCacheStatus()};}

export function ensureImageRoot(root,registry,user,{onProgress=()=>{},refresh=false,worldId=game.world?.id}={}) {
  const key=keyOf({root,registry,user,worldId});
  const previous=rootStates.get(key);
  if(!refresh && previous?.promise)return previous.promise;
  if(!refresh && previous?.value?.complete && Date.now()-previous.value.savedAt<3600000)return Promise.resolve(previous.value);
  if(refresh)previous?.abort?.abort();
  const state={abort:new AbortController(),value:previous?.value??null,promise:null,error:null};
  // Publish this single-flight placeholder BEFORE the first async cache read.
  rootStates.set(key,state);
  state.promise=(async()=>{
    if(!refresh){
      const cached=await readCatalogCache(key);
      if(rootStates.get(key)!==state)return null;
      if(cached?.fresh && cached.complete){
        try{const value=hydrate(root,cached,{cached:true,age:cached.age});state.value=value;return value;}
        catch{onProgress({status:'invalid-cache'});}
      }
      if(cached)onProgress({status:'stale',age:cached.age});
    }
    const raw=await scanImageRoot(root,{onProgress,signal:state.abort.signal});
    if(root.dateIndex&&!state.abort.signal.aborted){
      try{
        const response=await fetch(directoryCommand(root.dateIndex),{signal:AbortSignal.any([state.abort.signal,AbortSignal.timeout(8000)]),cache:'no-cache'});
        if(!response.ok)throw Error('IMAGE_DATES_UNAVAILABLE');
        const dates=await response.json();
        if(dates.version!==1||dates.source!==(root.source??'data')||dates.root!==root.path||!Array.isArray(dates.entries)||dates.entries.length>50000)throw Error('IMAGE_DATES_INVALID');
        if(dates.entries.some(entry=>!Array.isArray(entry)||!validatedProviderFile(entry[0],root.path)||!Number.isFinite(entry[1])||entry[1]<0))throw Error('IMAGE_DATES_INVALID');
        raw.dates=dates.entries;
      }catch{raw.dates=[];onProgress({status:'dates-unavailable'});}
    }
    if(rootStates.get(key)!==state)return null;
    const value=hydrate(root,raw);
    state.value=value;
    if(raw.complete)void writeCatalogCache(key,raw).catch(()=>{});
    return value;
  })().catch(error=>{
    if(rootStates.get(key)!==state)return null;
    state.error=error;
    return state.value??hydrate(root,{files:[],folders:[''],complete:false,stats:{errors:[String(error)]}});
  }).finally(()=>{if(rootStates.get(key)===state)state.promise=null;});
  return state.promise;
}

export function patchImageDirectory(root,registry,user,relativeDir,{worldId=game.world?.id}={}) {
  const key=keyOf({root,registry,user,worldId}),state=rootStates.get(key);
  if(!state?.value||typeof relativeDir!=='string')return false;
  const folders=new Set(state.value.folders);
  const parts=relativeDir.split('/').filter(Boolean);
  for(let i=1;i<=parts.length;i++)folders.add(parts.slice(0,i).join('/'));
  state.value=Object.freeze({...state.value,folders:Object.freeze([...folders]),cached:false});
  void writeCatalogCache(key,{files:state.value.images.map(x=>x.url),dates:state.value.images.filter(x=>x.createdAt).map(x=>[x.url,x.createdAt]),folders:state.value.folders,complete:state.value.complete}).catch(()=>{});
  return true;
}

export function patchImageRoot(root,registry,user,url,{worldId=game.world?.id}={}) {
  const key=keyOf({root,registry,user,worldId}),state=rootStates.get(key);
  if(!state?.value || !validatedProviderFile(url,root.path))return false;
  const item=createIndexedImage(url,root,Date.now());if(!item)return false;
  const map=new Map(state.value.images.map(x=>[x.key,x]));map.set(item.key,item);
  const dirs=new Set(state.value.folders),parts=item.relativeDir.split('/');
  if(item.relativeDir)for(let i=1;i<=parts.length;i++)dirs.add(parts.slice(0,i).join('/'));
  state.value=Object.freeze({...state.value,images:Object.freeze([...map.values()]),folders:Object.freeze([...dirs]),cached:false});
  void writeCatalogCache(key,{files:state.value.images.map(x=>x.url),dates:state.value.images.filter(x=>x.createdAt).map(x=>[x.url,x.createdAt]),folders:state.value.folders,complete:state.value.complete}).catch(()=>{});
  return true;
}
