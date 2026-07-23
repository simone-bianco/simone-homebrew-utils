// ── Audio directory scanner ────────────────────────────────────────────────
// Recursive FilePicker-based scanning for audio files.

import { MAX_SCAN_DEPTH, MAX_SCAN_FILES, MAX_SCAN_DIRS } from "./audio-catalog-data.js";
import { isSupportedAudioPath, isExcludedAudioPath } from "./audio-catalog-utils.js";

const MODULE_ID = "simone-aura-forge";

function resolveBrowseDir(currentPath, dirEntry) {
  const raw = typeof dirEntry === "string"
    ? dirEntry
    : (dirEntry?.path ?? dirEntry?.target ?? dirEntry?.name ?? "");

  const d = String(raw).replace(/\\/g, "/").replace(/\/+$/, "");
  if (!d) return null;

  const current = String(currentPath).replace(/\\/g, "/").replace(/\/+$/, "");

  if (d.startsWith("modules/") || d.startsWith("sounds/") || d.startsWith("worlds/")) {
    return d;
  }

  if (d.startsWith(`${current}/`)) {
    return d;
  }

  return `${current}/${d}`;
}

export async function scanAudioDirectory(dirPath) {
  try {
    const FC = globalThis.foundry?.applications?.apps?.FilePicker ?? globalThis.FilePicker;
    if (FC?.browse) {
      const r = await FC.browse("data", dirPath);
      if (Array.isArray(r?.files)) {
        return r.files.filter(f => isSupportedAudioPath(f) && !isExcludedAudioPath(f));
      }
    }
  } catch (e) { console.warn(`[${MODULE_ID}:AUDIO-CATALOG]`, e); }
  return [];
}

export async function scanAudioDirectoryRecursive(dirPath, options = {}) {
  const {
    maxDepth = MAX_SCAN_DEPTH,
    maxFiles = MAX_SCAN_FILES,
    maxDirs = MAX_SCAN_DIRS,
  } = options;

  const results = [];
  let dirsVisited = 0;
  const visitedDirs = new Set();

  async function walk(currentPath, depth) {
    if (depth > maxDepth) return;
    if (results.length >= maxFiles) return;
    if (dirsVisited >= maxDirs) return;

    currentPath = String(currentPath).replace(/\\/g, "/").replace(/\/+$/, "");
    if (visitedDirs.has(currentPath)) return;
    visitedDirs.add(currentPath);

    if (isExcludedAudioPath(currentPath)) return;

    dirsVisited++;
    try {
      const FC = globalThis.foundry?.applications?.apps?.FilePicker ?? globalThis.FilePicker;
      if (!FC?.browse) return;
      const r = await FC.browse("data", currentPath);

      if (Array.isArray(r?.files)) {
        for (const f of r.files) {
          if (results.length >= maxFiles) break;
          if (isSupportedAudioPath(f) && !isExcludedAudioPath(f)) {
            results.push(f);
          }
        }
      }

      if (Array.isArray(r?.dirs) && r.dirs.length > 0 && results.length < maxFiles) {
        for (const d of r.dirs) {
          if (results.length >= maxFiles) break;
          const subPath = resolveBrowseDir(currentPath, d);
          if (!subPath || subPath === currentPath) continue;
          await walk(subPath, depth + 1);
        }
      }
    } catch (e) {
      // Silently skip unreadable directories
    }
  }

  await walk(dirPath, 1);
  return results;
}
