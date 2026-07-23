/**
 * Animation Catalog — dnd5e preset path resolution and tree traversal.
 */

import { DND5E_DB_PATH_OVERRIDES } from "./animation-catalog-data.js";
import { normalizeToken, tokenizeLabel, isWebm } from "./animation-catalog-utils.js";

// ── dnd5e Path Resolution ──────────────────────────────────────────────────

export function resolvePresetPath(preset) {
    if (preset.customPath) {
        const filePath = resolveSequencerFilePath(preset.customPath);
        return {
            jb2aPath: preset.customPath.startsWith("jb2a.") ? preset.customPath : null,
            filePath,
            previewUrl: filePath ?? preset.customPath,
        };
    }

    const override = DND5E_DB_PATH_OVERRIDES[preset.label];
    if (override) {
        const filePath = resolveSequencerFilePath(override);
        return { jb2aPath: override, filePath, previewUrl: filePath ?? override };
    }

    const guessedDbPath = findBestJb2aPathForPreset(preset);
    const filePath = guessedDbPath ? resolveSequencerFilePath(guessedDbPath) : null;
    return { jb2aPath: guessedDbPath, filePath, previewUrl: filePath ?? guessedDbPath ?? "" };
}

export function findBestJb2aPathForPreset(preset) {
    const entries = globalThis.Sequencer?.Database?.publicFlattenedEntries;
    if (!Array.isArray(entries) || !entries.length) return null;

    const rootHints = getPresetRootHints(preset);
    const desiredTokens = [preset.animation, preset.variant, preset.color]
        .map(normalizeToken)
        .filter(Boolean);
    const labelTokens = tokenizeLabel(preset.label);

    let bestMatch = null;
    let bestScore = -1;

    for (const entry of entries) {
        if (!entry.startsWith("jb2a.")) continue;
        const normalizedEntry = normalizeToken(entry);
        let score = 0;

        for (const hint of rootHints) {
            if (normalizedEntry.includes(normalizeToken(hint))) score += 40;
        }
        for (const token of desiredTokens) {
            if (normalizedEntry.includes(token)) score += 15;
        }
        for (const token of labelTokens) {
            if (normalizedEntry.includes(token)) score += 6;
        }
        if (preset.activeEffectType === "aura" && normalizedEntry.includes("ring")) score += 10;
        if (preset.activeEffectType === "ontoken" && /(token|shield|border|ward)/.test(normalizedEntry)) score += 10;

        if (score > bestScore) {
            bestScore = score;
            bestMatch = entry;
        }
    }

    return bestScore >= 30 ? bestMatch : null;
}

function getPresetRootHints(preset) {
    const text = preset.label.toLowerCase();
    if (text.includes("spirit guardians")) return ["spirit_guardians"];
    if (text.includes("holy aura")) return ["holy_aura", "divine_smite"];
    if (text.includes("detect magic") || text.includes("detect poison") || text.includes("detect evil")) return ["detect_magic"];
    if (text.includes("bless") || text.includes("bain") || text.includes("bane")) return ["bless"];
    if (text.includes("antilife shell")) return ["antilife_shell"];
    if (text.includes("antimagic field") || text.includes("pass without trace")) return ["darkness"];
    if (text.includes("blur")) return ["whirl"];
    if (text.includes("conjure minor elementals")) return ["energy_strands"];
    if (text.includes("conjure woodland beings")) return ["fairies"];
    if (text.includes("crusader's mantle")) return ["template_circle", "aura"];
    if (text.includes("expeditious retreat")) return ["wind_stream"];
    if (text.includes("invulnerability")) return ["tokenborder", "magicsign", "abjuration"];
    if (text.includes("primordial ward")) return ["shield", "shield_themed", "ward"];
    return [preset.animation];
}

export function resolveSequencerFilePath(dbPath) {
    if (!dbPath || typeof dbPath !== "string") return null;
    try {
        const database = globalThis.Sequencer?.Database;
        if (!database?.entryExists?.(dbPath)) return null;
        const entry = database.getEntry(dbPath, { softFail: true });
        return getFilePathFromEntry(entry);
    } catch (_err) {
        return null;
    }
}

function getFilePathFromEntry(entry) {
    if (!entry) return null;
    if (typeof entry === "string") return isWebm(entry) ? entry : null;
    if (Array.isArray(entry)) {
        for (const value of entry) {
            const filePath = getFilePathFromEntry(value);
            if (filePath) return filePath;
        }
        return null;
    }
    if (typeof entry?.file === "string") return isWebm(entry.file) ? entry.file : null;
    if (entry?.file && typeof entry.file === "object") {
        for (const value of Object.values(entry.file)) {
            if (typeof value === "string" && isWebm(value)) return value;
        }
    }
    return null;
}

// ── Tree Traversal ─────────────────────────────────────────────────────────

export function collectNestedMediaLeaves(node, path, onLeaf) {
    if (typeof node === "string") {
        if (isWebm(node)) onLeaf(path, node);
        return;
    }
    if (!node || typeof node !== "object") return;
    for (const [key, value] of Object.entries(node)) {
        if (key.startsWith("_")) continue;
        collectNestedMediaLeaves(value, [...path, key], onLeaf);
    }
}

export function collectSequencerLeaves(node, path, onLeaf) {
    if (!node) return;
    if (typeof node === "string") {
        if (isWebm(node)) onLeaf(path, node);
        return;
    }
    if (typeof node?.file === "string") {
        if (isWebm(node.file)) onLeaf(path, node.file);
        return;
    }
    if (typeof node?.file === "object" && node.file) {
        for (const [key, value] of Object.entries(node.file)) {
            if (typeof value === "string" && isWebm(value)) onLeaf([...path, key], value);
        }
        return;
    }
    if (typeof node !== "object") return;
    for (const [key, value] of Object.entries(node)) {
        if (key.startsWith("_")) continue;
        collectSequencerLeaves(value, [...path, key], onLeaf);
    }
}
