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

/**
 * Auto-select the current sound and compute active category/page.
 */
export function autoSelectCurrent(catalog, currentPath, selectedId, PAGE_SIZE) {
  let activeCategory = "default";
  let page = 0;
  if (!currentPath || currentPath === "none" || !catalog) return { activeCategory, page };
  for (const loc of (catalog.locations ?? [])) {
    let allSounds = [...(loc.sounds ?? [])];
    const idx = allSounds.findIndex(s => s.path === currentPath || s.id === selectedId);
    if (idx >= 0) {
      activeCategory = loc.id;
      page = Math.floor(idx / PAGE_SIZE);
      break;
    }
  }
  return { activeCategory, page };
}
