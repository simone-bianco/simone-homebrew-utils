/* Image Library path policy. Directory commands and native file URLs are deliberately distinct. */
const CONTROL = /[\x00-\x1f\x7f\\]/u;
const DRIVE_OR_SCHEME = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;
const BAD_ESCAPED_SEPARATOR = /%(?:2f|5c|00)/i;
const MAX_PATH = 1024;

export function parseRelativeDirectory(input) {
  if (typeof input !== 'string' || input.length > MAX_PATH || !input.startsWith('/') || CONTROL.test(input)) return null;
  if (input === '/') return [];
  const segments = input.slice(1).split('/');
  if (segments.some(segment => !validSegment(segment, false))) return null;
  return segments;
}

function validSegment(segment, fromProvider) {
  if (!segment || segment === '.' || segment === '..' || CONTROL.test(segment) || segment.includes('/')) return false;
  if (BAD_ESCAPED_SEPARATOR.test(segment)) return false;
  if (!fromProvider && /%[0-9a-f]{2}/i.test(segment)) return false; // Ambiguous raw UI percent escapes.
  if (segment.length > 255) return false;
  return true;
}

export function normalizeLibraryDirectory(value) {
  if (typeof value !== 'string' || !value || value.length > MAX_PATH || CONTROL.test(value) || DRIVE_OR_SCHEME.test(value) || value.startsWith('/') || value.endsWith('/')) return null;
  const parts = value.split('/');
  if (parts.some(part => !validSegment(part, false))) return null;
  return parts.join('/');
}

export function normalizeDataDirectory(value) {
  const path=normalizeLibraryDirectory(value);
  return path && !['modules','systems'].includes(path.split('/')[0]) ? path : null;
}

/** Native storage decodes command targets once; encode raw directory segments once. */
export function directoryCommand(path) {
  return String(path).split('/').map(segment=>encodeURIComponent(segment)).join('/');
}

export function isWithin(root, candidate) {
  return typeof root === 'string' && typeof candidate === 'string' && (candidate === root || candidate.startsWith(`${root}/`));
}

export function directoryFromScope(root, scope) {
  const base = normalizeDataDirectory(root);
  const parts = parseRelativeDirectory(scope);
  if (!base || parts === null) return null;
  const path = [base,...parts].join('/');
  return isWithin(base,path) ? path : null;
}

/** Convert a native percent-encoded Data URL to decoded *comparison* segments.
 * The original path must be kept unchanged for Foundry document assignment. */
export function decodedProviderSegments(url) {
  if (typeof url !== 'string' || !url || url.length > 4096 || CONTROL.test(url) || DRIVE_OR_SCHEME.test(url) || url.startsWith('/')) return null;
  const raw = url.split('/');
  const parts = [];
  for (const segment of raw) {
    if (!segment || BAD_ESCAPED_SEPARATOR.test(segment)) return null;
    let decoded;
    try { decoded = decodeURIComponent(segment); } catch { return null; }
    if (!validSegment(decoded, true)) return null;
    if (decoded === '.' || decoded === '..') return null;
    parts.push(decoded);
  }
  return parts;
}

export function validatedProviderFile(url, root) {
  const parts = decodedProviderSegments(url);
  const canonRoot = normalizeLibraryDirectory(root);
  if (!parts || !canonRoot) return null;
  const decodedPath = parts.join('/');
  if (!isWithin(canonRoot, decodedPath) || decodedPath === canonRoot) return null;
  return {url, decodedPath, folder: parts.slice(0,-1).join('/'), name: parts.at(-1)};
}

export function isImmediateChild(parent, child) {
  const a = decodedProviderSegments(parent), b = decodedProviderSegments(child);
  return Boolean(a && b && b.length === a.length + 1 && a.every((segment,i) => segment === b[i]));
}

export function assetKey({source='data', bucket=null, url}) {
  return JSON.stringify([source,bucket,url]);
}

export function scopeIncludes(relativeDir, scope) {
  const parts = parseRelativeDirectory(scope);
  if (parts === null) return false;
  const dir = parts.join('/');
  return !dir || relativeDir === dir || relativeDir.startsWith(`${dir}/`);
}

export const IMAGE_VIEW_EXTENSIONS = Object.freeze(['apng','avif','bmp','gif','jpeg','jpg','png','svg','tiff','webp']);
export const IMAGE_UPLOAD_EXTENSIONS = Object.freeze(['png','jpeg','jpg','webp','gif']);
export function imageExtension(url) {
  const clean = String(url ?? '').split(/[?#]/,1)[0];
  return (clean.match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase();
}
export function isViewableImage(url) { return IMAGE_VIEW_EXTENSIONS.includes(imageExtension(url)); }
