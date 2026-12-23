import test from 'node:test';
import assert from 'node:assert/strict';
import {uploadImages,unresolvedUploads,reconcileUploadIntents} from '../scripts/pickers/image/image-upload.js';

const root={id:'qa-upload',path:'assets/QA 100%',source:'data',visibility:'player',writable:true,enabled:true};
const registry={version:1,revision:11,roots:[root],defaults:{gm:root.id,player:root.id}};
const user={id:'qa-user',isGM:true,can:()=>true};
const bytes=new Uint8Array([137,80,78,71,13,10,26,10,1,2,3,4]);
function setup({response='valid',mismatch=false}={}){
  let journal={jobs:[]},posts=0,stored=null;
  const original={game:globalThis.game,foundry:globalThis.foundry,fetch:globalThis.fetch};
  globalThis.game={user,world:{id:'qa-world'},settings:{get:(_m,key)=>key==='imageLibraries'?registry:journal,set:async(_m,_k,v)=>journal=v}};
  const picker={
    browse:async(_source,target)=>({target,dirs:[],files:stored?[stored.url]:[]}),
    upload:async(_source,dir,file)=>{
      posts++;assert.equal(dir,'assets/QA%20100%25');
      if(response!=='valid')return response;
      stored={url:dir+'/'+file.name,bytes:await file.arrayBuffer()};
      return {status:'success',path:stored.url};
    }
  };
  picker.implementation=picker;
  globalThis.foundry={applications:{apps:{FilePicker:picker}}};
  globalThis.fetch=async(_url,options)=>new Response(options?.method==='HEAD'?null:mismatch?new Uint8Array([0]):stored.bytes,{status:200});
  return {posts:()=>posts,picker,restore(){Object.assign(globalThis,original);}};
}
const request=()=>({registry,user,rootId:'all',files:[new File([bytes],'campana.png',{type:'image/png'})]});

test('successful upload verifies exact encoded destination and bytes; unique names survive same-name races',async()=>{
  const env=setup();
  try{
    const first=await uploadImages(request()),second=await uploadImages(request());
    assert.equal(first[0].status,'uploaded');assert.equal(second[0].status,'uploaded');
    assert.notEqual(first[0].url,second[0].url);assert.equal(env.posts(),2);
    assert.equal(unresolvedUploads().length,0);
  }finally{env.restore();}
});

test('false, empty, missing and wrong provider responses remain uncertain with no retry',async()=>{
  for(const response of [false,undefined,{}, {status:'success',path:'assets/elsewhere.png'}]){
    const env=setup({response:response??null});
    try{const result=await uploadImages(request());assert.equal(result[0].status,'uncertain');assert.equal(env.posts(),1);assert.equal(unresolvedUploads().length,1);}
    finally{env.restore();}
  }
});

test('matching path with wrong bytes is uncertain and never confirmed',async()=>{
  const env=setup({mismatch:true});
  try{const result=await uploadImages(request());assert.equal(result[0].status,'uncertain');assert.match(result[0].code,/BYTES_MISMATCH/);assert.equal(unresolvedUploads().length,1);}
  finally{env.restore();}
});

test('hard negative permission and caller upload constraints prevent all POSTs',async()=>{
  const env=setup();
  try{
    await assert.rejects(uploadImages({...request(),allowUpload:false}),/DENIED/);
    await assert.rejects(uploadImages({...request(),user:{...user,can:()=>false}}),/DENIED/);
    await assert.rejects(uploadImages({...request(),files:[new File(['bad'],'evil.png')]}),/SIGNATURE/);
    assert.equal(env.posts(),0);
  }finally{env.restore();}
});

test('queued POST rechecks revoked native permissions before dispatch',async()=>{
  const env=setup();let resolvePosts;
  const gate=new Promise(resolve=>resolvePosts=resolve);let posts=0;
  env.picker.upload=async()=>{posts++;await gate;return false;};
  try{
    const a=uploadImages(request()),b=uploadImages(request()),c=uploadImages(request());
    await new Promise(resolve=>setTimeout(resolve,20));assert.equal(posts,2);
    globalThis.game.user={...user,can:()=>false};resolvePosts();
    const results=await Promise.all([a,b,c]);assert.equal(posts,2);
    assert.ok(results.every(r=>r[0].status==='uncertain'));
    const recovery=await reconcileUploadIntents();assert.equal(recovery.length,3);
  }finally{resolvePosts();env.restore();}
});
