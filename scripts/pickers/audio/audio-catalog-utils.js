// ── Audio catalog path utilities ───────────────────────────────────────────
// Path normalization, label/id/category derivation, and sound/location builders.

import {
  IGNORED_PATH_SEGMENTS,
  AUDIO_EXTENSIONS,
  EXCLUDED_AUDIO_PATHS,
} from "./audio-catalog-data.js";

export function normalizeAudioText(filePath) {
  return filePath.toLowerCase().replace(/\\/g, "/");
}

export function tokenizePath(filePath) {
  const normalized = normalizeAudioText(filePath);
  const segments = normalized.split("/");
  const filename = segments.pop() ?? "";
  const nameWithoutExt = filename.replace(/\.[^.]+$/, "");
  return { segments, nameTokens: nameWithoutExt.split(/[-_]+/).filter(Boolean) };
}

export function isSupportedAudioPath(filePath) {
  return AUDIO_EXTENSIONS.test(filePath);
}

export function isExcludedAudioPath(filePath) {
  const normalized = filePath.toLowerCase().replace(/\\/g, "/");
  return EXCLUDED_AUDIO_PATHS.some(prefix => normalized.includes(prefix));
}

export function pathToLabel(filePath) {
  const base = filePath.split("/").pop()?.replace(/\.[^.]+$/, "") ?? filePath;
  return base.replace(/[-_]+/g, " ").replace(/\b\w/g, c => c.toUpperCase());
}

export function pathToId(filePath, locationId) {
  const base = filePath.split("/").pop()?.replace(/\.[^.]+$/, "") ?? filePath;
  return `${locationId}:${base.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
}

export function formatCategoryPart(part) {
  return String(part ?? "")
    .replace(/\.[^.]+$/, "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, c => c.toUpperCase());
}

export function pathToCategory(filePath) {
  const normalized = String(filePath ?? "").replace(/\\/g, "/");

  if (normalized.startsWith("modules/psfx/library/")) {
    const parts = normalized
      .replace(/^modules\/psfx\/library\//, "")
      .split("/")
      .slice(0, -1)
      .filter(p => p && !/^v\d+$/i.test(p) && !/^\d+$/.test(p));
    return parts.slice(0, 2).map(formatCategoryPart).join(" / ") || "PSFX";
  }

  if (normalized.startsWith("modules/soundfxlibrary/")) {
    const parts = normalized
      .replace(/^modules\/soundfxlibrary\//, "")
      .split("/")
      .slice(0, -1)
      .filter(p => p && !/^v\d+$/i.test(p) && !/^\d+$/.test(p));
    return parts.slice(0, 2).map(formatCategoryPart).join(" / ") || "SoundFx Library";
  }

  const parts = normalized.replace(/^sounds\//, "").split("/");
  if (parts.length <= 2) return "Core";
  if (parts[0] === "combat") return "Combat";
  if (parts[0] === "doors" && parts[1]) {
    const doorType = parts[1];
    return `Doors / ${doorType.charAt(0).toUpperCase() + doorType.slice(1)}`;
  }

  return parts.slice(0, -1).join(" / ");
}

export function buildSound(filePath, locationId, metadata = {}) {
  const { path: _p, id: _i, label: _l, category: _c, locationId: _li, ...extra } = metadata;
  return {
    id: pathToId(filePath, locationId),
    path: filePath,
    label: pathToLabel(filePath),
    category: pathToCategory(filePath),
    locationId,
    ...extra,
  };
}

export function buildLocation(id, label, path, removable, soundPaths) {
  return {
    id, label, path, removable,
    sounds: soundPaths.map(f => {
      if (typeof f === "string") return buildSound(f, id);
      return buildSound(f.path, id, f);
    }),
  };
}
