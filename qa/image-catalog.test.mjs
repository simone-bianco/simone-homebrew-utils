import test from 'node:test';
import assert from 'node:assert/strict';
import {scanImageRoot,boundedNativeBrowse,imageCatalogStats,ensureImageRoot,invalidateImageCatalog} from '../scripts/pickers/image/image-catalog.js';
const root={id:'test',path:'assets/QA',visibility:'gm'};

const paths={
  'assets/QA':{dirs:['assets/QA/A','assets/QA/B','assets/QA/C','assets/QA/D','assets/QA/E'],files:['assets/QA/root.png']},
  'assets/QA/A':{dirs:[],files:['assets/QA/A/a.png']},
  'assets/QA/B':{dirs:[],files:['assets/QA/B/b.webp']},
  'assets/QA/C':{dirs:[],files:[]},
  'assets/QA/D':{dirs:[],files:[]},
  'assets/QA/E':{dirs:[],files:[]}
};
test('bounded recursive scan returns all nested image files with four concurrent siblings',async()=>{
  let current=0,max=0;
  const mock=async(_source,path)=>{
    current++;max=Math.max(max,current);
    await new Promise(resolve=>setTimeout(resolve,5));
    current--;
    return {...paths[path],target:path};
  };
  const scan=await scanImageRoot(root,{browse:mock});
  assert.equal(scan.complete,true);
  assert.equal(scan.files.length,3);
  assert.equal(scan.folders.length,6);
  assert.equal(max,4);
});
test('partial or invalid provider child never masquerades as complete',async()=>{
  const truncated=await scanImageRoot(root,{browse:async(_s,p)=>({...paths[p],target:p}),maxFolders:2});
  assert.equal(truncated.complete,false);
  assert.equal(truncated.stats.truncated,true);
  const poisoned=await scanImageRoot(root,{browse:async()=>({target:'assets/QA',files:['assets/SECRETS/outside.png'],dirs:[]})});
  assert.equal(poisoned.complete,false);
  assert.ok(poisoned.stats.errors.length);
});
test('native browse timeout does not release underlying global semaphore before settlement',async()=>{
  let running=0, peak=0;
  let release;
  const gate=new Promise(resolve=>release=resolve);
  const api={browse:async()=>{running++;peak=Math.max(running,peak);await gate;running--;return {target:'a',files:[],dirs:[]};}};
  const jobs=Array.from({length:7},(_,i)=>boundedNativeBrowse('data','assets/QA',{api,timeoutMs:10}).catch(()=>null));
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.equal(peak,4);
  assert.equal(imageCatalogStats().activeBrowse,4);
  release();await Promise.all(jobs);
  await new Promise(resolve=>setImmediate(resolve)); // Wrapper deadlines do not await physical socket settlement.
  assert.equal(peak,4);
  assert.equal(imageCatalogStats().activeBrowse,0);
});

test('encoded provider directories are decoded once internally and encoded once for commands',async()=>{
  const calls=[];
  const scan=await scanImageRoot(root,{browse:async(_s,target)=>{
    calls.push(target);
    return target===root.path?{target,files:[],dirs:[`${root.path}/100%25%20%C3%A8`]}:
      {target,files:[`${target}/campana%20rame.png`],dirs:[]};
  }});
  assert.equal(scan.complete,true);assert.equal(scan.files.length,1);
  assert.deepEqual(calls,[root.path,`${root.path}/100%25%20%C3%A8`]);
  assert.ok(scan.folders.includes('100% è'));
});

test('hot catalog expires, simultaneous ensure shares scan, read-only sources retain source',async()=>{
  const originalNow=Date.now,clock={now:1000000};Date.now=()=>clock.now;
  const originalFoundry=globalThis.foundry;
  let calls=0;
  globalThis.foundry={applications:{apps:{FilePicker:{browse:async(source,target)=>{calls++;assert.equal(source,'public');return {target,files:[`${target}/a.svg`],dirs:[]};}}}}};
  const publicRoot={id:'public-root',path:'icons/svg',source:'public'};
  const registry={revision:9},user={id:'qa',isGM:true};
  try{
    invalidateImageCatalog();
    const [a,b]=await Promise.all([ensureImageRoot(publicRoot,registry,user,{worldId:'qa'}),ensureImageRoot(publicRoot,registry,user,{worldId:'qa'})]);
    assert.equal(a,b);assert.equal(calls,1);assert.equal(a.images[0].source,'public');
    await ensureImageRoot(publicRoot,registry,user,{worldId:'qa'});assert.equal(calls,1);
    clock.now+=3600001;
    await ensureImageRoot(publicRoot,registry,user,{worldId:'qa'});assert.equal(calls,2);
  }finally{Date.now=originalNow;globalThis.foundry=originalFoundry;invalidateImageCatalog();}
});
