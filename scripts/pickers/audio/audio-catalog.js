/**
 * Audio Catalog — public facade.
 *
 * Delegates to:
 *   audio-catalog-data.js     — static sound lists and configuration tables
 *   audio-catalog-utils.js    — path normalization, label/id/category builders
 *   audio-catalog-metadata.js — tag derivation and aura-use classification
 *   audio-catalog-scanner.js  — recursive FilePicker scanning
 */

const MODULE_ID = "simone-homebrew";
const LEGACY_MODULE_ID = "simone-aura-forge";

import { DEFAULT_SOUNDS } from "./audio-catalog-data.js";
import { pathToLabel, buildSound, buildLocation } from "./audio-catalog-utils.js";
import { deriveAudioMetadata } from "./audio-catalog-metadata.js";
import { scanAudioDirectoryRecursive } from "./audio-catalog-scanner.js";

export { deriveAudioMetadata } from "./audio-catalog-metadata.js";
export { scanAudioDirectory, scanAudioDirectoryRecursive } from "./audio-catalog-scanner.js";

let catalogSingleton = null;
let autoLocations = null;
let hydrationPromise = null;

function isModulePresent(moduleId) {
  try {
    return game.modules?.get(moduleId) != null;
  } catch { return false; }
}

function getUserAudioLocations() {
  try {
    const current = game.user?.getFlag(MODULE_ID, "audioLocations");
    if (Array.isArray(current)) return current.map(location => ({ ...location }));
  } catch (error) { console.warn(`[${MODULE_ID}:AUDIO-CATALOG]`, error); }

  // Backward compatibility: read the old raw flag even when Aura Forge is inactive, which avoids
  // Foundry's active-module scope validation. The next add/remove writes the merged data to Homebrew.
  const legacyRaw = game.user?.flags?.[LEGACY_MODULE_ID]?.audioLocations;
  if (Array.isArray(legacyRaw)) return legacyRaw.map(location => ({ ...location }));
  try {
    if (game.modules?.get(LEGACY_MODULE_ID)?.active) {
      const legacy = game.user?.getFlag(LEGACY_MODULE_ID, "audioLocations");
      if (Array.isArray(legacy)) return legacy.map(location => ({ ...location }));
    }
  } catch (error) { console.warn(`[${MODULE_ID}:AUDIO-CATALOG] legacy`, error); }
  return [];
}

async function buildPsfxLocation() {
  const basePath = "forge-sounds/psfx";
  const files = await scanAudioDirectoryRecursive(basePath, {
    maxDepth: 5,
    maxFiles: 2500,
    maxDirs: 400,
  });
  if (files.length === 0) return null;
  const sounds = files.map(f => ({
    path: f,
    ...deriveAudioMetadata(f, "psfx", "PSFX"),
  }));
  return buildLocation("psfx", "PSFX", basePath, false, sounds);
}

async function buildMagicSpellLocation() {
  const basePath = 'sounds/magic-spell';
  const files = await scanAudioDirectoryRecursive(basePath, {maxDepth:2,maxFiles:1000,maxDirs:20});
  const unique = [...new Set(files)].filter(path=>/^sounds\/magic-spell\/(acid|dark|earth|fire|holy|ice|lightning|water|wind)\/[a-z0-9_.-]+\.ogg$/i.test(path));
  if (!unique.length) return null;
  return buildLocation('magic-spell','Magic Spell — Leonardo Calvo',basePath,false,
    unique.sort().map(path=>({path,...deriveAudioMetadata(path,'magic-spell','Magic Spell — Leonardo Calvo')})));
}

async function buildSoundFxLibraryLocation() {
  const basePath = "modules/soundfxlibrary";
  const files = await scanAudioDirectoryRecursive(basePath, {
    maxDepth: 4,
    maxFiles: 2000,
    maxDirs: 200,
  });
  if (files.length === 0) return null;
  const sounds = files.map(f => ({
    path: f,
    ...deriveAudioMetadata(f, "soundfxlibrary", "SoundFx Library"),
  }));
  return buildLocation("soundfxlibrary", "SoundFx Library", basePath, false, sounds);
}

async function buildDnd5eAnimationsLocation() {
  const basePath = "modules/dnd5e-animations/assets/sounds";
  const files = await scanAudioDirectoryRecursive(basePath, {
    maxDepth: 6,
    maxFiles: 1000,
    maxDirs: 200,
  });
  if (files.length === 0) return null;
  const sounds = files.map(f => ({
    path: f,
    ...deriveAudioMetadata(f, "dnd5e-animations", "D&D 5e Animations"),
  }));
  return buildLocation("dnd5e-animations", "D&D 5e Animations", basePath, false, sounds);
}

export function getAudioCatalog() {
  if (catalogSingleton) return catalogSingleton;
  const locations = [buildLocation("default", "Foundry Sounds", "sounds/", false, DEFAULT_SOUNDS)];
  for (const loc of getUserAudioLocations()) {
    if (loc?.id && loc?.path) {
      const paths = (loc.sounds ?? []).map(s => typeof s === "string" ? s : s.path);
      locations.push(buildLocation(loc.id, loc.label || pathToLabel(loc.path), loc.path, true, paths));
    }
  }
  if (autoLocations) {
    for (const loc of autoLocations) locations.push(loc);
  }
  for (const loc of locations) { for (const s of loc.sounds) Object.freeze(s); Object.freeze(loc.sounds); Object.freeze(loc); }
  catalogSingleton = Object.freeze({ locations: Object.freeze(locations) });
  return catalogSingleton;
}

export function invalidateAudioCatalog() { catalogSingleton = null; }

export async function hydrateAudioCatalog() {
  if (autoLocations !== null) return;
  if (hydrationPromise) return hydrationPromise;

  hydrationPromise = (async () => {
    const locations = [];
    try {
      const loc = await buildMagicSpellLocation();
      if (loc) locations.push(loc);
    } catch (e) {
      console.warn(`[${MODULE_ID}:AUDIO-CATALOG] Magic Spell scan failed:`, e);
    }
    try {
      if (isModulePresent("simone-local-map-vault")) {
        const loc = await buildPsfxLocation();
        if (loc) locations.push(loc);
      }
    } catch (e) {
      console.warn(`[${MODULE_ID}:AUDIO-CATALOG] PSFX scan failed:`, e);
    }
    try {
      if (isModulePresent("soundfxlibrary")) {
        const loc = await buildSoundFxLibraryLocation();
        if (loc) locations.push(loc);
      }
    } catch (e) {
      console.warn(`[${MODULE_ID}:AUDIO-CATALOG] SoundFx Library scan failed:`, e);
    }
    try {
      if (isModulePresent("dnd5e-animations")) {
        const loc = await buildDnd5eAnimationsLocation();
        if (loc) locations.push(loc);
      }
    } catch (e) {
      console.warn(`[${MODULE_ID}:AUDIO-CATALOG] D&D 5e Animations scan failed:`, e);
    }
    autoLocations = locations;
    console.warn(`[${MODULE_ID}:AUDIO-CATALOG] auto audio locations hydrated:`,
      locations.map(l => ({ id: l.id, label: l.label, sounds: l.sounds?.length ?? 0 }))
    );
    invalidateAudioCatalog();
    return locations;
  })();

  return hydrationPromise;
}

export async function addAudioLocation(location) {
  const current = getUserAudioLocations();
  const idx = current.findIndex(l => l.id === location.id);
  if (idx >= 0) current[idx] = location; else current.push(location);
  await game.user?.setFlag(MODULE_ID, "audioLocations", current);
  invalidateAudioCatalog();
}

export async function removeAudioLocation(locationId) {
  const current = getUserAudioLocations();
  const filtered = current.filter(l => l.id !== locationId);
  if (filtered.length !== current.length) {
    await game.user?.setFlag(MODULE_ID, "audioLocations", filtered);
    invalidateAudioCatalog();
  }
}
