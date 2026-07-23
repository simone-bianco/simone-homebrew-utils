const DEFAULT_MODULE_ID = "simone-homebrew";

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
 */
export function setupAnimationPicker(container) {
  if (!container) {
    console.warn(`[${DEFAULT_MODULE_ID}] setupAnimationPicker: container is null/undefined`);
    return;
  }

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

        const current = btn.dataset.pickerValue || "none";
        const pickerType = btn.dataset.pickerType || "area";
        const filterTags = ["ring", "token", "buff"];

        const picker = new AnimationPicker({
          current,
          filter: { tags: filterTags },
          callback: (effect) => {
            if (!effect) return; // cancelled

            const targetInputName = btn.dataset.targetInput;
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
