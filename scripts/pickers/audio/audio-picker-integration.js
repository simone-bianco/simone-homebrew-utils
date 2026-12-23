import { AudioPicker } from "./audio-picker.js";
import { getAudioCatalog } from "./audio-catalog.js";

function pathToLabel(path) {
  if (!path) return "";
  const base = path.split("/").pop()?.replace(/\.[^.]+$/, "") ?? path;
  return base.replace(/[-_]+/g, " ").replace(/\b\w/g, c => c.toUpperCase());
}

function updateTriggerButton(button, selectedPath) {
  const labelEl = button.querySelector(".saf-audio-file-label");
  if (labelEl) labelEl.textContent = selectedPath ? pathToLabel(selectedPath) : "None selected";
}

/**
 * Wires audio picker trigger buttons inside a container (form or element).
 */
export function setupAudioPicker(container, options = {}) {
  const root = container.querySelector?.("form") ?? container;
  if (!root) return;
  const callerModuleId = options.callerModuleId ?? "simone-homebrew";

  // Clear buttons: directly clear the hidden input and update label
  root.querySelectorAll('[data-picker-action="clear"][data-picker-type="audio"], [data-picker-action="clear"][data-target-input]').forEach(button => {
    if (button.dataset._safAudioClearWired) return;
    button.dataset._safAudioClearWired = "1";

    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      const targetInputName = button.dataset.targetInput;
      if (!targetInputName) return;
      const hiddenInput = root.querySelector(`input[type="hidden"][name="${targetInputName}"]`);
      if (hiddenInput) {
        hiddenInput.value = "";
        hiddenInput.dispatchEvent(new Event("change", { bubbles: true }));
      }
      // Update the trigger button label
      const row = button.closest(".saf-audio-picker-row");
      const triggerBtn = row?.querySelector('[data-picker-action="open"]');
      if (triggerBtn) {
        triggerBtn.dataset.pickerValue = "";
        updateTriggerButton(triggerBtn, "");
      }
    });
  });

  root.querySelectorAll('[data-picker-action="open"][data-picker-type="audio"]').forEach(button => {
    if (button.dataset._safAudioPickerWired) return;
    button.dataset._safAudioPickerWired = "1";
    const initialTargetName = button.dataset.targetInput;
    const initialInput = initialTargetName ? root.querySelector(`input[type="hidden"][name="${initialTargetName}"]`) : null;
    const initialValue = initialInput?.value || button.dataset.pickerValue || "";
    button.dataset.pickerValue = initialValue;
    updateTriggerButton(button, initialValue);

    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      const targetInputName = button.dataset.targetInput;
      const hiddenInput = root.querySelector(`input[type="hidden"][name="${targetInputName}"]`);
      // Spell Forge can update the authored field without replacing this already-bound button node.
      // The live hidden input is authoritative; dataset is only a rendering-time fallback.
      const currentValue = hiddenInput?.value || button.dataset.pickerValue || "";

      if (game.audio?.locked && typeof game.audio.awaitFirstGesture === "function") {
        game.audio.awaitFirstGesture().catch(() => {});
      }

      const picker = new AudioPicker({
        callerModuleId,
        current: currentValue || "",
        callback: (selectedPath) => {
          if (selectedPath) {
            if (hiddenInput) {
              hiddenInput.value = selectedPath;
              hiddenInput.dispatchEvent(new Event("change", { bubbles: true }));
            }
            button.dataset.pickerValue = selectedPath;
          }
          updateTriggerButton(button, selectedPath);
        },
      });

      try { picker.render({ force: true }); }
      catch (error) { console.error("[SAF:AudioPicker] Failed to render AudioPicker:", error); }
    });
  });
}
