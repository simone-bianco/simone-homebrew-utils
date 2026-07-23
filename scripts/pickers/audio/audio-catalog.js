/**
 * Audio Catalog — public facade.
 *
 * Delegates to:
 *   audio-catalog-data.js     — static sound lists and configuration tables
 *   audio-catalog-utils.js    — path normalization, label/id/category builders
 *   audio-catalog-metadata.js — tag derivation and aura-use classification
 *   audio-catalog-scanner.js  — recursive FilePicker scanning
 */

const MODULE_ID = "simone-aura-forge";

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

async function buildPsfxLocation() {
  const basePath = "modules/psfx/library";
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

export function getAudioCatalog() {
  if (catalogSingleton) return catalogSingleton;
  const locations = [buildLocation("default", "Foundry Sounds", "sounds/", false, DEFAULT_SOUNDS)];
  try {
    const userLocations = game.user?.getFlag(MODULE_ID, "audioLocations");
    if (Array.isArray(userLocations)) {
      for (const loc of userLocations) {
        if (loc?.id && loc?.path) {
          const paths = (loc.sounds ?? []).map(s => typeof s === "string" ? s : s.path);
          locations.push(buildLocation(loc.id, loc.label || pathToLabel(loc.path), loc.path, true, paths));
        }
      }
    }
  } catch (e) { console.warn(`[${MODULE_ID}:AUDIO-CATALOG]`, e); }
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
      if (isModulePresent("psfx")) {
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
  const current = game.user?.getFlag(MODULE_ID, "audioLocations") ?? [];
  const idx = current.findIndex(l => l.id === location.id);
  if (idx >= 0) current[idx] = location; else current.push(location);
  await game.user?.setFlag(MODULE_ID, "audioLocations", current);
  invalidateAudioCatalog();
}

export async function removeAudioLocation(locationId) {
  const current = game.user?.getFlag(MODULE_ID, "audioLocations") ?? [];
  const filtered = current.filter(l => l.id !== locationId);
  if (filtered.length !== current.length) {
    await game.user?.setFlag(MODULE_ID, "audioLocations", filtered);
    invalidateAudioCatalog();
  }
}
