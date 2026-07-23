/**
 * Creates a console-backed logger that prefixes every message with a module id.
 *
 * @param {string} moduleId - Module identifier used for log prefixes.
 * @returns {{
 *   log: (...args: any[]) => void,
 *   warn: (...args: any[]) => void,
 *   error: (...args: any[]) => void,
 *   group: (...args: any[]) => void,
 *   groupEnd: () => void,
 * }} Logger helpers bound to the provided module id.
 */
export function createLogger(moduleId) {
  const prefix = `[${String(moduleId ?? "unknown-module")}]`;

  /**
   * Prefixes the first log argument when it is a string.
   *
   * @param {any[]} args - Raw console arguments.
   * @returns {any[]} Prefixed console arguments.
   */
  function withPrefix(args) {
    if (!Array.isArray(args) || args.length === 0) return [prefix];
    const [first, ...rest] = args;
    if (typeof first === "string") return [`${prefix} ${first}`, ...rest];
    return [prefix, first, ...rest];
  }

  return {
    log: (...args) => console.log(...withPrefix(args)),
    warn: (...args) => console.warn(...withPrefix(args)),
    error: (...args) => console.error(...withPrefix(args)),
    group: (...args) => console.group(...withPrefix(args)),
    groupEnd: () => console.groupEnd(),
  };
}
