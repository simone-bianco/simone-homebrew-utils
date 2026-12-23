/** Animation Catalog — public facade. */

const DEFAULT_MODULE_ID = "simone-homebrew";

import { CATEGORY_DEFS } from "./animation-catalog-data.js";
import { sortEffects, freezeDeep } from "./animation-catalog-utils.js";
import {
  createUnifiedEffect,
  getCategoryTag,
  collectSequencerVisualEffects,
  collectDnd5eEffects,
} from "./animation-catalog-collectors.js";

let catalogSingleton = null;
let catalogSignature = null;

function currentDatabaseSignature() {
    const paths = globalThis.Sequencer?.Database?.publicFlattenedEntries;
    if (!Array.isArray(paths)) return "unavailable";
    return `${paths.length}|${paths[0] ?? ""}|${paths.at(-1) ?? ""}`;
}

export function invalidateAnimationCatalog() {
    catalogSingleton = null;
    catalogSignature = null;
}

export function getAnimationCatalog() {
    const signature = currentDatabaseSignature();
    if (catalogSingleton && signature === catalogSignature) return catalogSingleton;

    const usedIds = new Set();
    const allEffects = [
        ...collectSequencerVisualEffects(usedIds),
        ...collectDnd5eEffects(usedIds),
    ];

    const groupMap = new Map(CATEGORY_DEFS.map(def => [def.id, { id: def.id, label: def.label, effects: [] }]));
    for (const effect of allEffects) {
        const group = groupMap.get(effect._group);
        delete effect._group;
        if (group) group.effects.push(effect);
    }

    const categories = [];
    for (const def of CATEGORY_DEFS) {
        const group = groupMap.get(def.id);
        if (group?.effects.length) {
            group.effects = sortEffects(group.effects);
            categories.push(group);
        }
    }

    const totalEffects = categories.reduce((sum, category) => sum + category.effects.length, 0);
    const sourceCounts = Object.create(null);
    for (const effect of categories.flatMap(category => category.effects)) {
        sourceCounts[effect.libraryLabel ?? effect.source] = (sourceCounts[effect.libraryLabel ?? effect.source] ?? 0) + 1;
    }
    console.log(`[${DEFAULT_MODULE_ID}:CATALOG] Built complete visual catalog: ${categories.length} categories, ${totalEffects} effects`, sourceCounts);

    catalogSignature = signature;
    catalogSingleton = freezeDeep({ categories, signature, totalEffects, sourceCounts });
    return catalogSingleton;
}

export { createUnifiedEffect, getCategoryTag } from "./animation-catalog-collectors.js";
