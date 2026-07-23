/**
 * Registers delegated click handling on a persistent container.
 *
 * @param {Element | null | undefined} container - Persistent parent element.
 * @param {string} selector - Descendant selector to match from the click target.
 * @param {(event: MouseEvent, matchedElement: Element) => void} handler - Callback for matching clicks.
 * @returns {(() => void) | null} Cleanup function when binding succeeds, otherwise null.
 */
export function delegateClick(container, selector, handler) {
  if (!(container instanceof Element) || typeof selector !== "string" || typeof handler !== "function") {
    return null;
  }

  const listener = (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const matchedElement = target.closest(selector);
    if (!(matchedElement instanceof Element) || !container.contains(matchedElement)) return;

    handler(event, matchedElement);
  };

  container.addEventListener("click", listener);
  return () => container.removeEventListener("click", listener);
}

/**
 * Safely runs querySelector and returns null on invalid selectors or elements.
 *
 * @param {ParentNode | null | undefined} element - Root element to search within.
 * @param {string} selector - CSS selector to query.
 * @returns {Element | null} The matched element, or null when unavailable.
 */
export function querySelectorSafe(element, selector) {
  if (!element || typeof element.querySelector !== "function" || typeof selector !== "string") {
    return null;
  }

  try {
    return element.querySelector(selector);
  } catch {
    return null;
  }
}

/**
 * Creates a DOM element with optional classes and attributes.
 *
 * @param {string} tag - HTML tag name.
 * @param {string | string[] | null | undefined} className - Class name or class list.
 * @param {Record<string, unknown> | null | undefined} attrs - Attributes or properties to assign.
 * @returns {HTMLElement} The created element.
 */
export function createElement(tag, className, attrs = {}) {
  const element = document.createElement(tag);

  if (typeof className === "string" && className.trim()) {
    element.className = className.trim();
  } else if (Array.isArray(className)) {
    const classes = className.filter((value) => typeof value === "string" && value.trim()).map((value) => value.trim());
    if (classes.length) element.classList.add(...classes);
  }

  if (attrs && typeof attrs === "object") {
    for (const [key, value] of Object.entries(attrs)) {
      if (value == null) continue;
      if (key === "dataset" && typeof value === "object" && !Array.isArray(value)) {
        for (const [dataKey, dataValue] of Object.entries(value)) {
          if (dataValue == null) continue;
          element.dataset[dataKey] = String(dataValue);
        }
        continue;
      }

      if (key in element) {
        try {
          element[key] = value;
          continue;
        } catch {
          // Fall back to attribute assignment below.
        }
      }

      element.setAttribute(key, String(value));
    }
  }

  return element;
}

/**
 * Safely toggles a class on an element.
 *
 * @param {Element | null | undefined} element - Element whose class list should be changed.
 * @param {string} className - CSS class to toggle.
 * @param {boolean | undefined} force - Explicit desired state, or undefined to invert.
 * @returns {boolean} True when the class is present after toggling, otherwise false.
 */
export function toggleClass(element, className, force) {
  if (!(element instanceof Element) || typeof className !== "string" || !className.trim()) {
    return false;
  }

  return typeof force === "boolean"
    ? element.classList.toggle(className, force)
    : element.classList.toggle(className);
}
