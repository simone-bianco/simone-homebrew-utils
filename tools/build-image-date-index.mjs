/* Explicit offline metadata generation; originals and vendor packages remain read-only. */
import {readdir,stat,realpath,mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute} from 'node:path';
import {validateRegistry} from '../scripts/pickers/image/image-roots.js';

const args=process.argv.slice(2);
const option=name=>args[args.indexOf(name)+1];
if(!args.includes('--data')||!args.includes('--public')||!args.includes('--registry'))throw Error('Usage: node tools/build-image-date-index.mjs --data Data --public public --registry registry.json');
const data=resolve(option('--data')),core=resolve(option('--public'));
const registry=validateRegistry(JSON.parse(await readFile(option('--registry'),'utf8')));
const extensions=/\.(apng|avif|bmp|gif|jpe?g|png|svg|tiff|webp)$/i;
const encode=path=>path.split('/').map(p=>encodeURIComponent(p).replaceAll("'",'%27')).join('/');
const output=[];
for(const root of registry.roots){
  if(!root.enabled||!root.dateIndex)continue;
  const base=root.source==='public'?core:data;
  const directory=resolve(base,root.path),out=resolve(data,root.dateIndex);
  for(const [parent,child] of [[base,directory],[resolve(data,'simone-images/metadata'),out]]){
    const rel=relative(parent,child);if(!rel||rel.startsWith('..')||isAbsolute(rel))throw Error('IMAGE_DATE_INDEX_OUTSIDE_ROOT');
  }
  const entries=[],queue=[{path:directory,ancestors:new Set()}],cycles=[];let cursor=0;
  while(cursor<queue.length){
    const node=queue[cursor++],parent=node.path,physical=await realpath(parent);
    if(node.ancestors.has(physical)){cycles.push(relative(base,parent));continue;}
    const ancestors=new Set([...node.ancestors,physical]);
    for(const file of await readdir(parent,{withFileTypes:true})){
      if(file.name.startsWith('.')||file.name==='node_modules'||file.name.startsWith('qa-image-'))continue;
      const child=join(parent,file.name);
      const info=await stat(child);
      if(info.isDirectory()){queue.push({path:child,ancestors});if(queue.length>50000)throw Error(`IMAGE_DATE_DIRECTORY_LIMIT:${root.id}`);}
      else if(info.isFile()&&extensions.test(file.name)){
        const url=encode(relative(base,child).replaceAll('\\','/'));
        entries.push([url,Math.round(info.birthtimeMs||info.ctimeMs)]);
        if(entries.length>50000)throw Error(`IMAGE_DATE_INDEX_LIMIT:${root.id}`);
      }
    }
  }
  await mkdir(resolve(out,'..'),{recursive:true});
  await writeFile(out,JSON.stringify({version:1,source:root.source,root:root.path,generatedAt:Date.now(),dateKind:'filesystem-birthtime',entries}),'utf8');
  output.push({rootId:root.id,images:entries.length,dateIndex:root.dateIndex,cycles});
}
console.log(JSON.stringify(output,null,2));
