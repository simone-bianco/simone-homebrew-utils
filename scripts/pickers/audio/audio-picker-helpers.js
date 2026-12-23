// ── Audio picker helper functions ─────────────────────────────────────────
// Extracted from AudioPicker class to keep the class thin.

/**
 * Check if a sound matches the search query.
 */
export function matchesSearch(sound, q) {
  if (!q) return true;
  return (sound.label ?? "").toLowerCase().includes(q)
    || (sound.category ?? "").toLowerCase().includes(q)
    || (sound.path ?? "").toLowerCase().includes(q)
    || (sound.sourceLabel ?? "").toLowerCase().includes(q)
    || (sound.source ?? "").toLowerCase().includes(q)
    || (Array.isArray(sound.tags) && sound.tags.some(t => t.toLowerCase().includes(q)))
    || (Array.isArray(sound.auraUse) && sound.auraUse.some(a => a.toLowerCase().includes(q)));
}

/**
 * Build page number array for pagination window.
 */
export function buildPageNumbers(totalPages, page, pageWindow) {
  const pageNumbers = [];
  const half = Math.floor(pageWindow / 2);
  let wStart = Math.max(0, page - half);
  let wEnd = Math.min(totalPages, wStart + pageWindow);
  if (wEnd - wStart < pageWindow) wStart = Math.max(0, wEnd - pageWindow);
  for (let i = wStart; i < wEnd; i++) pageNumbers.push({ index: i, display: i + 1 });
  return { pageNumbers, wStart, wEnd };
}

/**
 * Build location tabs with sound counts (filtered by search).
 */
export function buildLocationTabs(catalog, favoriteSounds, searchQuery, matchesSearchFn) {
  const q = (searchQuery ?? "").trim().toLowerCase();
  const locList = (catalog.locations ?? []).map(loc => {
    let sounds = [...(loc.sounds ?? [])];
    if (q) sounds = sounds.filter(s => matchesSearchFn(s, q));
    return { id: loc.id, label: loc.label, soundCount: sounds.length, removable: loc.removable };
  });
  const allLocs = [];
  if (favoriteSounds.length > 0) {
    let favFiltered = favoriteSounds;
    if (q) favFiltered = favFiltered.filter(s => matchesSearchFn(s, q));
    allLocs.push({ id: "favorites", label: "Favorites", soundCount: favFiltered.length, removable: false });
  }
  allLocs.push({ id: "all", label: "All Sounds", soundCount: 0, removable: false });
  allLocs.push(...locList);
  return allLocs;
}

/**
 * Find a sound in the catalog by id.
 */
export function findSoundById(catalog, id) {
  for (const loc of (catalog?.locations ?? []))
    for (const s of (loc.sounds ?? []))
      if (s.id === id) return s;
  return null;
}

/**
 * Flatten all sounds from catalog with _locationId.
 */
export function flattenSounds(catalog) {
  let allSounds = [];
  for (const loc of (catalog?.locations ?? []))
    for (const s of (loc.sounds ?? []))
      allSounds.push({ ...s, _locationId: loc.id });
  return allSounds;
}

/**
 * Collect favorite sounds from catalog.
 */
export function collectFavorites(catalog, favoriteSet) {
  if (favoriteSet.size === 0 || !catalog) return [];
  let sounds = [];
  for (const loc of (catalog.locations ?? [])) {
    for (const s of (loc.sounds ?? [])) {
      if (favoriteSet.has(s.id)) sounds.push({ ...s });
    }
  }
  return sounds;
}

/**
 * Annotate visible sound cards with rendering flags.
 */
export function annotateSounds(sounds, selectedId, favoriteSet, previewPath) {
  for (const s of sounds) {
    s._selected = (selectedId != null) && (s.id === selectedId);
    s._favorite = favoriteSet.has(s.id);
    s._previewing = previewPath === s.path;
    s.extension = (s.path?.split(".").pop() ?? "").toUpperCase();
    s.visibleTags = Array.isArray(s.visibleTags) ? s.visibleTags
      : (Array.isArray(s.tags) ? s.tags.slice(0, 8) : []);
  }
}

/** Normalize authored/catalog audio paths for stable selection matching. */
export function normalizeAudioPath(value) {
  let path = String(value ?? "").trim();
  if (!path) return "";
  try {
    if (/^https?:\/\//i.test(path)) path = new URL(path).pathname;
    path = decodeURI(path);
  } catch { /* keep the authored value if URL decoding is not applicable */ }
  return path.replace(/\\/g, "/").replace(/[?#].*$/, "").replace(/^\/+/, "").replace(/\/{2,}/g, "/");
}

/**
 * Auto-select the current sound and compute active category/page.
 * `found` deliberately stays false when the async catalog has not hydrated the current source yet.
 */
export function buildCurrentSelectionLocation(currentPath) {
  const path = normalizeAudioPath(currentPath);
  if (!path || path === "none") return null;
  const filename = path.split("/").pop() ?? path;
  const label = filename.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").replace(/\b\w/g, c => c.toUpperCase());
  return {
    id: "current-selection",
    label: "Current Selection",
    path: "",
    removable: false,
    sounds: [{
      id: `current-selection:${path}`,
      path,
      label,
      category: "Current Selection",
      locationId: "current-selection",
      source: "current-selection",
      sourceLabel: "Current Selection",
      tags: ["current"],
      auraUse: [],
      visibleTags: ["current"],
    }],
  };
}

export function autoSelectCurrent(catalog, currentPath, selectedId, PAGE_SIZE) {
  const fallback = { activeCategory: "default", page: 0, selectedId: selectedId ?? null, found: false };
  const current = normalizeAudioPath(currentPath);
  if (!current || current === "none" || !catalog) return fallback;
  for (const loc of (catalog.locations ?? [])) {
    const allSounds = [...(loc.sounds ?? [])];
    const idx = allSounds.findIndex(s => normalizeAudioPath(s.path) === current || (selectedId && s.id === selectedId));
    if (idx >= 0) {
      return {
        activeCategory: loc.id,
        page: Math.floor(idx / PAGE_SIZE),
        selectedId: allSounds[idx].id,
        found: true,
      };
    }
  }
  return fallback;
}
