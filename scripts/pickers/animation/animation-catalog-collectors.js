/**
 * Animation Catalog — complete Sequencer visual collector + curated dnd5e presets.
 */

import {
  CATEGORY_DEFS,
  JB2A_GROUP_MAP,
  ESKIE_GROUP_MAP,
  DND5E_AURA_PRESETS,
} from "./animation-catalog-data.js";
import {
  buildSearchText,
  createUniqueId,
  isVisualMedia,
  makeDatabasePathLabel,
  makeEffectId,
  makeFriendlyMediaLabel,
  makeLabelFromPath,
  makeLibraryPathLabel,
  mediaBasename,
  prettifySegment,
  slugify,
  warnSkip,
} from "./animation-catalog-utils.js";
import { resolvePresetPath } from "./animation-catalog-resolver.js";

export function createUnifiedEffect({
  id, label, aliases = [], jb2aPath, databasePath, databasePaths = [], filePath,
  previewUrl, source, libraryLabel, pathLabel, groupId, tag,
}) {
    const cleanAliases = [...new Set(aliases.filter(Boolean).map(String))].filter(alias => alias !== label);
    const cleanDatabasePaths = [...new Set(databasePaths.filter(Boolean).map(String))];
    const tags = [...new Set(["aura", tag, libraryLabel].filter(Boolean))];
    return {
        id,
        label,
        aliases: cleanAliases,
        jb2aPath: jb2aPath ?? null,
        databasePath: databasePath ?? null,
        databasePaths: cleanDatabasePaths,
        filePath,
        previewUrl,
        pathLabel: pathLabel ?? "",
        libraryLabel: libraryLabel ?? source,
        searchText: buildSearchText([
            label, cleanAliases, cleanDatabasePaths, databasePath, filePath,
            pathLabel, libraryLabel, source, tags,
        ]),
        tags,
        mode: "aefx",
        source,
        _group: groupId,
    };
}

export function getCategoryTag(groupId) {
    const def = CATEGORY_DEFS.find(d => d.id === groupId);
    return def?.tag ?? "token";
}

export function classifyDnd5ePreset(preset) {
    const text = preset.label.toLowerCase();
    if (/(bless|blessed|bane|blur|invulnerability|primordial ward|expeditious retreat)/.test(text)) return "token-glows";
    if (/(antilife shell|antimagic field)/.test(text)) return "wards-shields";
    if (/(conjure woodland beings|conjure minor elementals)/.test(text)) return "nature-particles";
    return "aura-rings";
}

export function classifySequencerEffect(databasePath, filePath) {
    const segments = String(databasePath ?? "").split(".").filter(Boolean);
    const root = segments[0]?.toLowerCase();
    const family = segments[1]?.toLowerCase();
    if (root === "jb2a" && JB2A_GROUP_MAP[family]) return JB2A_GROUP_MAP[family];
    if (root === "eskie" && ESKIE_GROUP_MAP[family]) return ESKIE_GROUP_MAP[family];

    const text = `${databasePath ?? ""} ${filePath ?? ""}`.toLowerCase();
    if (/(shield|ward|barrier|armor|armour|token[_ .-]?border|energy[_ .-]?field)/.test(text)) return "wards-shields";
    if (/(marker|overlay|crosshair|symbol|icon|token[_ .-]?stage|drop[_ .-]?shadow|texture[_ .-]?mask)/.test(text)) return "markers-overlays";
    if (/(leaf|leaves|plant|vine|tree|nature|butterfl|fair|feather|firefl|particle|sparkle|star|wing)/.test(text)) return "nature-particles";
    if (/(aura|ring|circle|sphere|zone|template|wall|fog|darkness|moonbeam|entangle|web|tentacle|grease)/.test(text)) return "aura-rings";
    if (/(fire|flame|burn|lava|lightning|electric|thunder|ice|cold|frost|acid|poison|water|earth|wind|energy)/.test(text)) return "elemental";
    if (/(attack|weapon|sword|axe|hammer|slash|slice|stab|impact|projectile|arrow|bolt|beam|breath|explosion|damage|wound)/.test(text)) return "combat";
    if (/(buff|bless|heal|cure|condition|shimmer|on[_ .-]?token|inspiration)/.test(text)) return "token-glows";
    return "environment-misc";
}

function collectVisualFiles(value, out) {
    if (typeof value === "string") {
        if (isVisualMedia(value)) out.add(value);
        return;
    }
    if (Array.isArray(value)) {
        for (const entry of value) collectVisualFiles(entry, out);
        return;
    }
    if (!value || typeof value !== "object") return;
    if (Object.hasOwn(value, "file")) {
        collectVisualFiles(value.file, out);
        return;
    }
    for (const entry of Object.values(value)) collectVisualFiles(entry, out);
}

function moduleIdFromFile(filePath) {
    const match = String(filePath ?? "").match(/(?:^|[\\/])modules[\\/]([^\\/]+)[\\/]/i);
    return match?.[1] ?? null;
}

function moduleForId(moduleId) {
    if (!moduleId) return null;
    const modules = globalThis.game?.modules;
    const direct = modules?.get?.(moduleId);
    if (direct) return direct;
    return Array.from(modules?.values?.() ?? []).find(module => module?.id?.toLowerCase?.() === moduleId.toLowerCase()) ?? null;
}

function libraryLabelFor(filePath, databaseRoot) {
    const moduleId = moduleIdFromFile(filePath);
    if (/^jb2a_patreon$/i.test(moduleId ?? "")) return "JB2A Patreon";
    if (/^jb2a_dnd5e$/i.test(moduleId ?? "")) return "JB2A Free";
    if (/eskie/i.test(moduleId ?? "") || databaseRoot === "eskie") return "Eskie";
    const title = moduleForId(moduleId)?.title;
    return title || prettifySegment(moduleId || databaseRoot || "Library");
}

/**
 * Index every visual media file exposed through public Sequencer database paths.
 * Multi-file entries become one card per concrete media file; duplicate aliases of the same file
 * collapse into one card and remain searchable through databasePaths/aliases.
 */
export function collectSequencerVisualEffects(usedIds, { roots = null } = {}) {
    const database = globalThis.Sequencer?.Database;
    const paths = database?.publicFlattenedEntries;
    if (!Array.isArray(paths)) {
        warnSkip("sequencer", "public Sequencer database paths unavailable");
        return [];
    }

    const allowedRoots = Array.isArray(roots) ? new Set(roots.map(root => String(root).toLowerCase())) : null;
    const byFile = new Map();
    for (const databasePath of paths) {
        if (typeof databasePath !== "string") continue;
        const root = databasePath.split(".")[0]?.toLowerCase();
        if (allowedRoots && !allowedRoots.has(root)) continue;
        let entry;
        try { entry = database.getEntry(databasePath, { softFail: true }); }
        catch { continue; }
        const files = new Set();
        collectVisualFiles(entry, files);
        if (!files.size) continue;
        for (const filePath of files) {
            let record = byFile.get(filePath);
            if (!record) {
                record = { filePath, paths: [] };
                byFile.set(filePath, record);
            }
            record.paths.push({ databasePath, singleFile: files.size === 1 });
        }
    }

    const effects = [];
    const records = [...byFile.values()].sort((a, b) => a.filePath.localeCompare(b.filePath));
    for (const record of records) {
        const pathInfos = [...record.paths].sort((a, b) =>
            Number(b.singleFile) - Number(a.singleFile)
            || a.databasePath.length - b.databasePath.length
            || a.databasePath.localeCompare(b.databasePath));
        const canonical = pathInfos[0];
        const databasePaths = [...new Set(pathInfos.map(info => info.databasePath))];
        const segments = canonical.databasePath.split(".").filter(Boolean).slice(1);
        const root = canonical.databasePath.split(".")[0]?.toLowerCase();
        const groupId = classifySequencerEffect(canonical.databasePath, record.filePath);
        const libraryLabel = libraryLabelFor(record.filePath, root);
        const label = makeFriendlyMediaLabel(record.filePath, canonical.databasePath);
        const pathLabel = makeLibraryPathLabel(record.filePath, canonical.databasePath);
        const aliases = [mediaBasename(record.filePath)];
        for (const path of databasePaths) {
            const pathSegments = path.split(".").filter(Boolean).slice(1);
            aliases.push(path, makeDatabasePathLabel(path), makeLabelFromPath(pathSegments, 1));
        }
        const idSegments = canonical.singleFile ? segments : [...segments, mediaBasename(record.filePath)];
        effects.push(createUnifiedEffect({
            id: createUniqueId(makeEffectId(groupId, idSegments), usedIds),
            label,
            aliases,
            jb2aPath: root === "jb2a" && canonical.singleFile ? canonical.databasePath : null,
            databasePath: canonical.databasePath,
            databasePaths,
            filePath: record.filePath,
            previewUrl: record.filePath,
            source: moduleIdFromFile(record.filePath) || root || "sequencer",
            libraryLabel,
            pathLabel,
            groupId,
            tag: getCategoryTag(groupId),
        }));
    }
    return effects;
}

// Backward-compatible collector exports used by older callers/tests.
export function collectJb2aEffects(usedIds) {
    return collectSequencerVisualEffects(usedIds, { roots: ["jb2a"] });
}

export function collectEskieEffects(usedIds) {
    return collectSequencerVisualEffects(usedIds, { roots: ["eskie"] });
}

export function collectDnd5eEffects(usedIds) {
    const effects = [];
    for (const preset of DND5E_AURA_PRESETS) {
        const resolved = resolvePresetPath(preset);
        const filePath = resolved.filePath ?? resolved.jb2aPath ?? preset.customPath ?? "";
        const previewUrl = resolved.previewUrl ?? filePath;
        const groupId = classifyDnd5ePreset(preset);
        effects.push(createUnifiedEffect({
            id: createUniqueId(slugify(preset.label), usedIds),
            label: preset.label,
            aliases: [resolved.jb2aPath, filePath, makeFriendlyMediaLabel(filePath, resolved.jb2aPath)],
            jb2aPath: resolved.jb2aPath,
            databasePath: resolved.jb2aPath,
            databasePaths: resolved.jb2aPath ? [resolved.jb2aPath] : [],
            filePath,
            previewUrl,
            source: "dnd5e-animations",
            libraryLabel: "dnd5e Animations",
            pathLabel: "dnd5e preset",
            groupId,
            tag: getCategoryTag(groupId),
        }));
    }
    return effects;
}
