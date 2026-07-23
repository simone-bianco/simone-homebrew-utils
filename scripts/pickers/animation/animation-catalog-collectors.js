/**
 * Animation Catalog — effect collectors (JB2A, Eskie, dnd5e) + factory.
 */

import {
  CATEGORY_DEFS,
  JB2A_GROUP_MAP,
  ESKIE_GROUP_MAP,
  DND5E_AURA_PRESETS,
} from "./animation-catalog-data.js";
import {
  createUniqueId,
  makeEffectId,
  makeLabelFromPath,
  slugify,
  getNestedValue,
  isWebm,
  warnSkip,
} from "./animation-catalog-utils.js";
import {
  resolvePresetPath,
  collectNestedMediaLeaves,
  collectSequencerLeaves,
} from "./animation-catalog-resolver.js";

// ── Effect Factory ─────────────────────────────────────────────────────────

export function createUnifiedEffect({ id, label, jb2aPath, filePath, previewUrl, source, groupId, tag }) {
    return {
        id,
        label,
        jb2aPath: jb2aPath ?? null,
        filePath,
        previewUrl,
        tags: ["aura", tag],
        mode: "aefx",
        source,
        _group: groupId,
    };
}

export function getCategoryTag(groupId) {
    const def = CATEGORY_DEFS.find(d => d.id === groupId);
    return def?.tag ?? "token";
}

// ── dnd5e preset classifier ────────────────────────────────────────────────

export function classifyDnd5ePreset(preset) {
    const text = preset.label.toLowerCase();
    if (/(bless|blessed|bane|blur|invulnerability|primordial ward|expeditious retreat)/.test(text)) return "token-glows";
    if (/(antilife shell|antimagic field)/.test(text)) return "wards-shields";
    if (/(conjure woodland beings|conjure minor elementals)/.test(text)) return "nature-particles";
    return "aura-rings";
}

// ── JB2A Collector ─────────────────────────────────────────────────────────

export function collectJb2aEffects(usedIds) {
    const patreonDatabase = globalThis.game?.modules?.get("jb2a_patreon")?.api?.patreonDatabase;
    if (!patreonDatabase) {
        warnSkip("jb2a_patreon", "JB2A Patreon database unavailable");
        return [];
    }

    const effects = [];

    for (const [pathKey, groupId] of Object.entries(JB2A_GROUP_MAP)) {
        const path = pathKey === "template_circle" ? ["template_circle", "aura"] : [pathKey];
        const node = getNestedValue(patreonDatabase, path);
        if (!node) continue;

        collectNestedMediaLeaves(node, path, (leafPath, filePath) => {
            effects.push(createUnifiedEffect({
                id: createUniqueId(makeEffectId(groupId, leafPath), usedIds),
                label: makeLabelFromPath(leafPath, path.length),
                jb2aPath: `jb2a.${leafPath.join(".")}`,
                filePath,
                previewUrl: filePath,
                source: "jb2a_patreon",
                groupId,
                tag: getCategoryTag(groupId),
            }));
        });
    }

    return effects;
}

// ── Eskie Collector ────────────────────────────────────────────────────────

export function collectEskieEffects(usedIds) {
    const sequencerDatabase = globalThis.Sequencer?.Database;
    if (!sequencerDatabase?.entries) {
        warnSkip("eskie-effects", "Sequencer Database unavailable");
        return [];
    }

    let eskieEntries = sequencerDatabase.entries.eskie;
    if (!eskieEntries) {
        const key = Object.keys(sequencerDatabase.entries).find(k => k === "eskie" || k.toLowerCase().includes("eskie"));
        if (key) eskieEntries = sequencerDatabase.entries[key];
    }
    if (!eskieEntries) {
        warnSkip("eskie-effects", "eskie module not found in Sequencer Database entries");
        return [];
    }

    const isArray = Array.isArray(eskieEntries);
    const effects = [];

    for (const [eskieCategory, groupId] of Object.entries(ESKIE_GROUP_MAP)) {
        const dbPathPrefix = `eskie.${eskieCategory}`;
        const shortPrefix = eskieCategory;
        let found = 0;

        if (isArray) {
            for (const entry of eskieEntries) {
                const dbPath = entry?.dbPath;
                if (!dbPath || (!dbPath.startsWith(dbPathPrefix + ".") && !dbPath.startsWith(shortPrefix + "."))) continue;
                const file = entry?.file;
                if (!file || typeof file !== "string" || !isWebm(file)) continue;
                found++;

                const pathSegments = dbPath.split(".");
                const labelSegments = pathSegments.slice(dbPathPrefix.split(".").length);

                effects.push(createUnifiedEffect({
                    id: createUniqueId(makeEffectId(groupId, labelSegments), usedIds),
                    label: makeLabelFromPath(labelSegments, 0) || labelSegments.join(" "),
                    filePath: file,
                    previewUrl: file,
                    source: "eskie-effects",
                    groupId,
                    tag: getCategoryTag(groupId),
                }));
            }
        }

        if (found === 0) {
            const rawNode = !isArray
                ? getNestedValue(eskieEntries, [eskieCategory])
                : eskieEntries[eskieCategory];
            if (rawNode && typeof rawNode === "object" && !Array.isArray(rawNode)) {
                collectSequencerLeaves(rawNode, ["eskie", eskieCategory], (leafPath, filePath) => {
                    found++;
                    effects.push(createUnifiedEffect({
                        id: createUniqueId(makeEffectId(groupId, leafPath), usedIds),
                        label: makeLabelFromPath(leafPath, 1),
                        filePath,
                        previewUrl: filePath,
                        source: "eskie-effects",
                        groupId,
                        tag: getCategoryTag(groupId),
                    }));
                });
            }
        }

    }

    return effects;
}

// ── dnd5e Collector ────────────────────────────────────────────────────────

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
            jb2aPath: resolved.jb2aPath,
            filePath,
            previewUrl,
            source: "dnd5e-animations",
            groupId,
            tag: getCategoryTag(groupId),
        }));
    }

    return effects;
}
