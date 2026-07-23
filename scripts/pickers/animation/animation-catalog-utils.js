/**
 * Animation Catalog — pure utilities (no catalog-specific imports).
 */

const DEFAULT_MODULE_ID = "simone-homebrew";

export function sortEffects(effects) {
    return [...effects].sort((a, b) => a.label.localeCompare(b.label));
}

export function makeEffectId(categoryId, leafPath) {
    const scoped = leafPath.slice(Math.max(0, leafPath.length - 5));
    return slugify(`${categoryId}-${scoped.join("-")}`);
}

export function makeLabelFromPath(path, skipCount = 0) {
    const parts = path.slice(skipCount);
    if (!parts.length) return "Effect";
    return parts.map(prettifySegment).join(" — ");
}

export function prettifySegment(value) {
    return String(value)
        .replace(/_/g, " ")
        .replace(/\b([a-z])(\d{2,})\b/gi, "$1 $2")
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .replace(/\b\w/g, (match) => match.toUpperCase());
}

export function tokenizeLabel(label) {
    return label.toLowerCase()
        .replace(/^concentrating:\s*/, "")
        .split(/[^a-z0-9]+/)
        .map(normalizeToken)
        .filter((token) => token && token.length > 2);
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

export function isWebm(value) {
    return typeof value === "string" && value.toLowerCase().endsWith(".webm");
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
