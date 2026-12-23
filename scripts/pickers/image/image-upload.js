import {directoryFromScope, directoryCommand,decodedProviderSegments, IMAGE_UPLOAD_EXTENSIONS, imageExtension, validatedProviderFile, isWithin} from './image-paths.js';
import {boundedNativeBrowse,patchImageRoot,patchImageDirectory} from './image-catalog.js';
import {defaultUploadRoot,findAllowedRoot,validateRegistry} from './image-roots.js';

const MAX_FILES=10, MAX_SIZE=20*1024*1024, MAX_BATCH=100*1024*1024;
let active=0;
const queued=[];
const SETTING='imageUploadJournal';
let journalQueue=Promise.resolve();

function acquire(){if(active<2){active++;return Promise.resolve();}return new Promise(resolve=>queued.push(resolve));}
function release(){const next=queued.shift();if(next)next();else active--;}
function journal(){try{return game.settings.get('simone-homebrew',SETTING)?.jobs??[];}catch{return [];}}
function updateJournal(transform){
  // Serialize read/modify/write across simultaneous picker windows in this browser.
  const task=journalQueue.catch(()=>{}).then(async()=>{
    const jobs=transform(journal());
    if(jobs.length>20)throw Error('IMAGE_UPLOAD_JOURNAL_FULL');
    // Failing to persist an upload intention must prevent starting the POST.
    await game.settings.set('simone-homebrew',SETTING,{jobs});
  });
  journalQueue=task;return task;
}
async function mark(job){return updateJournal(jobs=>[...jobs.filter(x=>x.id!==job.id),job]);}
async function clear(id){return updateJournal(jobs=>jobs.filter(x=>x.id!==id));}
export function unresolvedUploads(){return journal().filter(x=>x.worldId===game.world?.id&&x.userId===game.user?.id);}

function chooseDestination({registry,user,rootId,scope,allowUpload}) {
  if(!allowUpload || !user?.can?.('FILES_UPLOAD') || !user?.can?.('FILES_BROWSE'))throw Error('IMAGE_UPLOAD_DENIED');
  const root=rootId==='all'?defaultUploadRoot(registry,user):findAllowedRoot(registry,user,rootId);
  if(!root?.writable || (root.source??'data')!=='data')throw Error('IMAGE_UPLOAD_ROOT_UNAVAILABLE');
  const dir=directoryFromScope(root.path,rootId==='all'||!user.isGM?'/':scope);
  if(!dir)throw Error('IMAGE_UPLOAD_INVALID_DIRECTORY');
  return {root,dir};
}
export function uploadDestination(options) {try{return chooseDestination(options);}catch{return null;}}

async function existsDirectory(directory){
  try {const result=await boundedNativeBrowse('data',directoryCommand(directory));return decodedProviderSegments(result?.target)?.join('/')===directory&&Array.isArray(result.dirs)&&Array.isArray(result.files);}
  catch{return false;}
}
async function ensureDirectory(root,target,user,authorized=()=>true) {
  if(!authorized())throw Error('IMAGE_UPLOAD_POLICY_CHANGED');
  if(await existsDirectory(target))return;
  if(!user.isGM)throw Error('IMAGE_UPLOAD_DIRECTORY_MISSING');
  const prefix=root.path.split('/'), segments=target.split('/');
  for(let n=prefix.length+1;n<=segments.length;n++) {
    const child=segments.slice(0,n).join('/');
    if(await existsDirectory(child))continue;
    if(!authorized())throw Error('IMAGE_UPLOAD_POLICY_CHANGED');
    try {await foundry.applications.apps.FilePicker.createDirectory('data',directoryCommand(child));}
    catch(error){if(!await existsDirectory(child))throw error;}
    if(!await existsDirectory(child))throw Error('IMAGE_CREATE_DIRECTORY_UNCONFIRMED');
  }
}

export async function createImageDirectory({registry,user,rootId,scope='/'}) {
  if(!user?.isGM)throw Error('IMAGE_CREATE_DIRECTORY_DENIED');
  const {root,dir}=chooseDestination({registry,user,rootId,scope,allowUpload:true});
  const live=()=>game.user?.id===user.id&&game.user.isGM&&game.user.can('FILES_UPLOAD')&&game.user.can('FILES_BROWSE')&&game.settings.get('simone-homebrew','imageLibraries')?.revision===registry.revision;
  await ensureDirectory(root,dir,user,live);
  if(!live())throw Error('IMAGE_UPLOAD_POLICY_CHANGED');
  const relative=dir===root.path?'':dir.slice(root.path.length+1);
  patchImageDirectory(root,registry,user,relative);
  return dir;
}

async function validateFile(file){
  if(!(file instanceof File)||file.size===0||file.size>MAX_SIZE)throw Error('IMAGE_UPLOAD_SIZE_INVALID');
  const ext=imageExtension(file.name);
  if(!IMAGE_UPLOAD_EXTENSIONS.includes(ext)||/[\\/\x00-\x1f]/.test(file.name))throw Error('IMAGE_UPLOAD_TYPE_INVALID');
  const bytes=new Uint8Array(await file.slice(0,16).arrayBuffer());
  const png=bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71;
  const jpeg=bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
  const gif=String.fromCharCode(...bytes.slice(0,3))==='GIF';
  const webp=String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP';
  if(!((ext==='png'&&png)||(ext==='jpg'&&jpeg)||(ext==='jpeg'&&jpeg)||(ext==='gif'&&gif)||(ext==='webp'&&webp)))throw Error('IMAGE_UPLOAD_SIGNATURE_INVALID');
  return ext;
}

function uniqueFile(file,ext) {
  const stem=file.name.slice(0,-ext.length-1).normalize('NFKD').replace(/[^\p{L}\p{N}_-]+/gu,'-').replace(/^-+|-+$/g,'').slice(0,70)||'immagine';
  return new File([file],`${stem}--${crypto.randomUUID()}.${ext}`,{type:file.type,lastModified:file.lastModified});
}

async function nativeUploadPending(dir,file,authorized){
  await acquire();
  if(!authorized()){release();throw Error('IMAGE_UPLOAD_POLICY_CHANGED');}
  let actual;
  try {actual=Promise.resolve().then(()=>foundry.applications.apps.FilePicker.implementation.upload('data',directoryCommand(dir),file,{}, {notify:false}));}
  catch(e){release();throw e;}
  actual.then(release,release);
  // The semaphore remains acquired until the real POST settles, not until the timeout.
  let timer;
  try{return await Promise.race([actual,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('IMAGE_UPLOAD_TIMEOUT')),45000);})]);}
  finally{clearTimeout(timer);}
}

async function verifyUploaded(root,dir,nativeResult,fileBytes) {
  const file=validatedProviderFile(nativeResult?.path,root.path);
  const expected=[dir,fileBytes.name].join('/');
  if(!file||file.decodedPath!==expected||nativeResult.status!=='success')throw Error('IMAGE_UPLOAD_UNCERTAIN_PATH');
  const dirResult=await boundedNativeBrowse('data',directoryCommand(dir));
  if(!dirResult.files?.includes(file.url))throw Error('IMAGE_UPLOAD_READBACK_FAILED');
  const head=await fetch(file.url,{method:'HEAD'});
  if(!head.ok)throw Error('IMAGE_UPLOAD_HEAD_FAILED');
  const response=await fetch(file.url,{signal:AbortSignal.timeout(18000),cache:'no-store'});
  if(!response.ok)throw Error('IMAGE_UPLOAD_READBACK_FAILED');
  const bytes=await response.arrayBuffer();
  if(bytes.byteLength!==fileBytes.size)throw Error('IMAGE_UPLOAD_BYTES_MISMATCH');
  const [actual,expectedHash]=await Promise.all([crypto.subtle.digest('SHA-256',bytes),fileBytes.arrayBuffer().then(b=>crypto.subtle.digest('SHA-256',b))]);
  if(new Uint8Array(actual).some((b,i)=>b!==new Uint8Array(expectedHash)[i]))throw Error('IMAGE_UPLOAD_BYTES_MISMATCH');
  return file.url;
}

export async function uploadImages({registry,user,rootId,scope='/',files,allowUpload=true,onProgress=()=>{}}) {
  const selection=chooseDestination({registry,user,rootId,scope,allowUpload});
  const live=()=>game.user?.id===user.id&&game.user.can('FILES_BROWSE')&&game.user.can('FILES_UPLOAD')&&game.settings.get('simone-homebrew','imageLibraries')?.revision===registry.revision;
  if(!live())throw Error('IMAGE_UPLOAD_POLICY_CHANGED');
  if(!Array.isArray(files)||files.length===0||files.length>MAX_FILES||files.reduce((n,f)=>n+(f.size||0),0)>MAX_BATCH)throw Error('IMAGE_UPLOAD_BATCH_INVALID');
  // Validate entire batch before side effects.
  const prepared=[];
  for(const file of files)prepared.push(uniqueFile(file,await validateFile(file)));
  await ensureDirectory(selection.root,selection.dir,user,live);
  if(!live())throw Error('IMAGE_UPLOAD_POLICY_CHANGED');
  const results=[];
  for(const file of prepared) {
    if(!live() || !findAllowedRoot(registry,game.user,selection.root.id))throw Error('IMAGE_UPLOAD_POLICY_CHANGED');
    const intent={id:crypto.randomUUID(),worldId:game.world?.id,userId:user.id,rootId:selection.root.id,policyRevision:registry.revision,
      dir:selection.dir,filename:file.name,state:'sending',startedAt:Date.now()};
    await mark(intent);
    try {
      const preflight=await boundedNativeBrowse('data',directoryCommand(selection.dir));
      if(decodedProviderSegments(preflight?.target)?.join('/')!==selection.dir||!Array.isArray(preflight?.files))throw Error('IMAGE_UPLOAD_PREFLIGHT_INVALID');
      if(preflight.files.some(url=>validatedProviderFile(url,selection.root.path)?.decodedPath===`${selection.dir}/${file.name}`))throw Error('IMAGE_UPLOAD_COLLISION');
      const result=await nativeUploadPending(selection.dir,file,live);
      const url=await verifyUploaded(selection.root,selection.dir,result,file);
      if(!live())throw Error('IMAGE_UPLOAD_POLICY_CHANGED');
      await clear(intent.id);
      patchImageRoot(selection.root,registry,user,url);
      results.push({status:'uploaded',url,rootId:selection.root.id});
      onProgress({done:results.length,total:prepared.length,url});
    } catch(error) {
      await mark({...intent,state:'uncertain',reason:String(error.message??error)});
      results.push({status:'uncertain',code:String(error.message??error),filename:file.name});
      break; // No blind retry or later files when mutation outcome unknown.
    }
  }
  return results;
}

export async function reconcileUploadIntents() {
  const jobs=unresolvedUploads(),results=[];
  let registry;
  try{registry=validateRegistry(game.settings.get('simone-homebrew','imageLibraries'));}
  catch{return jobs.map(job=>({id:job.id,status:'configuration-invalid'}));}
  for(const job of jobs){
    const root=findAllowedRoot(registry,game.user,job.rootId);
    // Stored client preferences are not authority: never browse a revoked GM root.
    if(!root || !root.writable || !isWithin(root.path,job.dir)){
      results.push({id:job.id,status:'root-no-longer-authorized'});continue;
    }
    try {
      const listed=await boundedNativeBrowse('data',directoryCommand(job.dir));
      const expected=[job.dir,job.filename].join('/');
      const found=listed.files?.find(url=>validatedProviderFile(url,root.path)?.decodedPath===expected);
      if(found){
        const readable=await fetch(found,{method:'HEAD'});
        if(!readable.ok)throw Error('IMAGE_UPLOAD_HEAD_FAILED');
        results.push({id:job.id,rootId:root.id,status:'found',url:found});
        await clear(job.id);
      }
      else results.push({id:job.id,status:'not-found-yet'});
    }catch{results.push({id:job.id,status:'unavailable'});}
  }
  return results;
}
