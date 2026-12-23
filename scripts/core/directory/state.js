export const SIDEBAR_FOLDER_STATE_VERSION = 1;


export function sidebarFolderStorageKey({ ownerId, worldId = "world", userId = "user" } = {}) {
  if (!ownerId) throw new Error("DIRECTORY_OWNER_REQUIRED");
  const STORAGE_PREFIX = `${ownerId}.sidebar.expandedFolders`;
  return `${STORAGE_PREFIX}.v${SIDEBAR_FOLDER_STATE_VERSION}.${String(worldId || "world")}.${String(userId || "user")}`;
}

export function normalizeExpandedFolderState(value, folderIds = []) {
  if (Number(value?.version) !== SIDEBAR_FOLDER_STATE_VERSION) return new Set();
  const valid = new Set((folderIds ?? []).map(id => String(id ?? "")).filter(Boolean));
  const saved = Array.isArray(value?.ids) ? value.ids : [];
  return new Set(saved.map(id => String(id ?? "")).filter(id => valid.has(id)));
}

export function serializeExpandedFolderState(expanded = new Set()) {
  const ids = [...expanded].map(id => String(id ?? "")).filter(Boolean).sort();
  return { version: SIDEBAR_FOLDER_STATE_VERSION, ids };
}

export function readExpandedFolderState(storage, key, folderIds = []) {
  if (!storage?.getItem) return new Set();
  try {
    const raw = storage.getItem(key);
    return normalizeExpandedFolderState(raw ? JSON.parse(raw) : null, folderIds);
  } catch {
    return new Set();
  }
}

export function writeExpandedFolderState(storage, key, expanded = new Set()) {
  if (!storage?.setItem) return false;
  try {
    storage.setItem(key, JSON.stringify(serializeExpandedFolderState(expanded)));
    return true;
  } catch {
    return false;
  }
}

export function folderDropIntent(clientY, rect) {
  const top = Number(rect?.top);
  const height = Number(rect?.height);
  if (!Number.isFinite(top) || !(height > 0) || !Number.isFinite(Number(clientY))) return "inside";
  const ratio = (Number(clientY) - top) / height;
  if (ratio < 1 / 3) return "before";
  if (ratio > 2 / 3) return "after";
  return "inside";
}
