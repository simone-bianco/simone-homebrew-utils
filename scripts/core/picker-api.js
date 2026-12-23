/** Core remains the only media picker owner. This factory is pure and testable.
 * Setup calls preserve the existing synchronous UI API and return an additive
 * result instead of silently swallowing missing dynamic imports.
 */
const EXPORTS = Object.freeze({audio: "setupAudioPicker", animation: "setupAnimationPicker", icon: "setupIconPicker"});

export function createPickerApi(modules = {}, { notify = () => {}, log = () => {} } = {}) {
  const readiness = kind => {
    const name = EXPORTS[kind];
    const ready = kind === 'image'
      ? typeof modules.image?.openImagePicker === 'function'
      : Boolean(name && typeof modules[kind]?.[name] === "function");
    return Object.freeze({version: 1, kind, ready, code: ready ? "PICKER_READY" : "CORE_PICKER_UNAVAILABLE"});
  };
  const report = (kind, code, error) => {
    // Paths, arguments and media contents must not be reflected into notices.
    const message = `Simone Core: ${kind} picker ${code === "CORE_PICKER_UNAVAILABLE" ? "is unavailable" : "could not be initialized"}.`;
    try { log(code, kind, error); } catch { /* Diagnostics cannot make the UI crash. */ }
    try { notify(message); } catch { /* Result below still reports failure. */ }
    return Object.freeze({success: false, code, kind, message});
  };
  const setup = (kind, args) => {
    if (!readiness(kind).ready) return report(kind, "CORE_PICKER_UNAVAILABLE");
    try {
      modules[kind][EXPORTS[kind]](...args);
      return Object.freeze({success: true, code: "CORE_PICKER_READY", kind});
    } catch (error) { return report(kind, "CORE_PICKER_SETUP_FAILED", error); }
  };
  return Object.freeze({
    version: 1,
    readiness,
    image: Object.freeze({
      version: 1,
      readiness: () => readiness('image'),
      available: () => typeof modules.image?.hasVisibleImageLibrary === 'function' && modules.image.hasVisibleImageLibrary(),
      async open(options = {}) {
        if (!readiness('image').ready) return {status:'unavailable',code:'CORE_PICKER_UNAVAILABLE'};
        try { return await modules.image.openImagePicker(options); }
        catch (error) { report('image','CORE_PICKER_SETUP_FAILED',error); return {status:'error',code:'IMAGE_PICKER_OPEN_FAILED'}; }
      },
      invalidate: () => modules.image?.invalidateImageCatalog?.(),
      diagnostics: () => modules.image?.imageCatalogStats?.() ?? {roots:0}
    }),
    // Legacy entrypoints intentionally keep their synchronous undefined return.
    setupAudioPicker(container, options = {}) { setup("audio", [container, options]); },
    setupAnimationPicker(container, options = {}) { setup("animation", [container, options]); },
    setupIconPicker(container) { setup("icon", [container]); },
    setupChecked(kind, container, options = {}) {
      return setup(kind, kind === "icon" ? [container] : [container, options]);
    },
    getAnimationCatalog: () => {
      if (typeof modules.animation?.getAnimationCatalog !== "function") {
        report("animation", "CORE_PICKER_UNAVAILABLE");
        return {categories: [], totalEffects: 0};
      }
      try { return modules.animation.getAnimationCatalog(); }
      catch (error) { report("animation", "CORE_PICKER_SETUP_FAILED", error); return {categories: [], totalEffects: 0}; }
    },
    invalidateAnimationCatalog: () => {
      if (typeof modules.animation?.invalidateAnimationCatalog !== "function") return report("animation", "CORE_PICKER_UNAVAILABLE");
      try { modules.animation.invalidateAnimationCatalog(); return {success: true}; }
      catch (error) { return report("animation", "CORE_PICKER_SETUP_FAILED", error); }
    },
  });
}
