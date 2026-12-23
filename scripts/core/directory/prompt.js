export async function promptText({ title, label, value = "", okLabel = "Save" } = {}) {
  const DialogV2 = globalThis.foundry?.applications?.api?.DialogV2;
  if (!DialogV2) return null;
  const escape = text => String(text??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
  return DialogV2.prompt({
    window: { title },
    content: `<div class="form-group"><label>${escape(label)}</label><input type="text" name="value" value="${escape(String(value ?? ""))}" autofocus></div>`,
    ok: {
      label: okLabel,
      icon: "fa-solid fa-check",
      callback: (_event, _button, dialog) => dialog.element.querySelector('[name="value"]')?.value?.trim() || null,
    },
    close: () => null,
  });
}

