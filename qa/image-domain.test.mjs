import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {parseRelativeDirectory,normalizeDataDirectory,directoryFromScope,decodedProviderSegments,validatedProviderFile,isWithin,scopeIncludes} from '../scripts/pickers/image/image-paths.js';
import {validateRegistry,allowedRoots,defaultUploadRoot} from '../scripts/pickers/image/image-roots.js';
import {tokens,orderedPrefix,createIndexedImage,queryAssets,autocompleteDirectory} from '../scripts/pickers/image/image-query.js';

const base={version:1,revision:1,roots:[
  {id:'gm-root',label:'Segreti',path:'assets/GM',visibility:'gm',writable:true},
  {id:'shared-root',label:'PG Portraits',path:'assets/PG/Portraits',visibility:'player',writable:true}
],defaults:{gm:'gm-root',player:'shared-root'}};
const root=validateRegistry(base).roots[1];
test('valid roots, role visibility, defaults and overlap protection',()=>{
  const policy=validateRegistry(base);
  assert.equal(allowedRoots(policy,{isGM:false}).length,1);
  assert.equal(allowedRoots(policy,{isGM:true}).length,2);
  assert.equal(defaultUploadRoot(policy,{isGM:false}).id,'shared-root');
  assert.throws(()=>validateRegistry({...base,roots:[...base.roots,{id:'child',label:'Wrong',path:'assets/GM/NPC',visibility:'player'}]}),/OVERLAP/);
  assert.throws(()=>validateRegistry({...base,defaults:{gm:'gm-root',player:'gm-root'}}),/DEFAULT/);
});

test('all image modules parse, including optional UI and upload imports',()=>{
  const directory=new URL('../scripts/pickers/image/',import.meta.url);
  for(const name of readdirSync(directory).filter(n=>n.endsWith('.js'))){
    const result=spawnSync(process.execPath,['--check',fileURLToPath(new URL(name,directory))],{encoding:'utf8'});
    assert.equal(result.status,0,`${name}: ${result.stderr}`);
  }
});

test('package and public roots are strictly read-only and identity includes source',()=>{
  const readOnly=validateRegistry({version:1,roots:[{id:'vendor',label:'Vendor',path:'modules',source:'data',visibility:'gm',writable:false},{id:'core',label:'Core',path:'icons',source:'public',visibility:'player',writable:false}]});
  assert.equal(readOnly.roots[1].source,'public');
  assert.throws(()=>validateRegistry({...readOnly,roots:[{...readOnly.roots[0],writable:true}]}),/INVALID/);
  assert.throws(()=>validateRegistry({...readOnly,roots:[{...readOnly.roots[1],writable:true}]}),/READ_ONLY/);
  const a=createIndexedImage('icons/a.png',{id:'a',path:'icons',source:'public'}),b=createIndexedImage('icons/a.png',{id:'b',path:'icons',source:'data'});
  assert.notEqual(a.key,b.key);
});
test('relative directory normalizes no traversal or segment confusion',()=>{
  assert.deepEqual(parseRelativeDirectory('/'),[]);
  assert.deepEqual(parseRelativeDirectory('/Deimos/Equipaggiamento'),['Deimos','Equipaggiamento']);
  assert.equal(directoryFromScope(root.path,'/Deimos'), 'assets/PG/Portraits/Deimos');
  for(const s of ['/../GM','/Deimos/../GM','/Deimos/%2fOther','/Deimos/%2e%2e','/Deimos//Foo','/Deimos\\Foo','/Deimos/%252f','Deimos','/Deimos/']) assert.equal(parseRelativeDirectory(s),null,s);
  assert.equal(isWithin('assets/GM','assets/GM-old'),false);
  assert.equal(scopeIncludes('DeimosOld','/Deimos'),false);
  assert.equal(scopeIncludes('Deimos/Foo','/Deimos'),true);
});
test('provider URL preserves native percent encoding, comparison uses single decoded form',()=>{
  const url='assets/PG/Portraits/Deimos/portrait%20%281%29.webp';
  assert.deepEqual(decodedProviderSegments(url),['assets','PG','Portraits','Deimos','portrait (1).webp']);
  assert.equal(validatedProviderFile(url,root.path).url,url);
  assert.equal(validatedProviderFile('assets/PG/PortraitsOld/a.png',root.path),null);
  for(const value of ['assets/PG/Portraits/%2e%2e/a.png','assets/PG/Portraits/%2fGM/a.png','http://site/evil.png']) assert.equal(validatedProviderFile(value,root.path),null,value);
  assert.equal(normalizeDataDirectory('assets/PG/Portraits'),root.path);
});
test('ordered filename prefixes and flexible paths',()=>{
  const asset=createIndexedImage('assets/PG/Portraits/Deimos/campana_di_ali_di_rame.webp',root);
  assert.deepEqual(asset.nameTokens,['campana','di','ali','di','rame']);
  assert.equal(orderedPrefix(asset.nameTokens,tokens('campa ram'))!==null,true);
  const output=queryAssets([asset],{query:'CÀMPA RAM',rootId:root.id,scope:'/Deimos'});
  assert.equal(output.total,1);
  assert.equal(queryAssets([asset],{query:'rame campa'}).total,0);
  assert.equal(queryAssets([asset],{scope:'/DeimosOld',rootId:root.id}).total,0);
  assert.equal(queryAssets([asset],{scope:'/Deimos',rootId:root.id}).total,1);
});
test('pagination is stable beyond page one and autocomplete does not include sibling prefix',()=>{
  const assets=Array.from({length:145},(_,i)=>createIndexedImage(`assets/PG/Portraits/Deimos/campana_${String(i).padStart(3,'0')}.png`,root));
  assert.equal(queryAssets(assets,{query:'campa',page:4}).items.length,1);
  assert.equal(queryAssets(assets,{query:'campa',page:4}).page,4);
  assert.deepEqual(autocompleteDirectory(['Deimos','Deimos/Equipaggiamento','DeimosOld','NPC'],'/Dei',[],10),['','Deimos','DeimosOld']);
});

test('directory suggestions are immediate children only and root always comes first',()=>{
  const folders=['Deimos','Deimos/Equipaggiamento','Deimos/Equipaggiamento/Armi','Deimos/Nuova','DeimosOld',...Array.from({length:1000},(_,i)=>`Deimos/Nuova/sub${i}`)];
  assert.deepEqual(autocompleteDirectory(folders,'/Deimos',[],8,{scope:'/Deimos',browsing:true}),['','Deimos/Equipaggiamento','Deimos/Nuova']);
  assert.deepEqual(autocompleteDirectory(folders,'/Deimos/Eq',[],8),['','Deimos/Equipaggiamento']);
  assert.equal(autocompleteDirectory(folders,'/Deimos/Nuova/',[],8).length,8);
  assert.deepEqual(autocompleteDirectory(folders,'/missing',[],8),['']);
});

test('optional labels, creation ordering and dense pages preserve the complete result count',()=>{
  const policy=validateRegistry({version:1,roots:[{id:'no-label',path:'assets/Images',visibility:'gm'}]});
  assert.equal(policy.roots[0].label,'');
  const assets=Array.from({length:1000},(_,i)=>createIndexedImage(`assets/Images/campana_${i}.png`,policy.roots[0],1000+i));
  const first=queryAssets(assets,{pageSize:144,sort:'created-desc'});
  assert.equal(first.items.length,144);assert.equal(first.total,1000);assert.equal(first.items[0].createdAt,1999);
  const last=queryAssets(assets,{pageSize:144,page:6,sort:'created-desc'});
  assert.equal(last.items.length,136);assert.equal(last.items.at(-1).createdAt,1000);
});
