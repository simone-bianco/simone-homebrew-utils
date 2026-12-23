const DEFAULT_MODULE_ID = "simone-homebrew";

export { getAnimationCatalog, invalidateAnimationCatalog } from "./animation-catalog.js";

/**
 * Bind animation picker triggers inside a container (e.g. an aura editor dialog).
 * Replaces <select> elements with a rich ApplicationV2 picker.
 *
 * Expected button markup:
 *   <button type="button"
 *           class="saf-animation-picker-trigger"
 *           data-action="openAnimationPicker"
 *           data-picker-type="area|token"
 *           data-picker-value="none"
 *           data-target-input="animationLabel">
 *     <span class="saf-animation-picker-label">None</span>
 *     <span class="saf-animation-picker-preview"></span>
 *   </button>
 *   <input type="hidden" name="animationLabel" value="none">
 *
 * @param {HTMLElement} container
 * @param {{callerModuleId?: string}} [options]
 */
export function setupAnimationPicker(container, options = {}) {
  if (!container) {
    console.warn(`[${DEFAULT_MODULE_ID}] setupAnimationPicker: container is null/undefined`);
    return;
  }

  const callerModuleId = options.callerModuleId ?? DEFAULT_MODULE_ID;
  const buttons = container.querySelectorAll('button[data-picker-action="open"][data-picker-type="area"], button[data-picker-action="open"][data-picker-type="token"], button[data-picker-action="open"][data-picker-type="grantTrigger"]');
  console.log(`[${DEFAULT_MODULE_ID}] setupAnimationPicker: found ${buttons.length} buttons in container`, container.tagName);
  for (const btn of buttons) {
    if (btn.dataset.bound === "true") {
      console.log(`[${DEFAULT_MODULE_ID}] setupAnimationPicker: skipping already-bound button`);
      continue;
    }
    btn.dataset.bound = "true";

    btn.addEventListener("click", async (event) => {
      const pickerType = btn.dataset.pickerType;
      if (!["area", "token", "grantTrigger"].includes(pickerType)) return;

      event.preventDefault();
      event.stopImmediatePropagation();
      console.log(`[${DEFAULT_MODULE_ID}] Animation picker button clicked, type=${btn.dataset.pickerType}`);

      try {
        const { AnimationPicker } = await import("./animation-picker.js");
        console.log(`[${DEFAULT_MODULE_ID}] AnimationPicker imported successfully`);

        const targetInputName = btn.dataset.targetInput;
        let currentInput = null;
        if (targetInputName) {
          currentInput =
            btn.parentElement?.querySelector(`input[type="hidden"][name="${targetInputName}"]`) ??
            btn.closest(".form-fields")?.querySelector(`input[type="hidden"][name="${targetInputName}"]`) ??
            container.querySelector(`input[type="hidden"][name="${targetInputName}"]`);
        }
        const liveValue = currentInput?.value;
        let structuredCurrent = null;
        try {
          const parsed = JSON.parse(btn.dataset.pickerEffect || "null");
          const labelMatches = !liveValue || parsed?.label === liveValue;
          if (parsed?.mode !== "none" && labelMatches) {
            structuredCurrent = parsed.filePath || parsed.jb2aPath || parsed.databasePath || parsed.id || null;
          }
        } catch { /* legacy/invalid dataset falls back to the live label */ }
        const current = structuredCurrent ?? (liveValue !== undefined && liveValue !== "" ? liveValue : (btn.dataset.pickerValue || "none"));
        btn.dataset.pickerValue = liveValue !== undefined && liveValue !== "" ? liveValue : (btn.dataset.pickerValue || "none");

        const picker = new AnimationPicker({
          callerModuleId,
          current,
          callback: (effect) => {
            if (!effect) return; // cancelled

            let hiddenInput = null;

            if (targetInputName) {
              hiddenInput =
                btn.parentElement?.querySelector(`input[type="hidden"][name="${targetInputName}"]`) ??
                btn.closest(".form-fields")?.querySelector(`input[type="hidden"][name="${targetInputName}"]`) ??
                container.querySelector(`input[type="hidden"][name="${targetInputName}"]`);
            }

            if (!hiddenInput) {
              hiddenInput =
                btn.parentElement?.querySelector('input[type="hidden"]') ??
                btn.closest(".form-fields")?.querySelector('input[type="hidden"]') ??
                container.querySelector('input[type="hidden"]');
            }

            const label = effect?.label ?? "none";

            if (hiddenInput) {
              hiddenInput.value = label;
              hiddenInput.dispatchEvent(new Event("change", { bubbles: true }));
            }

            btn.dataset.pickerValue = label;
            try {
              btn.dataset.pickerEffect = JSON.stringify(effect);
            } catch {
              /* ignore serialization errors */
            }

            // Toggle empty class
            if (label === "none") {
              btn.classList.add("saf-animation-picker-empty");
            } else {
              btn.classList.remove("saf-animation-picker-empty");
            }

            // Update label text
            const labelEl = btn.querySelector(".saf-animation-picker-label");
            if (labelEl) {
              labelEl.textContent = label === "none" ? "None" : label;
            }

            // Update preview thumbnail (clear any stray video, no autoplay in form)
            const previewContainer = btn.querySelector(".saf-animation-picker-preview");
            if (previewContainer) {
              // Remove any existing video element (safety cleanup)
              const existingVideo = previewContainer.querySelector("video");
              if (existingVideo) existingVideo.remove();
            }
          },
        });

        await picker.render({ force: true });
        console.log(`[${DEFAULT_MODULE_ID}] AnimationPicker rendered successfully`);
      } catch (err) {
        console.error(`[${DEFAULT_MODULE_ID}] Failed to open animation picker:`, err.message, err.stack);
      }
    });
  }
}
