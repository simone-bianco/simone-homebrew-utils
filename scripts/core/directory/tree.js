export function buildDirectoryTree(definitions = [], folders = [], { expanded = new Set(), search = "" } = {}) {
  const folderNodes = new Map(folders.map(folder => [folder.id, { isFolder: true, folderId: folder.id, name: folder.name, sort: Number(folder.sort) || 0, expanded: expanded.has(folder.id), children: [], count: 0 }]));
  const roots = [];
  const parents=new Map(folders.map(f=>[f.id,f.parentId]));
  // Corrupt legacy folder cycles/depth must never hang directory search or rendering.
  for(const folder of folders){
    const seen=new Set([folder.id]);let cursor=parents.get(folder.id),depth=0;
    while(cursor){if(seen.has(cursor)||++depth>64){parents.set(folder.id,null);break;}seen.add(cursor);cursor=parents.get(cursor);}
  }
  for (const folder of folders) {
    const node = folderNodes.get(folder.id);
    const parent = parents.get(folder.id) ? folderNodes.get(parents.get(folder.id)) : null;
    (parent?.children ?? roots).push(node);
  }
  for (const entry of definitions) {
    const row={...entry,isFolder:false};
    const folderId=entry.folderId;
    const parent = folderId ? folderNodes.get(folderId) : null;
    (parent?.children ?? roots).push(row);
    let cursor = parent;
    while (cursor) {
      cursor.count += 1;
      cursor = folderNodes.get(parents.get(cursor.folderId)) ?? null;
    }
  }
  const sortNodes = nodes => nodes.sort((a, b) => {
    const folderOrder = Number(b.isFolder) - Number(a.isFolder);
    if (folderOrder) return folderOrder;
    if (a.isFolder && b.isFolder && a.sort !== b.sort) return a.sort - b.sort;
    return a.name.localeCompare(b.name);
  }).forEach(node => node.isFolder && sortNodes(node.children));
  sortNodes(roots);
  if (String(search).trim()) {
    // Only matched branches expand, without writing the user's whitelist.
    const prune = nodes => nodes.filter(node => !node.isFolder || node.count > 0).map(node => {
      if (node.isFolder) { node.expanded = true; node.children = prune(node.children); }
      return node;
    });
    return prune(roots);
  }
  return roots;
}
