/* Versioned local IndexedDB projections. No filesystem or permission authority. */
const DB_NAME='simone-image-library-v1';
const VERSION=1;
const SOFT_TTL=60*60*1000;
const MAX_CATALOG_BYTES=48*1024*1024;
const MAX_THUMB_BYTES=24*1024*1024;
const MAX_ROOTS=32; // Registry permits 32 roots; valid All reopen must not evict sibling metadata.
const MAX_THUMBS=1000;
let dbPromise;
let cacheStatus='uninitialized';
export function imageCacheStatus(){return cacheStatus;}

function open() {
  if (typeof indexedDB==='undefined') {cacheStatus='unavailable';return Promise.resolve(null);}
  if (!dbPromise) dbPromise=new Promise(resolve=>{
    let request;
    let abandoned=false;
    try {request=indexedDB.open(DB_NAME,VERSION);}catch {cacheStatus='unavailable';resolve(null);return;}
    request.onupgradeneeded=()=>{
      const db=request.result;
      if (!db.objectStoreNames.contains('catalogs')) db.createObjectStore('catalogs',{keyPath:'key'});
      if (!db.objectStoreNames.contains('thumbs')) db.createObjectStore('thumbs',{keyPath:'key'});
    };
    request.onsuccess=()=>{if(abandoned){request.result.close();return;}cacheStatus='available';request.result.onversionchange=()=>{request.result.close();dbPromise=null;cacheStatus='uninitialized';};resolve(request.result);};
    request.onerror=()=>{cacheStatus='unavailable';resolve(null);};
    request.onblocked=()=>{abandoned=true;cacheStatus='unavailable';resolve(null);};
  });
  return dbPromise;
}

async function transaction(store,mode,operation) {
  const db=await open();
  if (!db) return null;
  return new Promise(resolve=>{
    let done=false, result=null;
    const finish=value=>{if(!done){done=true;resolve(value);}};
    try {
      const tx=db.transaction(store,mode), entry=tx.objectStore(store);
      const request=operation(entry);
      if(request) {
        request.onsuccess=()=>{result=request.result??null;};
        request.onerror=()=>finish(null);
      } else result=true;
      // A put success event is not transaction durability: resolve only after commit.
      tx.oncomplete=()=>{cacheStatus='available';finish(result);};
      tx.onabort=()=>{cacheStatus='unavailable';finish(null);};
      tx.onerror=()=>{cacheStatus='unavailable';finish(null);};
    } catch {cacheStatus='unavailable';finish(null);}
  });
}

export function catalogCacheKey({root,registry,user,worldId}) {
  return JSON.stringify(['images-v1',worldId,user.id,user.isGM?'gm':'player',root.id,root.path,root.source??'data',null,registry.revision]);
}

export async function readCatalogCache(key) {
  const record=await transaction('catalogs','readonly',s=>s.get(key));
  if (!record || record.key!==key || record.schema!==1 || !Array.isArray(record.files) || !Array.isArray(record.folders) || record.files.length>50000 || record.folders.length>50000) return null;
  const age=Date.now()-(Number(record.savedAt)||0);
  if (age<0 || age>7*86400000) return null;
  return {files:record.files,folders:record.folders,dates:record.dates??[],complete:record.complete===true,age,fresh:age<SOFT_TTL,savedAt:record.savedAt};
}

export async function writeCatalogCache(key, snapshot) {
  const record={key,schema:1,savedAt:Date.now(),files:snapshot.files,folders:snapshot.folders,dates:snapshot.dates??[],complete:snapshot.complete===true};
  if (JSON.stringify(record).length*2 > MAX_CATALOG_BYTES) return false;
  if (!await transaction('catalogs','readwrite',s=>s.put(record))) return false;
  scheduleTrim('catalogs',MAX_ROOTS,MAX_CATALOG_BYTES);
  return true;
}

const lastTrim=new Map();
const trimPending=new Set();
function scheduleTrim(name,maxCount,maxBytes) {
  // Avoid O(N) IndexedDB getAll on every newly viewed thumbnail.
  if(trimPending.has(name))return;
  trimPending.add(name);
  const delay=Math.max(500,60000-(Date.now()-(lastTrim.get(name)??0)));
  new Promise(resolve=>setTimeout(resolve,delay)).then(()=>trimStore(name,maxCount,maxBytes)).catch(()=>{})
    .finally(()=>{lastTrim.set(name,Date.now());trimPending.delete(name);});
}

async function trimStore(name,maxCount,maxBytes) {
  const db=await open(); if(!db)return;
  const entries=await transaction(name,'readonly',s=>s.getAll());
  if (!Array.isArray(entries) || !entries.length) return;
  entries.sort((a,b)=>(b.savedAt??0)-(a.savedAt??0));
  let bytes=0;
  for(let index=0;index<entries.length;index++) {
    const e=entries[index];
    bytes+=name==='thumbs'?(e.blob?.size??0):JSON.stringify(e).length*2;
    if(index>=maxCount || bytes>maxBytes) await transaction(name,'readwrite',s=>s.delete(e.key));
  }
}

export async function getThumbnailCache(key) {
  const entry=await transaction('thumbs','readonly',s=>s.get(key));
  if (!entry?.blob || Date.now()-entry.savedAt>7*86400000 || entry.blob.size>128*1024) return null;
  return entry.blob;
}
export async function putThumbnailCache(key,blob) {
  if (!(blob instanceof Blob) || blob.size>128*1024) return false;
  const saved=await transaction('thumbs','readwrite',s=>s.put({key,savedAt:Date.now(),blob}));
  if (saved!==null) scheduleTrim('thumbs',MAX_THUMBS,MAX_THUMB_BYTES);
  return saved!==null;
}
