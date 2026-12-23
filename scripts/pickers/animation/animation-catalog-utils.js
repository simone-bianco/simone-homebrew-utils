/**
 * Animation Catalog — pure utilities (no catalog-specific imports).
 */

const DEFAULT_MODULE_ID = "simone-homebrew";
const semanticSearch = new WeakMap();
const searchOrigins = new WeakMap();
export function catalogViewEntry(effect, fields) {
    const copy = { ...effect, ...fields };
    searchOrigins.set(copy, searchOrigins.get(effect) ?? effect);
    return copy;
}

export function sortEffects(effects) {
    return [...effects].sort((a, b) => a.label.localeCompare(b.label) || String(a.filePath).localeCompare(String(b.filePath)));
}

export function makeEffectId(categoryId, leafPath) {
    const scoped = leafPath.slice(Math.max(0, leafPath.length - 6));
    return slugify(`${categoryId}-${scoped.join("-")}`);
}

export function makeLabelFromPath(path, skipCount = 0) {
    const parts = path.slice(skipCount);
    if (!parts.length) return "Effect";
    return parts.map(prettifySegment).join(" — ");
}

export function prettifySegment(value) {
    return String(value ?? "")
        .replace(/[_-]+/g, " ")
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/([A-Za-z])(\d)/g, "$1 $2")
        .replace(/(\d)([A-Za-z])/g, "$1 $2")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/\b\w/g, match => match.toUpperCase())
        .replace(/\b(\d+)\s+(St|Nd|Rd|Th)\b/g, (_m, n, suffix) => `${n}${suffix.toLowerCase()}`);
}

function decodePath(value) {
    try { return decodeURIComponent(String(value ?? "")); }
    catch { return String(value ?? ""); }
}

export function mediaBasename(filePath) {
    const clean = decodePath(filePath).split(/[?#]/, 1)[0];
    return clean.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, "") ?? "";
}

export function makeDatabasePathLabel(databasePath) {
    const parts = String(databasePath ?? "").split(".").filter(Boolean).slice(1);
    return parts.map(prettifySegment).join(" › ");
}

export function makeLibraryPathLabel(filePath, databasePath = "") {
    const parts = decodePath(filePath).split(/[\\/]/).filter(Boolean);
    const libraryIndex = parts.findIndex(part => part.toLowerCase() === "library");
    const folders = (libraryIndex >= 0 ? parts.slice(libraryIndex + 1, -1) : parts.slice(-4, -1))
        .map(prettifySegment).filter(Boolean);
    return folders.length ? folders.join(" / ") : makeDatabasePathLabel(databasePath);
}

export function makeFriendlyMediaLabel(filePath, databasePath = "") {
    let base = prettifySegment(mediaBasename(filePath))
        .replace(/\b\d{2,4}\s*[x×]\s*\d{2,4}\b/gi, "")
        .replace(/\s+/g, " ").trim();
    if (!base) base = makeDatabasePathLabel(databasePath) || "Effect";
    const familyRaw = String(databasePath ?? "").split(".").filter(Boolean)[1] ?? "";
    const family = prettifySegment(familyRaw);
    if (!family) return base;
    const compactBase = normalizeToken(base);
    const compactFamily = normalizeToken(family);
    return compactFamily && !compactBase.includes(compactFamily) ? `${family} — ${base}` : base;
}

function flattenSearchValues(value, out) {
    if (value == null) return;
    if (Array.isArray(value) || value instanceof Set) {
        for (const entry of value) flattenSearchValues(entry, out);
        return;
    }
    if (typeof value === "object") {
        for (const entry of Object.values(value)) flattenSearchValues(entry, out);
        return;
    }
    out.push(String(value));
}

export function normalizeSearchText(value) {
    return String(value ?? "")
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .replace(/([A-Za-z])(\d)/g, "$1 $2")
        .replace(/(\d)([A-Za-z])/g, "$1 $2")
        .toLowerCase()
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, " ")
        .replace(/\s+/g, " ").trim();
}

export function buildSearchText(values) {
    const flattened = [];
    flattenSearchValues(values, flattened);
    const normalized = normalizeSearchText(flattened.join(" ").replace(/\.(webm|mp4|webp|png|jpg|gif)(?=[\s?#]|$)/gi, ""));
    return `${normalized} ${normalized.replace(/\s+/g, "")}`.trim();
}

export function matchesEffectSearch(effect, query) {
    effect = searchOrigins.get(effect) ?? effect;
    const pathQuery = String(query ?? "").trim().toLowerCase();
    if (pathQuery.startsWith("jb2a.")) {
        const paths = [effect?.databasePath, ...(Array.isArray(effect?.databasePaths) ? effect.databasePaths : [effect?.databasePaths]), effect?.jb2aPath].filter(value => typeof value === "string");
        return paths.some(path => path.toLowerCase() === pathQuery || path.toLowerCase().startsWith(`${pathQuery}.`));
    }
    const normalized = normalizeSearchText(query);
    if (!normalized) return true;
    const haystack = semanticSearch.get(effect) ?? buildSearchText([
        effect?.label, effect?.aliases, effect?.databasePaths, effect?.databasePath,
        effect?.filePath, effect?.pathLabel, effect?.libraryLabel, effect?.source, effect?.tags,
    ]);
    if (effect && typeof effect === "object") semanticSearch.set(effect, haystack);
    const tokens = normalized.split(" ").filter(Boolean);
    return tokens.every(token => haystack.includes(token)) || haystack.includes(normalized.replace(/\s+/g, ""));
}

export function tokenizeLabel(label) {
    return normalizeSearchText(label)
        .replace(/^concentrating\s+/, "")
        .split(/\s+/)
        .map(normalizeToken)
        .filter(token => token && token.length > 2);
}

export function normalizeToken(value) {
    return String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export function slugify(value) {
    return String(value ?? "").toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .replace(/-{2,}/g, "-");
}

export function createUniqueId(baseId, usedIds) {
    const seed = baseId || "effect";
    if (!usedIds.has(seed)) { usedIds.add(seed); return seed; }
    let suffix = 2;
    let candidate = `${seed}-${suffix}`;
    while (usedIds.has(candidate)) { suffix += 1; candidate = `${seed}-${suffix}`; }
    usedIds.add(candidate);
    return candidate;
}

export function getNestedValue(root, path) {
    let current = root;
    for (const key of path) {
        if (!current || typeof current !== "object") return null;
        current = current[key];
    }
    return current ?? null;
}

export function isVisualMedia(value) {
    return typeof value === "string" && /\.(webm|mp4|m4v)(?:[?#].*)?$/i.test(value);
}

export function isWebm(value) {
    return typeof value === "string" && /\.webm(?:[?#].*)?$/i.test(value);
}

export function warnSkip(source, reason) {
    console.warn(`[${DEFAULT_MODULE_ID}:ANIMATION-CATALOG] Skipping ${source}: ${reason}`);
}

export function freezeDeep(value) {
    if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
    if (Array.isArray(value)) {
        for (const entry of value) freezeDeep(entry);
        return Object.freeze(value);
    }
    for (const entry of Object.values(value)) freezeDeep(entry);
    return Object.freeze(value);
}
