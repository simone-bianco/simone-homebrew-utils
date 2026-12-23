const DEFAULT_MODULE_ID = "simone-homebrew";

import {
  getAudioCatalog, invalidateAudioCatalog, scanAudioDirectory,
  addAudioLocation, removeAudioLocation, hydrateAudioCatalog,
} from "./audio-catalog.js";
import {
  matchesSearch, buildPageNumbers, buildLocationTabs, findSoundById,
  flattenSounds, collectFavorites, annotateSounds, autoSelectCurrent, buildCurrentSelectionLocation,
} from "./audio-picker-helpers.js";
import { makeUserLocationId, sameLocationPath } from "./audio-catalog-utils.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class AudioPicker extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "saf-audio-picker",
    classes: ["saf-audio-picker-app"],
    window: { title: "Select Sound", resizable: true, contentClasses: ["saf-picker-content"] },
    position: { width: 960, height: 680 },
    form: { submitOnChange: false, closeOnSubmit: false },
  };

  static PARTS = {
    header: { template: "modules/simone-homebrew/templates/pickers/audio-picker-header.hbs" },
    grid:   { template: "modules/simone-homebrew/templates/pickers/audio-picker-grid.hbs", scrollable: [""] },
    footer: { template: "modules/simone-homebrew/templates/pickers/audio-picker-footer.hbs" },
  };

  static PAGE_SIZE = 16;
  static PAGE_WINDOW = 5;

  #current; #callback; #catalog = null; #searchQuery = ""; #selectedId = null;
  #selectedPath = null; #activeCategory = "default"; #page = 0; #searchTimer = null;
  #confirmed = false; #listenersBound = false; #totalFiltered = 0;
  #favoriteSet = new Set(); #autoSelectDone = false; #previewSound = null;
  #previewPath = null; #previewGeneration = 0; #hydrationStarted = false; #hydrationComplete = false; #callerModuleId = DEFAULT_MODULE_ID;

  constructor(options = {}) {
    super(options);
    this.#callerModuleId = options.callerModuleId ?? DEFAULT_MODULE_ID;
    this.#current = options.current ?? null;
    this.#callback = typeof options.callback === "function" ? options.callback : () => {};
    this.#selectedPath = this.#current;
    const initial = autoSelectCurrent(getAudioCatalog(), this.#current, null, AudioPicker.PAGE_SIZE);
    if (initial.found) {
      this.#selectedId = initial.selectedId;
      this.#activeCategory = initial.activeCategory;
      this.#page = initial.page;
      this.#autoSelectDone = true;
    }
    this.#loadFavorites();
  }

  /* ---- context ---- */
  async _prepareContext(_options) {
    if (!this.#catalog) {
      try { this.#catalog = getAudioCatalog(); }
      catch (err) { console.warn("[SAF:AudioPicker] catalog error:", err); this.#catalog = { locations: [] }; }
    }
    if (!this.#hydrationStarted) {
      this.#hydrationStarted = true;
      hydrateAudioCatalog().then(() => {
        this.#hydrationComplete = true;
        this.#catalog = getAudioCatalog();
        this.render({ parts: ["header", "grid", "footer"] });
      }).catch((err) => {
        this.#hydrationComplete = true;
        console.warn("[SAF:AudioPicker] hydrateAudioCatalog failed:", err);
      });
    }
    if (!this.#autoSelectDone && this.#current && this.#current !== "none" && this.#catalog) {
      const selection = autoSelectCurrent(this.#catalog, this.#current, this.#selectedId, AudioPicker.PAGE_SIZE);
      if (selection.found) {
        this.#selectedId = selection.selectedId;
        this.#activeCategory = selection.activeCategory;
        this.#page = selection.page;
        this.#autoSelectDone = true;
      } else if (this.#hydrationComplete) {
        // Keep any valid authored path visible/selectable even when it belongs to an unindexed source.
        const currentLocation = buildCurrentSelectionLocation(this.#current);
        if (currentLocation) {
          this.#catalog = { locations: [...(this.#catalog.locations ?? []), currentLocation] };
          const fallback = autoSelectCurrent(this.#catalog, this.#current, null, AudioPicker.PAGE_SIZE);
          if (fallback.found) {
            this.#selectedId = fallback.selectedId;
            this.#activeCategory = fallback.activeCategory;
            this.#page = fallback.page;
          }
        }
        this.#autoSelectDone = true;
      }
    }

    const favoriteSounds = collectFavorites(this.#catalog, this.#favoriteSet);
    let allSounds = (this.#activeCategory === "favorites")
      ? favoriteSounds
      : flattenSounds(this.#catalog).filter(s =>
          this.#activeCategory === "all" || s._locationId === this.#activeCategory);
    const q = (this.#searchQuery ?? "").trim().toLowerCase();
    if (q) allSounds = allSounds.filter(s => matchesSearch(s, q));
    this.#totalFiltered = allSounds.length;

    const totalPages = Math.max(1, Math.ceil(allSounds.length / AudioPicker.PAGE_SIZE));
    this.#page = Math.max(0, Math.min(this.#page, totalPages - 1));
    const start = this.#page * AudioPicker.PAGE_SIZE;
    const visible = allSounds.slice(start, Math.min(start + AudioPicker.PAGE_SIZE, allSounds.length));
    annotateSounds(visible, this.#selectedId, this.#favoriteSet, this.#previewPath);

    const { pageNumbers, wStart, wEnd } = buildPageNumbers(totalPages, this.#page, AudioPicker.PAGE_WINDOW);
    const locs = buildLocationTabs(this.#catalog, favoriteSounds, this.#searchQuery, matchesSearch);
    locs.find(loc => loc.id === "all").soundCount = flattenSounds(this.#catalog).filter(s => !q || matchesSearch(s, q)).length;

    return {
      searchQuery: this.#searchQuery, locations: locs, activeCategory: this.#activeCategory,
      sounds: visible, selectedId: this.#selectedId, page: this.#page,
      displayPage: this.#page + 1, totalPages, totalFiltered: this.#totalFiltered,
      hasPrev: this.#page > 0, hasNext: this.#page < totalPages - 1, pageNumbers,
      showFirst: wStart > 0, showLast: wEnd < totalPages,
      showPageNav: totalPages > 5,
      _allPages: Array.from({ length: totalPages }, (_, i) => i),
    };
  }

  /* ---- listeners ---- */
  async _onRender(context, options) {
    await super._onRender(context, options);
    if (this.#listenersBound) return;
    this.#listenersBound = true;
    const el = this.element;
    if (!el) return;

    el.addEventListener("input", ev => {
      if (!ev.target.classList.contains("saf-picker-search-input")) return;
      if (this.#searchTimer) clearTimeout(this.#searchTimer);
      this.#searchTimer = setTimeout(() => {
        this.#searchQuery = ev.target.value ?? "";
        this.#page = 0;
        this.render({ parts: ["grid", "footer"] });
      }, 250);
    });
    el.addEventListener("keydown", ev => {
      if (ev.key === "Enter" && ev.target.classList.contains("saf-picker-search-input")) ev.preventDefault();
    });
    el.addEventListener("click", ev => this.#handleClick(ev));
    el.addEventListener("dblclick", ev => {
      const card = ev.target.closest("[data-audio-id]");
      if (!card) return;
      this.#selectedId = card.dataset.audioId;
      this.#selectedPath = card.dataset.audioPath;
      this.#confirmSelection();
    });
  }

  #handleClick(ev) {
    const previewBtn = ev.target.closest("[data-preview-audio]");
    if (previewBtn) { ev.preventDefault(); ev.stopPropagation(); ev.stopImmediatePropagation(); this.#togglePreview(previewBtn.closest("[data-audio-id]")?.dataset); return; }
    const star = ev.target.closest(".saf-picker-star");
    if (star) { ev.preventDefault(); ev.stopPropagation(); ev.stopImmediatePropagation(); this.#toggleFavorite(star.closest("[data-audio-id]")?.dataset.audioId); return; }
    const removeBtn = ev.target.closest(".saf-picker-tab-remove");
    if (removeBtn) { ev.preventDefault(); ev.stopPropagation(); ev.stopImmediatePropagation(); this.#handleRemoveLocation(removeBtn.dataset.removeLocation); return; }
    if (ev.target.closest("[data-action=\"add-location\"]")) { ev.preventDefault(); this.#handleAddLocation(); return; }
    const tab = ev.target.closest("[data-category]");
    if (tab) { ev.preventDefault(); this.#activeCategory = tab.dataset.category; this.#page = 0; this.render(); return; }
    const card = ev.target.closest("[data-audio-id]");
    if (card) { this.#selectCard(card); return; }
    if (ev.target.closest(".saf-picker-page-random")) { ev.preventDefault(); this.#goToRandomPage(); return; }
    if (ev.target.closest(".saf-picker-page-nav")) { ev.preventDefault(); this.#openPageNavModal(); return; }
    const pageBtn = ev.target.closest("[data-page]");
    if (pageBtn) { ev.preventDefault(); this.#page = parseInt(pageBtn.dataset.page); this.render({ parts: ["grid", "footer"] }); return; }
    if (ev.target.closest(".saf-picker-page-first") && this.#page > 0) { ev.preventDefault(); this.#page = 0; this.render({ parts: ["grid", "footer"] }); return; }
    if (ev.target.closest(".saf-picker-page-prev") && this.#page > 0) { ev.preventDefault(); this.#page--; this.render({ parts: ["grid", "footer"] }); return; }
    if (ev.target.closest(".saf-picker-page-next") && this.#page < this._getTotalPages() - 1) { ev.preventDefault(); this.#page++; this.render({ parts: ["grid", "footer"] }); return; }
    if (ev.target.closest(".saf-picker-page-last") && this.#page < this._getTotalPages() - 1) { ev.preventDefault(); this.#page = this._getTotalPages() - 1; this.render({ parts: ["grid", "footer"] }); return; }
    if (ev.target.closest(".saf-picker-confirm-btn")) { ev.preventDefault(); this.#confirmSelection(); return; }
    if (ev.target.closest(".saf-picker-cancel-btn")) { ev.preventDefault(); this.close(); return; }
  }

  _getTotalPages() { return Math.max(1, Math.ceil(this.#totalFiltered / AudioPicker.PAGE_SIZE)); }

  #selectCard(card) {
    const id = card.dataset.audioId;
    this.#selectedId = id;
    this.#selectedPath = card.dataset.audioPath;
    if (!id) return;
    this.element.querySelectorAll("[data-audio-id]").forEach(c => c.classList.toggle("selected", c.dataset.audioId === id));
    this.render({ parts: ["footer"] });
  }

  /* ---- Preview ---- */
  async #togglePreview({ audioId, audioPath } = {}) {
    if (!audioPath) return;
    if (this.#previewPath === audioPath) { this.#stopPreview(); this.render({ parts: ["grid"] }); return; }
    this.#stopPreview();
    this.#previewPath = audioPath;
    const generation = this.#previewGeneration;
    try {
      if (game.audio?.locked) await game.audio.unlock;
      if (generation !== this.#previewGeneration) return;
      const sound = await game.audio.play(audioPath, { volume: 0.5, loop: false, context: game.audio?.interface });
      if (generation !== this.#previewGeneration) { sound?.stop(); return; }
      this.#previewSound = sound;
    } catch (e) {
      if (generation !== this.#previewGeneration) return;
      console.warn("[SAF:AudioPicker] Preview failed:", e); this.#previewPath = null;
    }
    this.element.querySelectorAll("[data-audio-id]").forEach(c => {
      c.classList.toggle("previewing", c.dataset.audioPath === this.#previewPath);
      const btn = c.querySelector("[data-preview-audio] i");
      if (btn) btn.className = (c.dataset.audioPath === audioPath && this.#previewSound) ? "fas fa-stop" : "fas fa-play";
    });
  }

  #stopPreview() {
    this.#previewGeneration++;
    if (this.#previewSound) { try { this.#previewSound.stop(); } catch {} this.#previewSound = null; }
    this.#previewPath = null;
  }

  #goToRandomPage() {
    const tp = this._getTotalPages();
    if (tp <= 1) return;
    let np; do { np = Math.floor(Math.random() * tp); } while (np === this.#page && tp > 1);
    this.#page = np; this.render({ parts: ["grid", "footer"] });
  }

  /* ---- Favorites ---- */
  #loadFavorites() {
    try {
      const arr = game.user?.getFlag(this.#callerModuleId, "favoriteAudio");
      if (Array.isArray(arr)) this.#favoriteSet = new Set(arr);
    } catch {
      this.#favoriteSet = new Set();
    }
  }

  async #saveFavorites() {
  try { await game.user?.setFlag(this.#callerModuleId, "favoriteAudio", [...this.#favoriteSet]); }
    catch (e) { console.warn("[SAF:AudioPicker] Failed to save favorites:", e); }
  }
  async #toggleFavorite(audioId) {
    if (!audioId) return;
    this.#favoriteSet.has(audioId) ? this.#favoriteSet.delete(audioId) : this.#favoriteSet.add(audioId);
    await this.#saveFavorites();
    if (this.#activeCategory === "favorites") {
      if (this.#favoriteSet.size === 0) { this.#activeCategory = "all"; this.#page = 0; }
      this.render({ parts: ["grid", "footer", "header"] });
    } else {
      this.element.querySelectorAll("[data-audio-id]").forEach(c => {
        const isFav = this.#favoriteSet.has(c.dataset.audioId);
        c.classList.toggle("favorite", isFav);
        const starEl = c.querySelector(".saf-picker-star");
        if (starEl) starEl.textContent = isFav ? "★" : "☆";
      });
      this.render({ parts: ["header"] });
    }
  }

  /* ---- Page Navigator Modal ---- */
  async #openPageNavModal() {
    const totalPages = this._getTotalPages();
    if (totalPages <= 1) return;
    const pageButtons = Array.from({ length: totalPages }, (_, i) => {
      const active = i === this.#page ? " active" : "";
      return `<button type="button" class="saf-picker-page-nav-btn${active}" data-goto-page="${i}">${i + 1}</button>`;
    }).join("");
    const dialog = new foundry.applications.api.DialogV2({
      window: { title: `Go to Page (${totalPages} pages)` }, content: `<div class="saf-picker-page-nav-modal"><div class="saf-picker-page-nav-grid">${pageButtons}</div></div>`, modal: true,
      buttons: [{ action: "cancel", label: "Cancel" }],
    });
    await dialog.render({ force: true });
    dialog.element.querySelectorAll("[data-goto-page]").forEach(btn => {
      btn.addEventListener("click", ev => {
        const i = parseInt(ev.currentTarget.dataset.gotoPage);
        if (typeof i === "number" && i >= 0 && i < totalPages && i !== this.#page) { this.#page = i; this.render({ parts: ["grid", "footer"] }); }
        dialog.close();
      });
    });
  }

  /* ---- Location Management ---- */
  async #handleAddLocation() {
    const FilePickerClass = globalThis.foundry?.applications?.apps?.FilePicker ?? globalThis.FilePicker;
    if (!FilePickerClass) { ui.notifications?.warn?.("FilePicker is not available."); return; }
    const picker = new FilePickerClass({
      type: "audio", current: "sounds/",
      callback: async (filePath) => {
        if (!filePath) return;
        const dirPath = filePath.substring(0, filePath.lastIndexOf("/") + 1);
        const label = dirPath.replace(/\/$/, "").split("/").pop() || "Custom Sounds";
        const existing = (this.#catalog?.locations ?? []).find(loc => loc.removable && sameLocationPath(loc.path, dirPath));
        const id = existing?.id ?? makeUserLocationId(dirPath);
        const files = await scanAudioDirectory(dirPath);
        if (files.length === 0) { ui.notifications?.warn?.(`No audio files found in ${dirPath}`); return; }
        await addAudioLocation({ id, label: label.charAt(0).toUpperCase() + label.slice(1), path: dirPath, sounds: files.map(f => ({ path: f })) });
        invalidateAudioCatalog(); this.#catalog = getAudioCatalog(); this.#activeCategory = id; this.#page = 0; this.render();
      },
    });
    try { picker.render({ force: true }); } catch { picker.render(true); }
  }

  async #handleRemoveLocation(locationId) {
    if (!locationId || locationId === "default" || locationId === "all" || locationId === "favorites") return;
    await removeAudioLocation(locationId); invalidateAudioCatalog();
    this.#catalog = getAudioCatalog();
    if (this.#activeCategory === locationId) { this.#activeCategory = "all"; this.#page = 0; }
    this.render();
  }

  #confirmSelection() {
    if (this.#confirmed) return;
    this.#confirmed = true; this.#stopPreview();
    try { const sound = findSoundById(this.#catalog, this.#selectedId); this.#callback(sound?.path ?? this.#selectedPath); } catch {}
    this.close();
  }

  async close(options = {}) {
    this.#stopPreview(); clearTimeout(this.#searchTimer);
    if (!this.#confirmed) { this.#confirmed = true; try { this.#callback(null); } catch {} }
    await super.close(options);
  }
}
