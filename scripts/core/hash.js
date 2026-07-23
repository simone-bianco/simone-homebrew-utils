/**
 * Recursively sorts object keys for deterministic serialization.
 *
 * @param {unknown} value - Input value.
 * @returns {unknown} Normalized value with stable key ordering.
 */
function sortKeys(value) {
  if (Array.isArray(value)) {
    return value.map((entry) => sortKeys(entry));
  }

  if (value && typeof value === "object") {
    return Object.keys(value)
      .sort((left, right) => left.localeCompare(right))
      .reduce((result, key) => {
        result[key] = sortKeys(value[key]);
        return result;
      }, {});
  }

  return value;
}

/**
 * Computes a deterministic hash string from an object using stable JSON ordering.
 *
 * @param {unknown} obj - Source object.
 * @returns {string} Deterministic hash string.
 */
export function computeSourceHash(obj) {
  const serialized = JSON.stringify(sortKeys(obj));
  let hash = 2166136261;

  for (let index = 0; index < serialized.length; index += 1) {
    hash ^= serialized.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}
