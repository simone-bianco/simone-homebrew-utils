const DEFAULT_MODULE_ID = "simone-homebrew";

import { getIconCatalog, hydrateIconCatalog, invalidateIconCatalog, scanIconDirectory, addUserLocation, removeUserLocation, makeUserLocationId, sameLocationPath } from "./icon-catalog.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class IconPicker extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "saf-icon-picker",
    classes: ["saf-icon-picker-app"],
    window: { title: "Select Icon", resizable: true, contentClasses: ["saf-picker-content"] },
    position: { width: 960, height: 680 },
    form: { submitOnChange: false, closeOnSubmit: false },
  };

  static PARTS = {
    header: { template: "modules/simone-homebrew/templates/pickers/icon-picker-header.hbs" },
    grid:   { template: "modules/simone-homebrew/templates/pickers/icon-picker-grid.hbs", scrollable: [""] },
    footer: { template: "modules/simone-homebrew/templates/pickers/icon-picker-footer.hbs" },
  };

  static PAGE_SIZE = 16;
  static PAGE_WINDOW = 5;

  /* ---- state ---- */
  #current;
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
  #favoriteSet = new Set();
  #autoSelectDone = false;
  #callerModuleId = DEFAULT_MODULE_ID;
  #hydrationStarted = false;
  #hydrationComplete = false;

  constructor(options = {}) {
    super(options);
    this.#callerModuleId = options.callerModuleId ?? DEFAULT_MODULE_ID;
    this.#current = options.current ?? null;
    this.#callback = typeof options.callback === "function" ? options.callback : () => {};
    this.#selectedId = this.#current;
    this.#loadFavorites();
  }

  /* ---- context ---- */
  async _prepareContext(_options) {
    if (!this.#catalog) {
      try { this.#catalog = getIconCatalog(); }
      catch (err) { console.warn(`[${DEFAULT_MODULE_ID}:IconPicker] catalog error:`, err); this.#catalog = { locations: [] }; }
    }

    if (!this.#hydrationStarted) {
      this.#hydrationStarted = true;
      void hydrateIconCatalog().then(() => {
        this.#hydrationComplete = true;
        this.#catalog = getIconCatalog();
        this.render({ parts: ["header", "grid", "footer"] });
      }).catch(error => {
        this.#hydrationComplete = true;
        console.warn(`[${DEFAULT_MODULE_ID}:IconPicker] hydration failed:`, error);
      });
    }

    // Auto-select: keep retrying until async catalog hydration either finds the icon or completes.
    if (!this.#autoSelectDone && this.#current && this.#current !== "none" && this.#catalog) {
      let found = false;
      for (const loc of (this.#catalog.locations ?? [])) {
        const idx = (loc.icons ?? []).findIndex(i => i.id === this.#current || i.path === this.#current);
        if (idx < 0) continue;
        this.#activeCategory = loc.id;
        this.#page = Math.floor(idx / IconPicker.PAGE_SIZE);
        found = true;
        break;
      }
      if (found || this.#hydrationComplete) this.#autoSelectDone = true;
    }

    // Build favorites
    let favoriteIcons = [];
    if (this.#favoriteSet.size > 0 && this.#catalog) {
      for (const loc of (this.#catalog.locations ?? [])) {
        for (const icon of (loc.icons ?? [])) {
          if (this.#favoriteSet.has(icon.id)) favoriteIcons.push({ ...icon, _locId: "favorites" });
        }
      }
    }

    const locs = this.#catalog.locations ?? [];
    let all = [];
    for (const loc of locs)
      for (const icon of (loc.icons ?? []))
        all.push({ ...icon, _locId: loc.id, _locLabel: loc.label });

    // Apply location filter (including favorites)
    if (this.#activeCategory === "favorites") {
      all = favoriteIcons;
    } else if (this.#activeCategory !== "all") {
      all = all.filter(icon => icon._locId === this.#activeCategory);
    }

    const q = (this.#searchQuery ?? "").trim().toLowerCase();
    if (q) all = all.filter(icon =>
      (icon.searchText ?? "").includes(q) ||
      (icon.label ?? "").toLowerCase().includes(q) ||
      (icon._locLabel ?? "").toLowerCase().includes(q) ||
      (icon.path ?? "").toLowerCase().includes(q)
    );

    this.#totalFiltered = all.length;

    const totalPages = Math.max(1, Math.ceil(all.length / IconPicker.PAGE_SIZE));
    this.#page = Math.max(0, Math.min(this.#page, totalPages - 1));

    const start = this.#page * IconPicker.PAGE_SIZE;
    const end = Math.min(start + IconPicker.PAGE_SIZE, all.length);
    const visible = all.slice(start, end);

    // Pre-compute flags
    for (const icon of visible) {
      icon._selected = (this.#selectedId != null) &&
        (icon.id === this.#selectedId || icon.path === this.#selectedId);
      icon._favorite = this.#favoriteSet.has(icon.id);
    }

    // Sliding window of page numbers
    const pageNumbers = [];
    const half = Math.floor(IconPicker.PAGE_WINDOW / 2);
    let wStart = Math.max(0, this.#page - half);
    let wEnd = Math.min(totalPages, wStart + IconPicker.PAGE_WINDOW);
    if (wEnd - wStart < IconPicker.PAGE_WINDOW) wStart = Math.max(0, wEnd - IconPicker.PAGE_WINDOW);
    for (let i = wStart; i < wEnd; i++) pageNumbers.push({ index: i, display: i + 1 });

    // Build location tab list with counts
    const locList = locs.map(loc => {
      let icons = loc.icons ?? [];
      if (q) icons = icons.filter(icon =>
        (icon.searchText ?? "").includes(q) ||
        (icon.label ?? "").toLowerCase().includes(q) ||
        (icon.path ?? "").toLowerCase().includes(q)
      );
      return { id: loc.id, label: loc.label, iconCount: icons.length, removable: loc.removable };
    });
    const allCats = [];
    if (favoriteIcons.length > 0) {
      let favFiltered = favoriteIcons;
      if (q) favFiltered = favFiltered.filter(icon =>
        (icon.searchText ?? "").includes(q) ||
        (icon.label ?? "").toLowerCase().includes(q) ||
        (icon.path ?? "").toLowerCase().includes(q)
      );
      allCats.push({ id: "favorites", label: "Favorites", iconCount: favFiltered.length, removable: false });
    }
    allCats.push(...locList);

    return {
      searchQuery: this.#searchQuery,
      locations: allCats,
      activeCategory: this.#activeCategory,
      icons: visible,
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

    // Search (debounced)
    el.addEventListener("input", ev => {
      if (!ev.target.classList.contains("saf-picker-search-input")) return;
      if (this.#searchTimer) clearTimeout(this.#searchTimer);
      this.#searchTimer = setTimeout(() => {
        this.#searchQuery = ev.target.value ?? "";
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
      // Favorite star — must be checked BEFORE card (star is inside card)
      const star = ev.target.closest(".saf-picker-star");
      if (star) {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
        const card = star.closest("[data-effect-id]");
        if (card) this.#toggleFavorite(card.dataset.effectId);
        return;
      }
      // Remove location × — must be checked BEFORE tab (× is inside tab)
      const removeLoc = ev.target.closest("[data-remove-location]");
      if (removeLoc) {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation();
        this.#handleRemoveLocation(removeLoc.dataset.removeLocation);
        return;
      }
      // Add location button
      const addLoc = ev.target.closest("[data-action='add-location']");
      if (addLoc) {
        ev.preventDefault();
        this.#handleAddLocation();
        return;
      }
      // Tab
      const tab = ev.target.closest("[data-category]");
      if (tab) { ev.preventDefault(); this.#activeCategory = tab.dataset.category; this.#page = 0; this.render(); return; }
      // Card
      const card = ev.target.closest("[data-effect-id]");
      if (card) { this.#selectCard(card); return; }
      // Random page
      const randomBtn = ev.target.closest(".saf-picker-page-random");
      if (randomBtn) { ev.preventDefault(); this.#goToRandomPage(); return; }
      // Page nav modal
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

  _getTotalPages() {
    return Math.max(1, Math.ceil(this.#totalFiltered / IconPicker.PAGE_SIZE));
  }

  #selectCard(card) {
    const id = card.dataset.effectId;
    if (!id) return;
    this.#selectedId = id;
    // CSS-only toggle for speed — no full re-render
    const all = this.element.querySelectorAll("[data-effect-id]");
    for (const c of all) {
      c.classList.toggle("selected", c.dataset.effectId === id);
      c.classList.toggle("favorite", this.#favoriteSet.has(c.dataset.effectId));
    }
    this.render({ parts: ["footer"] });
  }

  /* ---- Random Page ---- */
  #goToRandomPage() {
    const totalPages = this._getTotalPages();
    if (totalPages <= 1) return;
    let newPage;
    do { newPage = Math.floor(Math.random() * totalPages); } while (newPage === this.#page && totalPages > 1);
    this.#page = newPage;
    this.render({ parts: ["grid", "footer"] });
  }

  /* ---- Favorites ---- */
  #loadFavorites() {
    try {
      const arr = game.user?.getFlag(this.#callerModuleId, "favoriteIcons");
      if (Array.isArray(arr)) this.#favoriteSet = new Set(arr);
    } catch { this.#favoriteSet = new Set(); }
  }

  async #saveFavorites() {
    try {
      await game.user?.setFlag(this.#callerModuleId, "favoriteIcons", [...this.#favoriteSet]);
    } catch (e) {
      console.warn(`[${DEFAULT_MODULE_ID}:IconPicker] Failed to save favorites:`, e);
    }
  }

  async #toggleFavorite(iconId) {
    if (!iconId) return;
    if (this.#favoriteSet.has(iconId)) {
      this.#favoriteSet.delete(iconId);
    } else {
      this.#favoriteSet.add(iconId);
    }
    await this.#saveFavorites();

    if (this.#activeCategory === "favorites") {
      if (this.#favoriteSet.size === 0) { this.#activeCategory = "all"; this.#page = 0; }
      this.render({ parts: ["grid", "footer", "header"] });
    } else {
      const cards = this.element.querySelectorAll("[data-effect-id]");
      for (const c of cards) {
        const isFav = this.#favoriteSet.has(c.dataset.effectId);
        c.classList.toggle("favorite", isFav);
        const starEl = c.querySelector(".saf-picker-star");
        if (starEl) starEl.textContent = isFav ? "★" : "☆";
      }
      this.render({ parts: ["header"] });
    }
  }

  /* ---- Location Management ---- */
  async #handleAddLocation() {
    const FilePickerClass = globalThis.foundry?.applications?.apps?.FilePicker
      ?? globalThis.FilePicker;
    if (!FilePickerClass) {
      ui.notifications?.warn?.("FilePicker is not available.");
      return;
    }

    // Let user pick a directory (pick any image, we use its parent dir)
    const picker = new FilePickerClass({
      type: "image",
      current: "icons/svg/",
      callback: async (filePath) => {
        if (!filePath) return;
        // Extract directory from the selected file
        const dirPath = filePath.substring(0, filePath.lastIndexOf("/") + 1);
        const label = dirPath.replace(/\/$/, "").split("/").pop() || "Custom Icons";
        const existing = (this.#catalog?.locations ?? []).find(loc => loc.removable && sameLocationPath(loc.path, dirPath));
        const id = existing?.id ?? makeUserLocationId(dirPath);

        // Scan the directory for image files
        const files = await scanIconDirectory(dirPath);
        if (files.length === 0) {
          ui.notifications?.warn?.(`No image files found in ${dirPath}`);
          return;
        }

        await addUserLocation({
          id,
          label: label.charAt(0).toUpperCase() + label.slice(1),
          path: dirPath,
          icons: files.map(f => ({ path: f })),
        });

        // Reload catalog and re-render
        invalidateIconCatalog();
        this.#catalog = await hydrateIconCatalog();
        this.#hydrationComplete = true;
        this.#activeCategory = id;
        this.#page = 0;
        this.render();
      },
    });

    try { picker.render({ force: true }); }
    catch { picker.render(true); }
  }

  async #handleRemoveLocation(locationId) {
    if (!locationId || locationId === "default") return;
    await removeUserLocation(locationId);
    invalidateIconCatalog();
    this.#catalog = await hydrateIconCatalog();
    this.#hydrationComplete = true;
    if (this.#activeCategory === locationId) {
      this.#activeCategory = "all";
      this.#page = 0;
    }
    this.render();
  }

  /* ---- Page Navigator Modal ---- */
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
    if (!this.#confirmed) { this.#confirmed = true; try { this.#callback(null); } catch {} }
    await super.close(options);
  }

  /* ---- confirm ---- */
  #findIconById(idOrPath) {
    for (const loc of (this.#catalog?.locations ?? []))
      for (const icon of (loc.icons ?? []))
        if (icon.id === idOrPath || icon.path === idOrPath) return icon;
    return null;
  }

  #confirmSelection() {
    if (this.#confirmed) return;
    const icon = this.#findIconById(this.#selectedId);
    if (!icon) return;
    this.#confirmed = true;
    try { this.#callback(icon); } catch {}
    this.close();
  }
}
