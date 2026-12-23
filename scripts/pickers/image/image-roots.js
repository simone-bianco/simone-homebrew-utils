import {isWithin, normalizeDataDirectory,normalizeLibraryDirectory} from './image-paths.js';

export const EMPTY_REGISTRY = Object.freeze({version:1,revision:0,roots:[],defaults:{gm:null,player:null}});
const MAX_ROOTS = 32;

export function validateRegistry(input) {
  if (!input || input.version !== 1 || !Array.isArray(input.roots) || input.roots.length > MAX_ROOTS) throw Error('IMAGE_ROOTS_INVALID');
  const ids = new Set(), roots = [];
  for (const candidate of input.roots) {
    if (!candidate || typeof candidate.id !== 'string' || !/^[a-z0-9-]{3,80}$/i.test(candidate.id) || ids.has(candidate.id)) throw Error('IMAGE_ROOT_ID_INVALID');
    ids.add(candidate.id);
    const source=candidate.source??'data';
    if(!['data','public'].includes(source))throw Error('IMAGE_ROOT_SOURCE_INVALID');
    const writable=candidate.writable===true;
    const path = writable ? normalizeDataDirectory(candidate.path) : normalizeLibraryDirectory(candidate.path);
    if(source==='public'&&writable)throw Error('IMAGE_ROOT_READ_ONLY');
    const label=candidate.label??'';
    if (!path || typeof label !== 'string' || label.length > 80 || !['gm','player'].includes(candidate.visibility)) throw Error('IMAGE_ROOT_INVALID');
    const dateIndex=candidate.dateIndex??null;
    if(dateIndex!==null&&(!normalizeDataDirectory(dateIndex)||!dateIndex.endsWith('.json')))throw Error('IMAGE_DATE_INDEX_INVALID');
    roots.push(Object.freeze({id:candidate.id, label:label.trim(), path, source, dateIndex, visibility:candidate.visibility, enabled:candidate.enabled !== false, writable}));
  }
  for (let i = 0; i < roots.length; i++) for (let j = i+1; j < roots.length; j++) {
    if (roots[i].source===roots[j].source && (isWithin(roots[i].path, roots[j].path) || isWithin(roots[j].path,roots[i].path))) throw Error('IMAGE_ROOT_OVERLAP');
  }
  const defaults = input.defaults ?? {};
  for (const role of ['gm','player']) {
    const id = defaults[role] ?? null;
    if (id !== null && !roots.some(root => root.id === id && root.enabled && root.writable && (role === 'gm' || root.visibility === 'player'))) throw Error('IMAGE_DEFAULT_INVALID');
  }
  const revision = Number.isSafeInteger(input.revision) && input.revision >= 0 ? input.revision : 0;
  return Object.freeze({version:1,revision,roots:Object.freeze(roots),defaults:Object.freeze({gm:defaults.gm ?? null,player:defaults.player ?? null})});
}

export function allowedRoots(registry,user) {
  return registry.roots.filter(root => root.enabled && (user?.isGM === true || root.visibility === 'player'));
}

export function findAllowedRoot(registry,user,id) {
  return allowedRoots(registry,user).find(root => root.id === id) ?? null;
}

export function defaultUploadRoot(registry,user) {
  const role = user?.isGM ? 'gm' : 'player';
  const root = findAllowedRoot(registry,user,registry.defaults[role]);
  return root?.writable ? root : null;
}

export function newRoot({label,path,visibility='gm',writable=true}) {
  return {id:crypto.randomUUID(), label, path, visibility, enabled:true, writable};
}
