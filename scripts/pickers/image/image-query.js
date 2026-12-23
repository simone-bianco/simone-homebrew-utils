import {assetKey,scopeIncludes,decodedProviderSegments,imageExtension,isViewableImage} from './image-paths.js';

const MARKS = /\p{M}+/gu;
export function normalizeSearch(text) {
  return String(text ?? '').replace(/([\p{Ll}])([\p{Lu}])/gu,'$1 $2')
    .replace(/([\p{L}])(\p{N})/gu,'$1 $2').replace(/(\p{N})([\p{L}])/gu,'$1 $2')
    .normalize('NFD').replace(MARKS,'').toLowerCase();
}
export function tokens(value) { return normalizeSearch(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean); }

export function orderedPrefix(words, query) {
  let cursor=0, gaps=0;
  for (const prefix of query) {
    let found=-1;
    for (let i=cursor;i<words.length;i++) if (words[i].startsWith(prefix)) { found=i;break; }
    if (found<0) return null;
    gaps+=found-cursor;cursor=found+1;
  }
  return gaps;
}

export function createIndexedImage(url, root,createdAt=0) {
  const parts = decodedProviderSegments(url);
  if (!parts || !isViewableImage(url)) return null;
  const base = parts.at(-1), name = base.replace(new RegExp(`\\.${imageExtension(url)}$`,'i'),'');
  const rootParts = root.path.split('/');
  const relativeDir = parts.slice(rootParts.length,-1).join('/');
  return Object.freeze({key:assetKey({url,source:root.source??'data'}),url,source:root.source??'data',rootId:root.id,name:base,relativeDir,createdAt:Number.isFinite(createdAt)?createdAt:0,
    nameTokens:tokens(name), pathTokens:tokens(relativeDir), sortKey:normalizeSearch(`${name} ${relativeDir}`)});
}

export function scoreAsset(asset, query) {
  const q = Array.isArray(query) ? query : tokens(query);
  if (!q.length) return 0;
  const filename = orderedPrefix(asset.nameTokens,q);
  if (filename !== null) return 1000 - filename*10 - asset.nameTokens.length;
  const path = orderedPrefix([...asset.pathTokens,...asset.nameTokens],q);
  return path === null ? null : 500-path*10;
}

// Bounded worst-first heap avoids sorting tens of thousands of matches on every keypress.
const hitCompare=(a,b)=>b.score-a.score || a.item.sortKey.localeCompare(b.item.sortKey) || a.item.key.localeCompare(b.item.key);
function includeTop(heap,hit,max,compare=hitCompare){
  if(!max)return;
  const up=index=>{while(index>0){const parent=(index-1)>>1;if(compare(heap[parent],heap[index])>=0)break;
    [heap[parent],heap[index]]=[heap[index],heap[parent]];index=parent;}};
  const down=index=>{while(true){const left=index*2+1,right=left+1;let worst=index;
    if(left<heap.length&&compare(heap[left],heap[worst])>0)worst=left;
    if(right<heap.length&&compare(heap[right],heap[worst])>0)worst=right;
    if(worst===index)break;[heap[index],heap[worst]]=[heap[worst],heap[index]];index=worst;}};
  if(heap.length<max){heap.push(hit);up(heap.length-1);}
  else if(compare(hit,heap[0])<0){heap[0]=hit;down(0);}
}
export function queryAssets(images,{query='',scope='/',rootId='all',page=0,pageSize=36,sort='name'}={}){
  const terms=tokens(String(query).slice(0,256)).slice(0,12);
  const size=Math.max(1,Math.min(240,Math.floor(pageSize)||36));
  const requested=Number.isSafeInteger(Math.floor(Number(page)))?Math.max(0,Math.floor(Number(page))):0;
  const heap=[];let total=0;
  const compare=sort==='created-desc'?(a,b)=>b.score-a.score||(b.item.createdAt??0)-(a.item.createdAt??0)||hitCompare(a,b):hitCompare;
  for(const item of images){
    if(rootId!=='all'&&(item.rootId!==rootId||!scopeIncludes(item.relativeDir,scope)))continue;
    const score=scoreAsset(item,terms);if(score===null)continue;
    total++;includeTop(heap,{item,score},(requested+1)*size,compare);
  }
  const pages=Math.max(1,Math.ceil(total/size)),actual=Math.min(requested,pages-1);
  heap.sort(compare);
  return {items:heap.slice(actual*size,(actual+1)*size).map(hit=>hit.item),total,page:actual,pages};
}

// Immutable directory arrays are indexed once; typing does not allocate/scan every directory.
const folderIndex=new WeakMap();
function orderedFolders(folders){
  let sorted=folderIndex.get(folders);if(sorted)return sorted;
  sorted=new Map();
  for(const path of folders){if(!path)continue;const parts=path.split('/'),name=parts.pop(),parent=parts.join('/');
    if(!sorted.has(parent))sorted.set(parent,[]);sorted.get(parent).push({path,key:normalizeSearch(name)});}
  for(const [parent,children] of sorted){children.sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:a.path.localeCompare(b.path));sorted.set(parent,{children,known:new Set(children.map(x=>x.path))});}
  folderIndex.set(folders,sorted);return sorted;
}
export function autocompleteDirectory(folders,draft,recents=[],max=10,{scope='/',browsing=false}={}){
  const raw=String(draft??'').replace(/^\//,'');
  const atDirectory=raw.endsWith('/')||(browsing&&raw===String(scope).replace(/^\//,''));
  const split=raw.lastIndexOf('/');
  const parent=atDirectory?raw.replace(/\/$/,''):split>=0?raw.slice(0,split):'';
  const typed=normalizeSearch(atDirectory?'':raw.slice(split+1));
  const cap=Math.max(1,Math.min(20,Number(max)||10));
  const results=[''],seen=new Set(['']); // Root is always the first choice, including a typed filter.
  if(cap===1)return results;
  const {children=[],known=new Set()}=orderedFolders(folders).get(parent)??{};
  const add=path=>{if(known.has(path)&&!seen.has(path)&&(!typed||normalizeSearch(path.split('/').at(-1)).startsWith(typed))){seen.add(path);results.push(path);}};
  for(const recent of recents){add(recent);if(results.length>=cap)return results;}
  let lo=0,hi=children.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(children[mid].key<typed)lo=mid+1;else hi=mid;}
  for(let i=lo;i<children.length&&children[i].key.startsWith(typed);i++){
    add(children[i].path);if(results.length>=cap)break;}
  return results;
}
