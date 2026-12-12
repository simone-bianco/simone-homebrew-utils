/** Shared Foundry V14 surface for a single feature owned by a panel host.
 * The host owns feature eligibility, transitions and controller lifetime. This
 * class owns only the native window, DOM binding and its position.
 */
const nativeOpenOwners = new Map();

function positionStorageKey(id) {
  return `simone-homebrew.panelWorkspace.v1.${game.world?.id ?? 'world'}.${game.user?.id ?? 'user'}.${id}`;
}

function loadPosition(key, defaults) {
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem(key) ?? 'null');
    if (!saved || typeof saved !== 'object') return {...defaults};
    const width = Math.max(100, globalThis.innerWidth || 1200);
    const height = Math.max(100, globalThis.innerHeight || 800);
    const result = {...defaults};
    if (Number.isFinite(saved.width)) result.width = Math.min(width, Math.max(160, saved.width));
    if (Number.isFinite(saved.height)) result.height = Math.min(height, Math.max(80, saved.height));
    if (Number.isFinite(saved.left)) result.left = Math.min(Math.max(0, saved.left), Math.max(0, width - Math.min(width, Number(result.width) || 160)));
    if (Number.isFinite(saved.top)) result.top = Math.min(Math.max(0, saved.top), Math.max(0, height - 48));
    return result;
  } catch { return {...defaults}; }
}

/** A new window per detached feature, not a second feature controller. */
export function createFeatureWindow({id, title, icon, classes = [], contentClasses = [], parts, prepare, bind, onClosed, position = {width: 410, height: 'auto'}}) {
  if (!id || !parts || typeof prepare !== 'function' || typeof bind !== 'function' || typeof onClosed !== 'function') {
    throw new TypeError('Panel workspace requires id, parts, prepare, bind and onClosed');
  }
  const {ApplicationV2, HandlebarsApplicationMixin} = foundry.applications.api;
  const key = positionStorageKey(id);
  class PanelFeatureWindow extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id, classes: [...classes, 'simone-panel-feature-window'],
      position: loadPosition(key, position),
      window: {frame: true, title, icon, contentClasses, resizable: true, minimizable: false},
    };
    static PARTS = parts;
    #cleanup = null;
    #closed = false;
    #moveFocus = null;
    #popout = null;
    #closing = null;
    #attaching = false;

    #captureMoveFocus() {
      const target = this.element?.ownerDocument?.activeElement;
      if (!target || !this.element.contains(target)) return null;
      return {target, start: target.selectionStart, end: target.selectionEnd, direction: target.selectionDirection};
    }

    #restoreMoveFocus() {
      const saved = this.#moveFocus;
      this.#moveFocus = null;
      if (!saved || !this.element?.contains(saved.target)) return;
      saved.target.focus({preventScroll: true});
      if (Number.isInteger(saved.start) && Number.isInteger(saved.end)) {
        try { saved.target.setSelectionRange(saved.start, saved.end, saved.direction); }
        catch { /* Input type may not support text selection. */ }
      }
    }

    // V14 detachWindow queues a private asynchronous open without returning its
    // promise. Use the public detached-window API and render into the registered
    // host instead: Foundry still owns the popup, DOM adoption and teardown.
    detachWindow(options = {}) { return this.requestNativePopout(options); }

    requestNativePopout(options = {}) {
      if (this.#popout) return this.#popout.result;
      if (this.#closing || this.#attaching || !this.rendered || this.window.windowId) return Promise.resolve(this);
      const api = foundry.applications.detached;
      if (nativeOpenOwners.has(this.id) || api.windows.has(this.id)) return Promise.resolve(this);
      const source = this.element.ownerDocument.defaultView;
      const rect = this.element.getBoundingClientRect();
      const position = {
        left: Math.max(0, source.screenX + source.outerWidth - source.innerWidth + rect.left),
        top: Math.max(0, source.screenY + source.outerHeight - source.innerHeight + rect.top - 62),
        width: Math.max(160, Math.ceil(rect.width)),
        height: Math.max(80, Math.ceil(rect.height)),
      };
      this.#moveFocus = this.#captureMoveFocus();
      let cancel;
      const cancelled = new Promise(resolve => { cancel = () => resolve(null); });
      const attempt = {cancelled: false, cancel, finished: false, openSettled: false, moving: false, result: null};
      this.#popout = attempt;
      nativeOpenOwners.set(this.id, attempt);
      const clear = () => {
        if (!attempt.finished || !attempt.openSettled) return;
        if (this.#popout === attempt) this.#popout = null;
        if (nativeOpenOwners.get(this.id) === attempt) nativeOpenOwners.delete(this.id);
      };
      const discard = win => {
        if (win && !win.closed && !api.windows.get(win.id)?.applications?.size) win.close();
      };
      // Call native open synchronously from the request; do not defer the gesture.
      let opening;
      try { opening = api.openWindow({id:this.id, position, source}); }
      catch (error) { opening = Promise.reject(error); }
      const opened = Promise.resolve(opening).then(win => {
        if (attempt.cancelled) { discard(win); return null; }
        return win;
      }, error => {
        console.warn('[simone-homebrew] Feature popup unavailable; kept internal', error);
        return null;
      }).finally(() => { attempt.openSettled = true; clear(); });
      // Native timeout covers DOMContentLoaded, not the subsequent harness load.
      // A late completion after cancellation is discarded; no second open with
      // the same native ID may start until the original request settles.
      const timer = setTimeout(() => {
        attempt.cancelled = true;
        cancel();
        globalThis.ui?.notifications?.error('ERROR.DETACHED.TimedOut', {localize:true,console:false});
      }, 12000);
      attempt.result = (async () => {
        const win = await Promise.race([opened, cancelled]);
        clearTimeout(timer);
        if (!win || win.closed || attempt.cancelled || this.#closing || !this.rendered) {
          discard(win); this.#moveFocus = null; return this;
        }
        try {
          attempt.moving = true;
          win.document.title = this.title;
          await super.render({window:{windowId:win.id}, position:{left:0,top:0}, panelWorkspaceMove:true});
          if (this.window.windowId !== win.id) { discard(win); this.#moveFocus = null; return this; }
          if (!attempt.cancelled && !this.#closing) {
            this._onDetach(source.document, win.document);
            for (const child of this.children?.values() ?? []) {
              if (attempt.cancelled || this.#closing) break;
              try { await child.render({window:{windowId:win.id}}); }
              catch (error) { console.error('[simone-homebrew] Child window transfer failed', error); }
            }
            if (options.force && !win.closed && !attempt.cancelled && !this.#closing) this.bringToFront();
          }
        } catch (error) {
          discard(win); this.#moveFocus = null;
          console.error('[simone-homebrew] Feature popup transfer failed', error);
        }
        return this;
      })().finally(() => { attempt.finished = true; clear(); });
      return attempt.result;
    }

    _configureRenderOptions(options) {
      super._configureRenderOptions(options);
      // A popup can close while its move is waiting in the native render queue.
      // Never let a missing registered host fall through to native #detach,
      // which would launch a second popup with an unobserved promise.
      if (options.panelWorkspaceMove && (!options.window?.host || options.window.host.closed)) {
        throw new Error('Feature popup closed before adoption');
      }
    }

    async attachWindow(options = {}) {
      const attempt = this.#popout;
      if (attempt) { attempt.cancelled = true; attempt.cancel(); }
      if (attempt?.moving) await attempt.result;
      if (this.#closing || !this.rendered || !this.window.windowId) return this;
      this.#moveFocus = this.#captureMoveFocus();
      this.#attaching = true;
      try {
        await super.attachWindow(options);
        if (!this.window.windowId) this.setPosition(loadPosition(key, position));
        return this;
      } finally { this.#attaching = false; }
    }

    close(options = {}) {
      if (this.#closing) return this.#closing;
      const attempt = this.#popout;
      if (attempt) { attempt.cancelled = true; attempt.cancel(); }
      // A move already queued in the native semaphore completes before close.
      // If the popup is still opening, cancellation prevents any later move.
      const owner = this.element?.ownerDocument?.defaultView;
      const closing = Promise.resolve().then(() => super.close(this.window.windowId && (!owner || owner.closed)
        ? {...options,animate:false} : options));
      this.#closing = closing.finally(() => { this.#closing = null; });
      return this.#closing;
    }

    _onDetach(from, to) {
      super._onDetach(from, to);
      this.#restoreMoveFocus();
    }

    _onAttach(from, to) {
      super._onAttach(from, to);
      this.#restoreMoveFocus();
    }

    async #releaseBinding() {
      const cleanup = this.#cleanup;
      if (typeof cleanup === 'function') {
        // A failed teardown is not permission to mount a second binding or
        // abandon the owning surface. Keep the cleanup for an explicit retry.
        await cleanup();
        if (this.#cleanup === cleanup) this.#cleanup = null;
      }
    }

    async _prepareContext(options) {
      this.#moveFocus = null;
      await this.#releaseBinding();
      const base = await super._prepareContext(options);
      return {...base, ...await prepare(options)};
    }

    async _onRender(context, options) {
      await super._onRender(context, options);
      this.#closed = false;
      const cleanup = await bind(this.element, context, options);
      if (typeof cleanup === 'function') this.#cleanup = cleanup;
    }

    async _preClose(options) {
      this.#moveFocus = null;
      await this.#releaseBinding();
      await super._preClose(options);
    }

    _onClose(options) {
      super._onClose(options);
      if (this.#closed) return;
      this.#closed = true;
      if (!options.panelTransfer) onClosed();
    }

    setPosition(next) {
      const result = super.setPosition(next);
      // A popup uses coordinates relative to its own viewport. Never persist
      // these as the internal Foundry position, especially after monitor moves.
      if (!this.#popout?.moving && !this.#attaching && !this.window?.windowId && this.rendered && result) {
        try {
          const saved = Object.fromEntries(['left','top','width','height'].filter(k => Number.isFinite(result[k])).map(k => [k, result[k]]));
          globalThis.localStorage?.setItem(key, JSON.stringify(saved));
        } catch { /* Position preferences must not block feature actions. */ }
      }
      return result;
    }
  }
  return new PanelFeatureWindow();
}

/** Native DialogV2 render options for the actual document of the feature. */
export function windowRenderOptions(root) {
  const view = root?.ownerDocument?.defaultView;
  const windowId = view?.id;
  if (!windowId || foundry.applications.detached?.windows.get(windowId)?.window !== view) return {};
  return {window:{windowId}};
}
