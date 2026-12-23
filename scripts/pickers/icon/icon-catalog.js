const DEFAULT_MODULE_ID = "simone-homebrew";
const ICON_EXTENSIONS = [".svg", ".png", ".webp", ".jpg", ".jpeg"];
const ICON_FILE_RE = /\.(svg|png|webp|jpe?g)$/i;
const NESTED_ICON_CONTAINERS = new Set(["assets", "media", "img", "gui"]);
const SPECIAL_MODULE_ROOTS = Object.freeze({
  "dfreds-convenient-effects": ["images"],
});

let catalogSingleton = null;
let hydrationPromise = null;
let autoLocationsCache = null;

const DEFAULT_ICONS = [
  "icons/svg/acid.svg", "icons/svg/anchor.svg", "icons/svg/angel.svg", "icons/svg/aura.svg",
  "icons/svg/blind.svg", "icons/svg/blood.svg", "icons/svg/bones.svg", "icons/svg/book.svg",
  "icons/svg/cancel.svg", "icons/svg/circle.svg", "icons/svg/combat.svg", "icons/svg/d20.svg",
  "icons/svg/daze.svg", "icons/svg/deaf.svg", "icons/svg/explosion.svg", "icons/svg/eye.svg",
  "icons/svg/fire.svg", "icons/svg/frozen.svg", "icons/svg/heal.svg", "icons/svg/ice-aura.svg",
  "icons/svg/invisible.svg", "icons/svg/light.svg", "icons/svg/lightning.svg", "icons/svg/mage-shield.svg",
  "icons/svg/mystery-man.svg", "icons/svg/paralysis.svg", "icons/svg/poison.svg", "icons/svg/shield.svg",
  "icons/svg/skull.svg", "icons/svg/sleep.svg", "icons/svg/sound.svg", "icons/svg/sword.svg",
  "icons/svg/target.svg", "icons/svg/terror.svg", "icons/svg/unconscious.svg", "icons/svg/upgrade.svg",
];

function normalizePath(value) {
  return String(value ?? "").replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/{2,}/g, "/");
}

function hashPath(value) {
  let hash = 0x811c9dc5;
  for (const char of normalizePath(value)) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function sameLocationPath(a, b) {
  return normalizePath(a).replace(/\/+$/, "").toLowerCase() === normalizePath(b).replace(/\/+$/, "").toLowerCase();
}

export function makeUserLocationId(dirPath) {
  const normalized = normalizePath(dirPath).replace(/\/+$/, "");
  const slug = normalized.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(-72) || "icons";
  return `user:${slug}:${hashPath(normalized)}`;
}

function humanize(value) {
  return String(value ?? "")
    .replace(/\.[^.]+$/, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Za-z])(\d)/g, "$1 $2")
    .replace(/(\d)([A-Za-z])/g, "$1 $2")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, c => c.toUpperCase());
}

function pathToLabel(filePath) {
  return humanize(normalizePath(filePath).split("/").pop() ?? filePath);
}

function pathToId(filePath, locationId) {
  const stable = normalizePath(filePath).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${locationId}:${stable}`;
}

export function buildUniqueIconIds(iconPaths, locationId) {
  const paths = [...iconPaths];
  const bases = paths.map(filePath => pathToId(filePath, locationId));
  const totals = new Map();
  for (const base of bases) totals.set(base, (totals.get(base) ?? 0) + 1);
  const ordinals = new Map();
  return bases.map(base => {
    const ordinal = (ordinals.get(base) ?? 0) + 1;
    ordinals.set(base, ordinal);
    // Preserve the historical ID for the first entry; only actual collisions receive a suffix.
    return (totals.get(base) ?? 0) > 1 && ordinal > 1 ? `${base}~${ordinal}` : base;
  });
}

function buildLocation(id, label, path, removable, iconPaths, source = "data") {
  const unique = [...new Set((iconPaths ?? []).map(normalizePath).filter(path => ICON_FILE_RE.test(path)))].sort((a, b) => a.localeCompare(b));
  const iconIds = buildUniqueIconIds(unique, id);
  return {
    id, label, path, removable, source,
    icons: unique.map((filePath, index) => {
      const relative = path ? filePath.replace(new RegExp(`^${String(path).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\/?`, "i"), "") : filePath;
      const folders = relative.split("/").slice(0, -1).map(humanize).filter(Boolean).join(" / ");
      const iconLabel = pathToLabel(filePath);
      return {
        id: iconIds[index],
        path: filePath,
        label: iconLabel,
        pathLabel: folders,
        locationId: id,
        searchText: `${iconLabel} ${folders} ${label} ${filePath}`.toLowerCase(),
      };
    }),
  };
}

function getFilePicker() {
  return globalThis.foundry?.applications?.apps?.FilePicker ?? globalThis.FilePicker;
}

async function browse(source, path) {
  const FC = getFilePicker();
  if (typeof FC?.browse !== "function") return null;
  try { return await FC.browse(source, path, { extensions: ICON_EXTENSIONS }); }
  catch { return null; }
}

export async function scanIconDirectoryRecursive(dirPath, { source = "data", maxDepth = 12, maxFiles = 20000, maxDirs = 5000 } = {}) {
  const root = normalizePath(dirPath).replace(/\/$/, "");
  if (!root) return [];
  const files = new Set(), seen = new Set(), queue = [[root, 0]];
  while (queue.length && seen.size < maxDirs && files.size < maxFiles) {
    const [path, depth] = queue.shift();
    if (seen.has(path)) continue;
    seen.add(path);
    const result = await browse(source, path);
    if (!result) continue;
    for (const file of result.files ?? []) {
      const normalized = normalizePath(file);
      if (ICON_FILE_RE.test(normalized)) files.add(normalized);
      if (files.size >= maxFiles) break;
    }
    if (depth >= maxDepth) continue;
    for (const dir of result.dirs ?? []) {
      const normalized = normalizePath(dir).replace(/\/$/, "");
      if (normalized && !seen.has(normalized)) queue.push([normalized, depth + 1]);
    }
  }
  return [...files].sort((a, b) => a.localeCompare(b));
}

export async function scanIconDirectory(dirPath) {
  return scanIconDirectoryRecursive(dirPath, { source: "data" });
}

async function discoverModuleIconRoots(moduleId) {
  const moduleRoot = `modules/${moduleId}`;
  const roots = new Set();
  const top = await browse("data", moduleRoot);
  if (top) {
    for (const dirValue of top.dirs ?? []) {
      const dir = normalizePath(dirValue).replace(/\/$/, "");
      const name = dir.split("/").pop()?.toLowerCase();
      if (name === "icon" || name === "icons") roots.add(dir);
      if (!NESTED_ICON_CONTAINERS.has(name)) continue;
      const nested = await browse("data", dir);
      for (const childValue of nested?.dirs ?? []) {
        const child = normalizePath(childValue).replace(/\/$/, "");
        const childName = child.split("/").pop()?.toLowerCase();
        if (childName === "icon" || childName === "icons") roots.add(child);
      }
    }
  }
  for (const relative of SPECIAL_MODULE_ROOTS[moduleId] ?? []) {
    const candidate = `${moduleRoot}/${relative}`;
    if (await browse("data", candidate)) roots.add(candidate);
  }
  return [...roots];
}

async function buildModuleLocation(module) {
  const roots = await discoverModuleIconRoots(module.id);
  if (!roots.length) return null;
  const files = new Set();
  for (const root of roots) for (const file of await scanIconDirectoryRecursive(root, { source: "data", maxDepth: 10 })) files.add(file);
  if (!files.size) return null;
  return buildLocation(`module:${module.id}`, module.title ?? module.id, `modules/${module.id}`, false, [...files], "data");
}

async function mapLimit(values, limit, fn) {
  const result = new Array(values.length); let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, values.length) }, async () => {
    while (cursor < values.length) {
      const index = cursor++;
      result[index] = await fn(values[index], index);
    }
  });
  await Promise.all(workers);
  return result;
}

function userLocations() {
  const locations = [];
  try {
    const stored = game.user?.getFlag(DEFAULT_MODULE_ID, "iconLocations");
    if (Array.isArray(stored)) {
      for (const loc of stored) {
        if (!loc?.id || !loc?.path) continue;
        const paths = (loc.icons ?? []).map(icon => typeof icon === "string" ? icon : icon.path);
        locations.push(buildLocation(loc.id, loc.label || pathToLabel(loc.path), loc.path, true, paths, "data"));
      }
    }
  } catch (error) { console.warn(`[${DEFAULT_MODULE_ID}:ICON-CATALOG]`, error); }
  return locations;
}

function freezeCatalog(locations) {
  for (const loc of locations) {
    for (const icon of loc.icons) Object.freeze(icon);
    Object.freeze(loc.icons); Object.freeze(loc);
  }
  return Object.freeze({ locations: Object.freeze(locations) });
}

function fallbackCatalog() {
  return freezeCatalog([buildLocation("default", "Foundry Core Icons", "icons", false, DEFAULT_ICONS, "public"), ...userLocations()]);
}

async function buildAutoLocations() {
  const [coreFiles, systemFiles] = await Promise.all([
    scanIconDirectoryRecursive("icons", { source: "public", maxDepth: 12, maxFiles: 15000 }),
    scanIconDirectoryRecursive(`systems/${game.system?.id ?? "dnd5e"}/icons`, { source: "data", maxDepth: 12, maxFiles: 5000 }),
  ]);
  const locations = [];
  locations.push(buildLocation("default", "Foundry Core Icons", "icons", false, coreFiles.length ? coreFiles : DEFAULT_ICONS, "public"));
  if (systemFiles.length) locations.push(buildLocation(`system:${game.system.id}`, `${game.system.title ?? game.system.id} Icons`, `systems/${game.system.id}/icons`, false, systemFiles, "data"));
  const activeModules = Array.from(game.modules?.values?.() ?? []).filter(module => module?.active && module.id && !String(module.id).startsWith("xxxxxxxxx"));
  const moduleLocations = await mapLimit(activeModules, 6, buildModuleLocation);
  locations.push(...moduleLocations.filter(Boolean).sort((a, b) => a.label.localeCompare(b.label)));
  return locations;
}

export function getIconCatalog() {
  if (!catalogSingleton) catalogSingleton = fallbackCatalog();
  return catalogSingleton;
}

export async function hydrateIconCatalog() {
  if (hydrationPromise) return hydrationPromise;
  hydrationPromise = (async () => {
    if (!autoLocationsCache) autoLocationsCache = await buildAutoLocations();
    catalogSingleton = freezeCatalog([...autoLocationsCache.map(loc => ({ ...loc, icons: [...loc.icons] })), ...userLocations()]);
    return catalogSingleton;
  })().catch(error => {
    hydrationPromise = null;
    console.warn(`[${DEFAULT_MODULE_ID}:ICON-CATALOG] hydration failed:`, error);
    return getIconCatalog();
  });
  return hydrationPromise;
}

export function invalidateIconCatalog() {
  catalogSingleton = null;
  hydrationPromise = null;
}

export async function addUserLocation(location) {
  const current = game.user?.getFlag(DEFAULT_MODULE_ID, "iconLocations") ?? [];
  const idx = current.findIndex(loc => loc.id === location.id);
  if (idx >= 0) current[idx] = location; else current.push(location);
  await game.user?.setFlag(DEFAULT_MODULE_ID, "iconLocations", current);
  invalidateIconCatalog();
}

export async function removeUserLocation(locationId) {
  const current = game.user?.getFlag(DEFAULT_MODULE_ID, "iconLocations") ?? [];
  const filtered = current.filter(loc => loc.id !== locationId);
  if (filtered.length !== current.length) {
    await game.user?.setFlag(DEFAULT_MODULE_ID, "iconLocations", filtered);
    invalidateIconCatalog();
  }
}
