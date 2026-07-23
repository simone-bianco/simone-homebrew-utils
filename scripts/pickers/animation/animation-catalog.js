/**
 * Animation Catalog — public facade.
 *
 * Delegates to:
 *   animation-catalog-data.js       — static config tables (CATEGORY_DEFS, JB2A_GROUP_MAP, etc.)
 *   animation-catalog-utils.js      — sortEffects, makeLabelFromPath, slugify, freezeDeep, etc.
 *   animation-catalog-resolver.js   — dnd5e preset path resolution, tree traversal
 *   animation-catalog-collectors.js — JB2A/Eskie/dnd5e collectors + effect factory
 */

const DEFAULT_MODULE_ID = "simone-homebrew";

import { CATEGORY_DEFS } from "./animation-catalog-data.js";
import { sortEffects, freezeDeep } from "./animation-catalog-utils.js";
import {
  createUnifiedEffect,
  getCategoryTag,
  collectJb2aEffects,
  collectEskieEffects,
  collectDnd5eEffects,
} from "./animation-catalog-collectors.js";

let catalogSingleton = null;

export function getAnimationCatalog() {
    if (catalogSingleton) return catalogSingleton;

    const usedIds = new Set();
    const allEffects = [];

    allEffects.push(...collectJb2aEffects(usedIds));
    allEffects.push(...collectEskieEffects(usedIds));
    allEffects.push(...collectDnd5eEffects(usedIds));

    const groupMap = new Map();
    for (const def of CATEGORY_DEFS) {
        groupMap.set(def.id, { id: def.id, label: def.label, effects: [] });
    }

    for (const effect of allEffects) {
        const groupId = effect._group;
        delete effect._group;
        const group = groupMap.get(groupId);
        if (group) group.effects.push(effect);
    }

    const categories = [];
    for (const def of CATEGORY_DEFS) {
        const group = groupMap.get(def.id);
        if (group && group.effects.length > 0) {
            group.effects = sortEffects(group.effects);
            categories.push(group);
        }
    }

    const totalEffects = categories.reduce((sum, c) => sum + c.effects.length, 0);
    console.log(`[${DEFAULT_MODULE_ID}:CATALOG] Built catalog: ${categories.length} categories, ${totalEffects} effects`,
        categories.map(c => `${c.id}(${c.effects.length})`));

    catalogSingleton = freezeDeep({ categories });
    return catalogSingleton;
}

export { createUnifiedEffect, getCategoryTag } from "./animation-catalog-collectors.js";
