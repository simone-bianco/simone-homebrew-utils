const DEFAULT_MODULE_ID = "simone-homebrew";

import { getAnimationCatalog, invalidateAnimationCatalog } from "./animation-catalog.js";
import { matchesEffectSearch, catalogViewEntry } from "./animation-catalog-utils.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

function matchesCurrentEffect(effect, current) {
  if (!effect || !current) return false;
  return [effect.id, effect.label, effect.jb2aPath, effect.databasePath, effect.filePath, effect.previewUrl,
    ...(effect.aliases ?? []), ...(effect.databasePaths ?? [])]
    .filter(Boolean)
    .some(value => value === current);
}

export class AnimationPicker extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "saf-animation-picker",
    classes: ["saf-animation-picker-app"],
    window: { title: "Select Animation", resizable: true, contentClasses: ["saf-picker-content"] },
    position: { width: 960, height: 680 },
    form: { submitOnChange: false, closeOnSubmit: false },
  };

  static PARTS = {
    header: { template: "modules/simone-homebrew/templates/pickers/animation-picker-header.hbs" },
    grid:   { template: "modules/simone-homebrew/templates/pickers/animation-picker-grid.hbs", scrollable: [""] },
    footer: { template: "modules/simone-homebrew/templates/pickers/animation-picker-footer.hbs" },
  };

  static PAGE_SIZE = 16;
  static PAGE_WINDOW = 5;

  /* ---- state ---- */
  #current;
  #filter;
  #callback;
  #catalog = null;
  #searchQuery = "";
  #selectedId = null;
  #activeCategory = "all";
  #page = 0;
  #searchTimer = null;
  #confirmed = false;
  #listenersBound = false;
  #totalFiltered = 0;
  #favoriteSet = new Set();       // Feature 2: favorite effect IDs
  #autoSelectDone = false;        // Feature 3: only auto-select on first render
  #callerModuleId = DEFAULT_MODULE_ID;
  #databaseHook = null;
  #databaseTimer = null;

  constructor(options = {}) {
    super(options);
    this.#callerModuleId = options.callerModuleId ?? DEFAULT_MODULE_ID;
    this.#current = options.current ?? null;
    this.#filter = options.filter ?? {};
    this.#callback = typeof options.callback === "function" ? options.callback : () => {};
    this.#selectedId = this.#current;
    this.#loadFavorites();
  }

  /* ---- context ---- */
  async _prepareContext(_options) {
    try { this.#catalog = getAnimationCatalog(); }
    catch (err) { console.warn("[SAF:Picker] catalog error:", err); this.#catalog = { categories: [] }; }

    // Feature 3: Auto-select — detect category + page for current animation
    if (!this.#autoSelectDone && this.#current && this.#current !== "none" && this.#catalog) {
      this.#autoSelectDone = true;
      for (const c of (this.#catalog.categories ?? [])) {
        for (const e of (c.effects ?? [])) {
          if (matchesCurrentEffect(e, this.#current)) {
            this.#selectedId = e.id;
            this.#activeCategory = c.id;
            // Compute which page the current effect falls on using every stable
            // picker identity. Consumers commonly persist a Sequencer/JB2A path
            // rather than the display label or transient card id.
            let catEffects = [...(c.effects ?? [])];
            const ft = this.#filter.tags;
            if (Array.isArray(ft) && ft.length) catEffects = catEffects.filter(effect => (effect.tags ?? []).some(t => ft.includes(t)));
            const idx = catEffects.findIndex(effect => matchesCurrentEffect(effect, this.#current));
            if (idx >= 0) this.#page = Math.floor(idx / AnimationPicker.PAGE_SIZE);
            break;
          }
        }
        if (this.#activeCategory !== "all") break;
      }
    }

    // Feature 2: Build favorites category
    let favoriteEffects = [];
    if (this.#favoriteSet.size > 0 && this.#catalog) {
      for (const c of (this.#catalog.categories ?? [])) {
        for (const e of (c.effects ?? [])) {
          if (this.#favoriteSet.has(e.id)) favoriteEffects.push(catalogViewEntry(e, { _catId: "favorites" }));
        }
      }
    }

    const cats = this.#catalog.categories ?? [];
    let all = [];
    for (const c of cats) for (const e of (c.effects ?? [])) all.push(catalogViewEntry(e, { _catId: c.id }));

    // Apply category filter (including favorites)
    if (this.#activeCategory === "favorites") {
      all = favoriteEffects;
    } else if (this.#activeCategory !== "all") {
      all = all.filter(e => e._catId === this.#activeCategory);
    }

    const ft = this.#filter.tags;
    if (Array.isArray(ft) && ft.length) all = all.filter(e => (e.tags ?? []).some(t => ft.includes(t)));
    const q = (this.#searchQuery ?? "").trim().toLowerCase();
    if (q) all = all.filter(e => matchesEffectSearch(e, q));

    this.#totalFiltered = all.length;

    const totalPages = Math.max(1, Math.ceil(all.length / AnimationPicker.PAGE_SIZE));
    this.#page = Math.max(0, Math.min(this.#page, totalPages - 1));

    const start = this.#page * AnimationPicker.PAGE_SIZE;
    const end = Math.min(start + AnimationPicker.PAGE_SIZE, all.length);
    const visible = all.slice(start, end);

    // Pre-compute selected flag per effect (case-insensitive id/label match)
    for (const eff of visible) {
      eff._selected = (this.#selectedId != null) && (eff.id === this.#selectedId || eff.label === this.#selectedId);
      eff._favorite = this.#favoriteSet.has(eff.id);
    }

    // Sliding window of page numbers
    const pageNumbers = [];
    const half = Math.floor(AnimationPicker.PAGE_WINDOW / 2);
    let wStart = Math.max(0, this.#page - half);
    let wEnd = Math.min(totalPages, wStart + AnimationPicker.PAGE_WINDOW);
    if (wEnd - wStart < AnimationPicker.PAGE_WINDOW) wStart = Math.max(0, wEnd - AnimationPicker.PAGE_WINDOW);
    for (let i = wStart; i < wEnd; i++) pageNumbers.push({ index: i, display: i + 1 });

    // Build category tab list with count
    const catList = cats.map(c => {
      let ce = c.effects ?? [];
      if (Array.isArray(ft) && ft.length) ce = ce.filter(e => (e.tags ?? []).some(t => ft.includes(t)));
      if (q) ce = ce.filter(e => matchesEffectSearch(e, q));
      return { id: c.id, label: c.label, effects: ce };
    });
    // Prepend Favorites tab if any favorites exist
    const allCats = [];
    if (favoriteEffects.length > 0) {
      let favFiltered = favoriteEffects;
      if (q) favFiltered = favFiltered.filter(e => matchesEffectSearch(e, q));
      allCats.push({ id: "favorites", label: "Favorites", effects: favFiltered });
    }
    allCats.push(...catList);

    return {
      searchQuery: this.#searchQuery,
      categories: allCats,
      activeCategory: this.#activeCategory,
      effects: visible,
      selectedId: this.#selectedId,
      page: this.#page,
      displayPage: this.#page + 1,
      totalPages,
      totalFiltered: this.#totalFiltered,
      hasPrev: this.#page > 0,
      hasNext: this.#page < totalPages - 1,
      pageNumbers,
      showFirst: wStart > 0,
      showLast: wEnd < totalPages,
      // Feature 4: pass page buttons data for quick nav modal
      _allPages: Array.from({ length: totalPages }, (_, i) => i),
    };
  }

  /* ---- listeners ---- */
  async _onRender(context, options) {
    await super._onRender(context, options);

    if (options.parts?.includes?.("grid") || !options.parts) {
      this._staggerVideos();
    }

    if (this.#listenersBound) return;
    this.#listenersBound = true;
    const el = this.element;
    if (!el) return;
    if (!this.#databaseHook && globalThis.Hooks?.on) {
      this.#databaseHook = Hooks.on("registerSequencerDatabaseEntries", () => {
        invalidateAnimationCatalog();
        if (this.#databaseTimer) clearTimeout(this.#databaseTimer);
        this.#databaseTimer = setTimeout(() => {
          this.#databaseTimer = null;
          this.#autoSelectDone = false;
          this.render();
        }, 75);
      });
    }

    // Search (debounced)
    el.addEventListener("input", ev => {
      if (!ev.target.classList.contains("saf-picker-search-input")) return;
      this.#searchQuery = ev.target.value ?? "";
      if (this.#searchTimer) clearTimeout(this.#searchTimer);
      this.#searchTimer = setTimeout(() => {
        this.#page = 0;
        this.render({ parts: ["grid", "footer"] });
      }, 250);
    });

    // Block Enter
    el.addEventListener("keydown", ev => {
      if (ev.key === "Enter" && ev.target.classList.contains("saf-picker-search-input")) ev.preventDefault();
    });

    // Click delegation
    el.addEventListener("click", ev => {
      // Feature 2: Favorite star — must be checked BEFORE card (star is inside card)
      const star = ev.target.closest(".saf-picker-star");
      if (star) {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
        const card = star.closest("[data-effect-id]");
        if (card) this.#toggleFavorite(card.dataset.effectId);
        return;
      }
      // Tab
      const tab = ev.target.closest("[data-category]");
      if (tab) { ev.preventDefault(); this.#activeCategory = tab.dataset.category; this.#page = 0; this.render(); return; }
      // Card
      const card = ev.target.closest("[data-effect-id]");
      if (card) { this.#selectCard(card); return; }
      // Feature 1: Random page
      const randomBtn = ev.target.closest(".saf-picker-page-random");
      if (randomBtn) { ev.preventDefault(); this.#goToRandomPage(); return; }
      // Feature 4: Page nav modal
      const pageNavBtn = ev.target.closest(".saf-picker-page-nav");
      if (pageNavBtn) { ev.preventDefault(); this.#openPageNavModal(); return; }
      // Page number
      const pageBtn = ev.target.closest("[data-page]");
      if (pageBtn) { ev.preventDefault(); this.#page = parseInt(pageBtn.dataset.page); this.render({ parts: ["grid", "footer"] }); return; }
      // First / Prev / Next / Last
      const first = ev.target.closest(".saf-picker-page-first");
      if (first && this.#page > 0) { ev.preventDefault(); this.#page = 0; this.render({ parts: ["grid", "footer"] }); return; }
      const prev = ev.target.closest(".saf-picker-page-prev");
      if (prev && this.#page > 0) { ev.preventDefault(); this.#page--; this.render({ parts: ["grid", "footer"] }); return; }
      const nextBtn = ev.target.closest(".saf-picker-page-next");
      if (nextBtn && this.#page < this._getTotalPages() - 1) { ev.preventDefault(); this.#page++; this.render({ parts: ["grid", "footer"] }); return; }
      const last = ev.target.closest(".saf-picker-page-last");
      if (last && this.#page < this._getTotalPages() - 1) { ev.preventDefault(); this.#page = this._getTotalPages() - 1; this.render({ parts: ["grid", "footer"] }); return; }
      // Confirm
      if (ev.target.closest(".saf-picker-confirm-btn")) { ev.preventDefault(); this.#confirmSelection(); return; }
    });

    // Double-click = confirm
    el.addEventListener("dblclick", ev => {
      const card = ev.target.closest("[data-effect-id]");
      if (!card) return;
      this.#selectedId = card.dataset.effectId;
      this.#confirmSelection();
    });
  }

  /* ---- Stagger video loading ---- */
  _staggerVideos() {
    const videos = this.element?.querySelectorAll?.(".saf-picker-preview");
    if (!videos?.length) return;
    for (const v of videos) { v.pause(); v.removeAttribute("src"); }
    let i = 0;
    const loadNext = () => {
      if (i >= videos.length) return;
      const v = videos[i];
      const src = v.dataset.src;
      if (src) { v.src = src; v.load(); v.play().catch(() => {}); }
      i++;
      requestAnimationFrame(loadNext);
    };
    requestAnimationFrame(loadNext);
  }

  _getTotalPages() {
    return Math.max(1, Math.ceil(this.#totalFiltered / AnimationPicker.PAGE_SIZE));
  }

  #selectCard(card) {
    const id = card.dataset.effectId;
    if (!id) return;
    this.#selectedId = id;
    // Update selected + favorite classes on all cards directly (fast, no re-render)
    const all = this.element.querySelectorAll("[data-effect-id]");
    for (const c of all) {
      c.classList.toggle("selected", c.dataset.effectId === id);
      c.classList.toggle("favorite", this.#favoriteSet.has(c.dataset.effectId));
    }
    this.render({ parts: ["footer"] });
  }

  /* ---- Feature 1: Random Page ---- */
  #goToRandomPage() {
    const totalPages = this._getTotalPages();
    if (totalPages <= 1) return;
    let newPage;
    do { newPage = Math.floor(Math.random() * totalPages); } while (newPage === this.#page && totalPages > 1);
    this.#page = newPage;
    this.render({ parts: ["grid", "footer"] });
  }

  /* ---- Feature 2: Favorites ---- */
  #loadFavorites() {
    try {
      const arr = game.user?.getFlag(this.#callerModuleId, "favoriteAnimations");
      if (Array.isArray(arr)) this.#favoriteSet = new Set(arr);
    } catch { this.#favoriteSet = new Set(); }
  }

  async #saveFavorites() {
    try {
      await game.user?.setFlag(this.#callerModuleId, "favoriteAnimations", [...this.#favoriteSet]);
    } catch (e) {
      console.warn("[SAF:Picker] Failed to save favorites:", e);
    }
  }

  async #toggleFavorite(effectId) {
    if (!effectId) return;
    if (this.#favoriteSet.has(effectId)) {
      this.#favoriteSet.delete(effectId);
    } else {
      this.#favoriteSet.add(effectId);
    }
    await this.#saveFavorites();

    // If on Favorites tab and effect was removed, re-render (switch to "all" if empty)
    if (this.#activeCategory === "favorites") {
      if (this.#favoriteSet.size === 0) { this.#activeCategory = "all"; this.#page = 0; }
      this.render({ parts: ["grid", "footer", "header"] });
    } else {
      // Just update star icons on visible cards
      const cards = this.element.querySelectorAll("[data-effect-id]");
      for (const c of cards) {
        const isFav = this.#favoriteSet.has(c.dataset.effectId);
        c.classList.toggle("favorite", isFav);
        const starEl = c.querySelector(".saf-picker-star");
        if (starEl) starEl.textContent = isFav ? "★" : "☆";
      }
      // Re-render header (favorites tab count may change)
      this.render({ parts: ["header"] });
    }
  }

  /* ---- Feature 4: Page Navigator Modal ---- */
  async #openPageNavModal() {
    const totalPages = this._getTotalPages();
    if (totalPages <= 1) return;

    const pageButtons = Array.from({ length: totalPages }, (_, i) => {
      const active = i === this.#page ? " active" : "";
      return `<button type="button" class="saf-picker-page-nav-btn${active}" data-goto-page="${i}">${i + 1}</button>`;
    }).join("");

    const html = `<div class="saf-picker-page-nav-modal"><div class="saf-picker-page-nav-grid">${pageButtons}</div></div>`;

    const dialog = new foundry.applications.api.DialogV2({
      window: { title: `Go to Page (${totalPages} pages)` },
      content: html,
      modal: true,
      buttons: [{ action: "cancel", label: "Cancel" }],
    });

    const confirmPage = (i) => {
      if (typeof i === "number" && i >= 0 && i < totalPages && i !== this.#page) {
        this.#page = i;
        this.render({ parts: ["grid", "footer"] });
      }
    };

    await dialog.render({ force: true });
    dialog.element.querySelectorAll("[data-goto-page]").forEach(btn => {
      btn.addEventListener("click", ev => {
        confirmPage(parseInt(ev.currentTarget.dataset.gotoPage));
        dialog.close();
      });
    });
  }

  /* ---- close ---- */
  async close(options = {}) {
    if (this.#databaseTimer) { clearTimeout(this.#databaseTimer); this.#databaseTimer = null; }
    if (this.#databaseHook) { Hooks.off("registerSequencerDatabaseEntries", this.#databaseHook); this.#databaseHook = null; }
    if (!this.#confirmed) { this.#confirmed = true; try { this.#callback(null); } catch {} }
    await super.close(options);
  }

  /* ---- confirm ---- */
  #findEffectById(idOrLabel) {
    for (const c of (this.#catalog?.categories ?? []))
      for (const e of (c.effects ?? []))
        if (matchesCurrentEffect(e, idOrLabel)) return e;
    return null;
  }

  #confirmSelection() {
    if (this.#confirmed) return;
    const effect = this.#findEffectById(this.#selectedId);
    if (!effect) return;
    this.#confirmed = true;
    try { this.#callback(effect); } catch {}
    this.close();
  }
}
