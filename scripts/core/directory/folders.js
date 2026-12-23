/** Native compendium folders extracted from Spell Forge. Callers own pack identity, ACL and write authority. */
export function createCompendiumFolders({getPack,getDefinition,writeGate,codePrefix='DIRECTORY',documentType='Item'}){
const fail=(code,message)=>({success:false,code:code.replace(/^SPELL_/,`${codePrefix}_`),errors:[message]});
const normalizeError=error=>String(error?.message??error);
const values=collection=>collection?Array.from(collection.values?.()??collection):[];
const parentId=document=>document?.folder?.id??document?._source?.folder??null;
function folderInPack(pack, id) {
  const folder = pack?.folders?.get?.(id);
  return folder?.type === documentType && folder.pack === pack.collection ? folder : null;
}

async function list() {
  const result = await getPack();
  if (!result.success) return { ...result, folders: [] };
  return { success: true, folders: values(result.pack.folders).filter(folder => folderInPack(result.pack, folder.id)).map(folder => ({ id: folder.id, name: folder.name, parentId: parentId(folder), sort: folder.sort ?? 0 })), canMutate: !writeGate(result.pack), errors: [] };
}

async function create({ name, parent = null } = {}) {
  const result = await getPack({ ensure: true });
  if (!result.success) return result;
  const denied = writeGate(result.pack); if (denied) return denied;
  if (!String(name ?? "").trim()) return fail("SPELL_FOLDER_NAME_REQUIRED", "Enter a folder name.");
  if (parent && !folderInPack(result.pack, parent)) return fail("SPELL_FOLDER_NOT_FOUND", "Parent folder is not in the library.");
  if (parent && Number(folderInPack(result.pack, parent)?.ancestors?.length ?? 0) + 1 >= Number(result.pack.maxFolderDepth ?? Infinity)) {
    return fail("SPELL_FOLDER_MAX_DEPTH", "The maximum compendium folder depth has been reached.");
  }
  try {
    const Folder = globalThis.foundry?.documents?.Folder?.implementation ?? globalThis.Folder?.implementation;
    const [folder] = await Folder.createDocuments([{ name: String(name).trim(), type: documentType, folder: parent || null, sorting: "a" }], { pack: result.collection });
    return { success: true, folderId: folder.id, errors: [] };
  } catch (error) { return fail("SPELL_FOLDER_CREATE_FAILED", normalizeError(error)); }
}

async function rename(id, name) {
  const result = await getPack(); if (!result.success) return result;
  const denied = writeGate(result.pack); if (denied) return denied;
  const folder = folderInPack(result.pack, id); if (!folder) return fail("SPELL_FOLDER_NOT_FOUND", "Folder is not in the library.");
  if (!String(name ?? "").trim()) return fail("SPELL_FOLDER_NAME_REQUIRED", "Enter a folder name.");
  try { await folder.update({ name: String(name).trim() }); return { success: true, folderId: id, errors: [] }; }
  catch (error) { return fail("SPELL_FOLDER_RENAME_FAILED", normalizeError(error)); }
}

async function remove(id) {
  const result = await getPack(); if (!result.success) return result;
  const denied = writeGate(result.pack); if (denied) return denied;
  const folder = folderInPack(result.pack, id); if (!folder) return fail("SPELL_FOLDER_NOT_FOUND", "Folder is not in the library.");
  try {
    const docs = values(await result.pack.getIndex({fields:["folder"]}));
    if (docs.some(doc => (doc.folder?.id ?? doc.folder ?? null) === id) || values(result.pack.folders).some(child => parentId(child) === id)) return fail("SPELL_FOLDER_NOT_EMPTY", "Move the folder contents before deleting it.");
    await folder.delete({ deleteSubfolders: false, deleteContents: false });
    return { success: true, folderId: id, errors: [] };
  } catch (error) { return fail("SPELL_FOLDER_REMOVE_FAILED", normalizeError(error)); }
}

async function moveDefinition(definitionUuid, folderId = null, { expectedRevision } = {}) {
  const pack = await getPack(); if (!pack.success) return pack;
  const denied = writeGate(pack.pack); if (denied) return denied;
  const current = await getDefinition(definitionUuid); if (!current.success) return current;
  if (folderId && !folderInPack(pack.pack, folderId)) return fail("SPELL_FOLDER_NOT_FOUND", "Folder is not in the library.");
  if (expectedRevision != null && Number(expectedRevision) !== Number(current.definition.revision)) return fail("SPELL_REVISION_CONFLICT", "Definition changed; refresh and retry.");
  try { await current.document.update({ folder: folderId || null }); return { success: true, definitionUuid, folderId: folderId || null, errors: [] }; }
  catch (error) { return fail("SPELL_FOLDER_MOVE_FAILED", normalizeError(error)); }
}

function folderDepth(pack, folder) {
  let depth = 0;
  const seen = new Set([folder.id]);
  let cursor = parentId(folder) ? folderInPack(pack, parentId(folder)) : null;
  while (cursor) {
    if (seen.has(cursor.id)) return Infinity;
    seen.add(cursor.id);
    depth += 1;
    cursor = parentId(cursor) ? folderInPack(pack, parentId(cursor)) : null;
  }
  return depth;
}

function subtreeHeight(pack, folder) {
  const folders = values(pack.folders).filter(candidate => folderInPack(pack, candidate.id));
  const visit = (id, seen = new Set()) => {
    if (seen.has(id)) return Infinity;
    const nextSeen = new Set(seen).add(id);
    let height = 0;
    for (const child of folders.filter(candidate => parentId(candidate) === id)) {
      height = Math.max(height, 1 + visit(child.id, nextSeen));
    }
    return height;
  };
  return visit(folder.id);
}

async function moveFolder(id, { parentId: requestedParentId, targetId = null, sortBefore = true } = {}) {
  const result = await getPack(); if (!result.success) return result;
  const denied = writeGate(result.pack); if (denied) return denied;
  const folder = folderInPack(result.pack, id); if (!folder) return fail("SPELL_FOLDER_NOT_FOUND", "Folder is not in the library.");
  const target = targetId ? folderInPack(result.pack, targetId) : null;
  if (targetId && !target) return fail("SPELL_FOLDER_NOT_FOUND", "Sort target is not in the library.");
  if (target?.id === folder.id) return { success: true, folderId: id, parentId: parentId(folder), unchanged: true, errors: [] };

  const nextParentId = target ? parentId(target) : (requestedParentId || null);
  const nextParent = nextParentId ? folderInPack(result.pack, nextParentId) : null;
  if (nextParentId && !nextParent) return fail("SPELL_FOLDER_NOT_FOUND", "Parent folder is not in the library.");
  if (nextParent?.id === folder.id) return fail("SPELL_FOLDER_CYCLE", "A folder cannot be moved inside itself.");
  if (nextParent) {
    let cursor = nextParent;
    const seen = new Set();
    while (cursor) {
      if (cursor.id === folder.id || seen.has(cursor.id)) return fail("SPELL_FOLDER_CYCLE", "A folder cannot be moved into a cyclic hierarchy.");
      seen.add(cursor.id);
      cursor = parentId(cursor) ? folderInPack(result.pack, parentId(cursor)) : null;
    }
    const maxDepth = Number(result.pack.maxFolderDepth ?? Infinity);
    const destinationDepth = folderDepth(result.pack, nextParent) + 1;
    if (destinationDepth + subtreeHeight(result.pack, folder) >= maxDepth) {
      return fail("SPELL_FOLDER_MAX_DEPTH", "The maximum compendium folder depth would be exceeded.");
    }
  }

  const siblings = values(result.pack.folders).filter(candidate => folderInPack(result.pack, candidate.id)
    && candidate.id !== folder.id && parentId(candidate) === nextParentId);
  if (typeof folder.sortRelative !== "function") return fail("SPELL_FOLDER_SORT_UNAVAILABLE", "Folder.sortRelative is unavailable.");
  try {
    await folder.sortRelative({ sortKey: "sort", target, siblings, sortBefore: sortBefore !== false, updateData: { folder: nextParentId } });
    return { success: true, folderId: id, parentId: nextParentId, targetId: target?.id ?? null, sortBefore: sortBefore !== false, errors: [] };
  } catch (error) { return fail("SPELL_FOLDER_MOVE_FAILED", normalizeError(error)); }
}

return Object.freeze({list,create,rename,remove,moveDefinition,moveFolder});
}
