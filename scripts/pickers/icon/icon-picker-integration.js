const DEFAULT_MODULE_ID = "simone-homebrew";

/**
 * Bind icon picker triggers inside a container (e.g. an aura editor dialog).
 * Replaces the old FilePicker-based icon selector with a rich ApplicationV2 picker.
 *
 * Expected button markup:
 *   <button type="button"
 *           class="saf-icon-picker-trigger"
 *           data-picker-action="open"
 *           data-picker-value="icons/svg/aura.svg"
 *           data-target-input="icon">
 *     <img class="saf-icon-picker-preview" src="icons/svg/aura.svg">
 *     <span class="saf-icon-picker-label">Aura</span>
 *   </button>
 *   <input type="hidden" name="icon" value="icons/svg/aura.svg">
 *
 * @param {HTMLElement} container
 */
export function setupIconPicker(container) {
  if (!container) {
    console.warn(`[${DEFAULT_MODULE_ID}] setupIconPicker: container is null/undefined`);
    return;
  }

  const buttons = container.querySelectorAll('button[data-picker-action="open"][data-picker-type="icon"]');
  console.log(`[${DEFAULT_MODULE_ID}] setupIconPicker: found ${buttons.length} buttons`);

  for (const btn of buttons) {
    if (btn.dataset.bound === "true") continue;
    btn.dataset.bound = "true";

    btn.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();

      try {
        const { IconPicker } = await import("./icon-picker.js");
        const targetInputName = btn.dataset.targetInput || "icon";
        const hiddenInput =
          btn.parentElement?.querySelector(`input[type="hidden"][name="${targetInputName}"]`) ??
          btn.closest(".form-fields")?.querySelector(`input[type="hidden"][name="${targetInputName}"]`) ??
          container.querySelector(`input[type="hidden"][name="${targetInputName}"]`);
        const textInput = container.querySelector(`input:not([type="hidden"])[name="${targetInputName}"]`);
        const current = hiddenInput?.value || textInput?.value || btn.dataset.pickerValue || "icons/svg/aura.svg";
        btn.dataset.pickerValue = current;

        const picker = new IconPicker({
          current,
          callback: (icon) => {
            if (!icon) return; // cancelled

            if (textInput) {
              textInput.value = icon.path;
              textInput.dispatchEvent(new Event("change", { bubbles: true }));
            }
            if (hiddenInput) {
              hiddenInput.value = icon.path;
              hiddenInput.dispatchEvent(new Event("change", { bubbles: true }));
            }

            btn.dataset.pickerValue = icon.path;
            try { btn.dataset.pickerIcon = JSON.stringify(icon); } catch { /* ignore */ }

            // Update preview image
            const preview = btn.querySelector(".saf-icon-picker-preview");
            if (preview) preview.src = icon.path;

            // Update label
            const labelEl = btn.querySelector(".saf-icon-picker-label");
            if (labelEl) labelEl.textContent = icon.label;
          },
        });

        await picker.render({ force: true });
        console.log(`[${DEFAULT_MODULE_ID}] IconPicker rendered`);
      } catch (err) {
        console.error(`[${DEFAULT_MODULE_ID}] Failed to open icon picker:`, err.message, err.stack);
      }
    });
  }
}
