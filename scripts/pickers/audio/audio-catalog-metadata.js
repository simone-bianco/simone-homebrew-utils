// ── Audio metadata derivation ──────────────────────────────────────────────
// Tag extraction and aura-use classification from file paths.

import {
  IGNORED_PATH_SEGMENTS,
  FUNCTIONAL_KEYWORDS,
  THEME_TAGS,
  SPELL_NAME_SPECIAL,
} from "./audio-catalog-data.js";
import { tokenizePath } from "./audio-catalog-utils.js";

export function deriveAudioTags(filePath, source) {
  const { segments, nameTokens } = tokenizePath(filePath);
  const tags = new Set();

  const pathTokens = [];
  for (const seg of segments) {
    const lower = seg.toLowerCase();
    if (IGNORED_PATH_SEGMENTS.has(lower)) continue;
    if (/^v\d+$/.test(lower)) continue;
    if (/^\d+$/.test(lower)) continue;
    for (const token of lower.split(/[-_]+/)) {
      if (token && !/^\d+$/.test(token)) pathTokens.push(token);
    }
  }

  const allTokens = [...pathTokens, ...nameTokens.filter(t => !/^\d{2,}$/.test(t))];

  for (const token of allTokens) {
    for (const [tag, keywords] of Object.entries(FUNCTIONAL_KEYWORDS)) {
      if (keywords.includes(token)) {
        tags.add(tag);
      }
    }
  }

  for (const token of allTokens) {
    if (THEME_TAGS.includes(token)) {
      tags.add(token);
    }
  }

  for (const token of allTokens) {
    if (SPELL_NAME_SPECIAL[token]) {
      tags.add(SPELL_NAME_SPECIAL[token]);
    }
  }

  if (source === "psfx") {
    const libIdx = segments.findIndex(s => s === "library");
    if (libIdx >= 0) {
      for (let i = libIdx + 1; i < segments.length; i++) {
        const seg = segments[i];
        if (/^v\d+$/.test(seg) || /^\d+$/.test(seg)) break;
        if (IGNORED_PATH_SEGMENTS.has(seg)) continue;
        const cleaned = seg.replace(/[-_]+/g, "-");
        if (cleaned.length > 2 && !/^\d/.test(cleaned)) {
          tags.add(cleaned);
        }
      }
    }
  }

  return [...tags].sort();
}

export function deriveAuraUse(tags) {
  const use = [];
  if (tags.includes("loop") || tags.includes("ambient")) use.push("loop");
  if (tags.includes("cast") || tags.includes("impact")) use.push("entry");
  return use;
}

export function deriveAudioMetadata(filePath, source, sourceLabel) {
  const tags = deriveAudioTags(filePath, source);
  const auraUse = deriveAuraUse(tags);
  const visibleTags = [...new Set([...auraUse, ...tags])].slice(0, 8);
  return { source, sourceLabel, tags, auraUse, visibleTags };
}
