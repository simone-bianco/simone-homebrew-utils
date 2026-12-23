import test from 'node:test';
import assert from 'node:assert/strict';
import {DirectoryWidget,buildDirectoryTree,createCompendiumFolders,sidebarFolderStorageKey} from '../scripts/core/directory/widget.js';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';

test('one native directory template renders recursive folders and accessible row menus from fresh DTOs',()=>{
  const require=createRequire(new URL('../../../../../foundryvtt/package.json',import.meta.url));
  const h=require('handlebars').create(),path='modules/simone-homebrew/templates/directory-tree.hbs';
  const source=readFileSync(new URL('../templates/directory-tree.hbs',import.meta.url),'utf8');h.registerPartial(path,source);
  const rows=[{name:'Venom',definitionUuid:'uuid',revision:2,folderId:'b',valid:true,icon:'icons/svg/sword.svg'}];
  const folders=[{id:'a',name:'Dragons'},{id:'b',name:'Breaths',parentId:'a'}];
  const tree=buildDirectoryTree(rows,folders,{search:'venom'});
  const html=h.compile(source)({directoryTree:tree,canMutate:true,directoryLabels:{actions:'Actions',createHere:'Create here'}});
  assert.match(html,/aria-label="Actions: Venom"/);assert.match(html,/data-definition-uuid="uuid"/);
  assert.equal((html.match(/data-folder-id=/g)||[]).length,2);assert.match(html,/draggable="true"/);
  assert.notEqual(tree[0].children[0].children[0],rows[0]);assert.equal(rows[0].isFolder,undefined);
  assert.notEqual(sidebarFolderStorageKey({ownerId:'spells'}),sidebarFolderStorageKey({ownerId:'actions'}));
  assert.doesNotThrow(()=>buildDirectoryTree(rows,[{id:'a',name:'A',parentId:'b'},{id:'b',name:'B',parentId:'a'}]));
});

test('folder commands enforce ownership, empty deletion and cycle rejection without hydration',async()=>{
  let mutations=0,hydration=0,indexReads=0;
  const pack={collection:'world.owned',folders:new Map(),maxFolderDepth:3,getDocuments(){hydration++;throw Error('forbidden');},async getIndex(){indexReads++;return [{_id:'item',folder:'a'}];}};
  const folder=(id,parent)=>({id,name:id,type:'Item',pack:pack.collection,_source:{folder:parent},async delete(){mutations++;},async sortRelative(){mutations++;}});
  pack.folders.set('a',folder('a',null));pack.folders.set('b',folder('b','a'));
  const api=createCompendiumFolders({getPack:()=>({success:true,pack,collection:pack.collection}),getDefinition:async()=>({success:false}),writeGate:()=>null});
  assert.equal((await api.moveFolder('a',{parentId:'b'})).code,'DIRECTORY_FOLDER_CYCLE');
  assert.equal((await api.remove('a')).code,'DIRECTORY_FOLDER_NOT_EMPTY');
  pack.folders.set('alien',{...folder('alien',null),pack:'world.other'});
  assert.equal((await api.rename('alien','oops')).success,false);
  pack.folders.get('b')._source.folder='b';
  assert.equal((await api.moveFolder('a',{parentId:'b'})).code,'DIRECTORY_FOLDER_CYCLE');
  assert.equal(mutations,0);assert.equal(hydration,0);assert.equal(indexReads,1);
});

test('repeated widget renders have one drag/drop handler; cross-owner folders never mutate',async()=>{
  const root=new EventTarget();root.querySelectorAll=()=>[];
  let writes=0,renders=0;
  const widget=new DirectoryWidget({ownerId:'actions',canMutate:()=>true,menuEntries:[],dragData:row=>({type:'Action',uuid:row.dataset.definitionUuid,revision:2}),parseDrop:d=>d.type==='Action'?d:null,
    moveDefinition:async()=>{writes++;return {success:true};},moveFolder:async()=>{writes++;return {success:true};},expand(){},render(){renders++;},report(e){throw e;}});
  for(let i=0;i<30;i++)await widget.bind(root);
  const zone={dataset:{folderId:'f'},classList:{remove(){},add(){}}};
  const target={closest:s=>s==='[data-definition-uuid]'?{draggable:true,dataset:{definitionUuid:'u'}}:s==='[data-folder-id], [data-root-drop]'?zone:null};
  const transfer={setData(_key,v){this.value=v;},getData(){return this.value;}};
  const event=type=>{const e=new Event(type,{cancelable:true});Object.defineProperties(e,{target:{value:target},dataTransfer:{value:transfer}});root.dispatchEvent(e);};
  event('dragstart');assert.equal(JSON.parse(transfer.value).uuid,'u');assert.equal(transfer.effectAllowed,'all');
  event('drop');await new Promise(r=>setTimeout(r,0));assert.equal(writes,1);assert.equal(renders,1);
  transfer.value=JSON.stringify({type:'SimoneDirectoryFolder',owner:'spells',folderId:'a'});event('drop');await new Promise(r=>setTimeout(r,0));assert.equal(writes,1);
  await widget.close();transfer.value=JSON.stringify({type:'Action',uuid:'u'});event('drop');assert.equal(writes,1);
});
