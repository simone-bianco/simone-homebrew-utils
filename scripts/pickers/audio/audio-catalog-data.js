// ── Static audio catalog data ──────────────────────────────────────────────
// Extracted from audio-catalog.js to separate data from logic.

export const DEFAULT_SOUNDS = [
  "sounds/dice.wav", "sounds/drums.wav", "sounds/lock.wav", "sounds/notify.wav",
  "sounds/combat/epic-next-horn.ogg", "sounds/combat/epic-start-3hit.ogg",
  "sounds/combat/epic-start-horn.ogg", "sounds/combat/epic-turn-1hit.ogg",
  "sounds/combat/epic-turn-2hit.ogg",
  "sounds/combat/mc-next-itwillbe.ogg", "sounds/combat/mc-next-makeready.ogg",
  "sounds/combat/mc-next-youare.ogg",
  "sounds/combat/mc-start-battle.ogg", "sounds/combat/mc-start-begin.ogg",
  "sounds/combat/mc-start-fight.ogg", "sounds/combat/mc-start-fight2.ogg",
  "sounds/combat/mc-turn-itisyour.ogg", "sounds/combat/mc-turn-itsyour.ogg",
  "sounds/doors/futuristic/close-fast.ogg", "sounds/doors/futuristic/close-forcefield.ogg",
  "sounds/doors/futuristic/close-hydraulic.ogg", "sounds/doors/futuristic/lock.ogg",
  "sounds/doors/futuristic/open-fast.ogg", "sounds/doors/futuristic/open-forcefield.ogg",
  "sounds/doors/futuristic/open-hydraulic.ogg", "sounds/doors/futuristic/test.ogg",
  "sounds/doors/futuristic/test-forcefield.ogg", "sounds/doors/futuristic/unlock.ogg",
  "sounds/doors/industrial/close.ogg", "sounds/doors/industrial/close-creaky.ogg",
  "sounds/doors/industrial/lock.ogg", "sounds/doors/industrial/open.ogg",
  "sounds/doors/industrial/open-creaky.ogg", "sounds/doors/industrial/test.ogg",
  "sounds/doors/industrial/unlock.ogg",
  "sounds/doors/jail/close.ogg", "sounds/doors/jail/lock.ogg",
  "sounds/doors/jail/open.ogg", "sounds/doors/jail/test.ogg",
  "sounds/doors/jail/unlock.ogg",
  "sounds/doors/magic/door-close.ogg", "sounds/doors/magic/door-open.ogg",
  "sounds/doors/magic/lock.ogg", "sounds/doors/magic/test.ogg",
  "sounds/doors/magic/unlock.ogg",
  "sounds/doors/magic/wall-close.ogg", "sounds/doors/magic/wall-open.ogg",
  "sounds/doors/metal/close.ogg", "sounds/doors/metal/heavy-sliding-close.ogg",
  "sounds/doors/metal/heavy-sliding-lock.ogg", "sounds/doors/metal/heavy-sliding-open.ogg",
  "sounds/doors/metal/heavy-sliding-test.ogg", "sounds/doors/metal/heavy-sliding-unlock.ogg",
  "sounds/doors/metal/lock.ogg", "sounds/doors/metal/open.ogg",
  "sounds/doors/metal/test.ogg", "sounds/doors/metal/unlock.ogg",
  "sounds/doors/shutter/close.ogg", "sounds/doors/shutter/lock.ogg",
  "sounds/doors/shutter/open.ogg", "sounds/doors/shutter/test.ogg",
  "sounds/doors/shutter/unlock.ogg",
  "sounds/doors/sliding/close.ogg", "sounds/doors/sliding/close-wood.ogg",
  "sounds/doors/sliding/lock.ogg", "sounds/doors/sliding/open.ogg",
  "sounds/doors/sliding/open-wood.ogg", "sounds/doors/sliding/test.ogg",
  "sounds/doors/sliding/unlock.ogg",
  "sounds/doors/stone/close.ogg", "sounds/doors/stone/close-rocky.ogg",
  "sounds/doors/stone/close-sandy.ogg", "sounds/doors/stone/lock.ogg",
  "sounds/doors/stone/open.ogg", "sounds/doors/stone/open-rocky.ogg",
  "sounds/doors/stone/open-sandy.ogg", "sounds/doors/stone/test.ogg",
  "sounds/doors/stone/unlock.ogg",
  "sounds/doors/wood/close.ogg", "sounds/doors/wood/close-creaky.ogg",
  "sounds/doors/wood/close-heavy.ogg", "sounds/doors/wood/lock.ogg",
  "sounds/doors/wood/open.ogg", "sounds/doors/wood/open-creaky.ogg",
  "sounds/doors/wood/open-heavy.ogg", "sounds/doors/wood/test.ogg",
  "sounds/doors/wood/unlock.ogg",
];

export const IGNORED_PATH_SEGMENTS = new Set([
  "modules", "psfx", "soundfxlibrary", "dnd5e-animations", "assets", "library", "sounds",
  "v1", "v2", "v3", "v4", "v5",
]);

export const FUNCTIONAL_KEYWORDS = {
  loop: ["loop", "looping"],
  cast: ["intro", "cast", "caster", "complete", "incantation", "chant", "invocation"],
  impact: ["impact", "explosion", "hit", "target", "strike", "attack", "damage", "burst", "blast"],
  ambient: ["ambient", "atmosphere", "background", "environment", "ambience", "fireplace", "rain", "wind", "forest", "night", "day", "river", "stream", "ocean", "waterfall", "thunder", "cave", "dungeon"],
  weapon: ["weapon", "sword", "axe", "mace", "hammer", "spear", "bow", "blade", "dagger", "melee", "ranged", "swoosh", "swooshes", "arrow", "crossbow", "longbow", "revolver", "gun"],
  spell: ["spell", "spells", "cantrip", "cantrips", "magic", "sorcery", "wizard", "abjuration", "conjuration", "divination", "enchantment", "evocation", "illusion", "necromancy", "transmutation"],
  incantation: ["incantation", "incantations"],
};

export const THEME_TAGS = [
  "fire", "flame", "blaze", "inferno",
  "cold", "ice", "frost", "frozen",
  "lightning", "storm", "shock", "thunder",
  "acid", "corrosive",
  "poison", "toxic", "venom",
  "necrotic", "necro", "death", "decay",
  "radiant", "holy", "divine", "sacred", "bless", "blessing",
  "psychic", "mental", "mind", "psionic",
  "force", "arcane", "energy", "eldritch",
  "bludgeoning", "piercing", "slashing",
  "healing", "heal", "cure", "restoration",
  "magic-sign", "circle", "rune", "sigil", "glyph",
  "music", "instrument", "lute", "harp", "drum", "horn", "flute",
  "dragon", "drake", "wyrm",
  "creature", "beast", "monster", "roar", "growl", "howl", "footstep",
  "door", "gate", "portal",
  "nature", "water", "earth", "air",
  "tavern", "inn", "pub", "chatter",
  "town", "city", "market", "blacksmith",
  "combat", "battle", "fight", "war",
  "movement", "burrow", "flight", "sleeping",
  "consumable", "potion", "vial", "drink",
  "class-feature", "bardic", "smite",
  "condition", "boon", "bane",
];

export const SPELL_NAME_SPECIAL = {
  "magic-signs": "magic-sign",
  "circles": "circle",
};

export const AUDIO_EXTENSIONS = /\.(wav|ogg|mp3|flac|webm|m4a)$/i;

export const EXCLUDED_AUDIO_PATHS = [
  "modules/gaudiobundle-1",
  "modules/gaudiobundle-2",
  "modules/gaudiobundle-3",
  "modules/gaudiobundle-4",
];

export const MAX_SCAN_DEPTH = 6;
export const MAX_SCAN_FILES = 3000;
export const MAX_SCAN_DIRS = 500;
