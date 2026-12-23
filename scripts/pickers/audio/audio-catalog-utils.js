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

function hashPath(value) {
  let hash = 0x811c9dc5;
  for (const char of String(value ?? "").replace(/\\/g, "/")) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function sameLocationPath(a, b) {
  const normalize = value => String(value ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  return normalize(a) === normalize(b);
}

export function makeUserLocationId(dirPath) {
  const normalized = String(dirPath ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  const slug = normalized.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(-72) || "sounds";
  return `user:${slug}:${hashPath(normalized)}`;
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

  if (normalized.startsWith('sounds/magic-spell/')) {
    const theme=normalized.slice('sounds/magic-spell/'.length).split('/')[0];
    return `Magic Spell / ${formatCategoryPart(theme)}`;
  }

  if (normalized.startsWith("forge-sounds/psfx/")) {
    const parts = normalized
      .replace(/^forge-sounds\/psfx\//, "")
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

  if (normalized.startsWith("modules/dnd5e-animations/assets/sounds/")) {
    const parts = normalized
      .replace(/^modules\/dnd5e-animations\/assets\/sounds\//, "")
      .split("/")
      .slice(0, -1)
      .filter(Boolean);
    return parts.slice(0, 2).map(formatCategoryPart).join(" / ") || "D&D 5e Animations";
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

export function buildUniqueSoundIds(sounds) {
  const bases = sounds.map(sound => sound.id);
  const totals = new Map();
  for (const base of bases) totals.set(base, (totals.get(base) ?? 0) + 1);
  const ordinals = new Map();
  return bases.map(base => {
    const ordinal = (ordinals.get(base) ?? 0) + 1;
    ordinals.set(base, ordinal);
    return (totals.get(base) ?? 0) > 1 && ordinal > 1 ? `${base}~${ordinal}` : base;
  });
}

export function buildLocation(id, label, path, removable, soundPaths) {
  const sounds = soundPaths.map(f => typeof f === "string" ? buildSound(f, id) : buildSound(f.path, id, f));
  const uniqueIds = buildUniqueSoundIds(sounds);
  return {
    id, label, path, removable,
    sounds: sounds.map((sound, index) => ({ ...sound, id: uniqueIds[index] })),
  };
}
