const DEFAULT_MODULE_ID = "simone-homebrew";

let catalogSingleton = null;

// ── Default Foundry Icons ────────────────────────────────────────────────────
const DEFAULT_ICONS = [
  "icons/svg/acid.svg", "icons/svg/anchor.svg", "icons/svg/angel.svg",
  "icons/svg/aura.svg", "icons/svg/barrel.svg", "icons/svg/biohazard.svg",
  "icons/svg/blind.svg", "icons/svg/blood.svg", "icons/svg/bones.svg",
  "icons/svg/book.svg", "icons/svg/bridge.svg", "icons/svg/burrow.svg",
  "icons/svg/cancel.svg", "icons/svg/card-hand.svg", "icons/svg/card-joker.svg",
  "icons/svg/castle.svg", "icons/svg/cave.svg", "icons/svg/chest.svg",
  "icons/svg/circle.svg", "icons/svg/city.svg", "icons/svg/clockwork.svg",
  "icons/svg/coins.svg", "icons/svg/combat.svg", "icons/svg/cowled.svg",
  "icons/svg/d10-grey.svg", "icons/svg/d12-grey.svg", "icons/svg/d20.svg",
  "icons/svg/d20-black.svg", "icons/svg/d20-grey.svg", "icons/svg/d20-highlight.svg",
  "icons/svg/d4-grey.svg", "icons/svg/d6-grey.svg", "icons/svg/d8-grey.svg",
  "icons/svg/daze.svg", "icons/svg/deaf.svg", "icons/svg/degen.svg",
  "icons/svg/dice-target.svg", "icons/svg/direction.svg",
  "icons/svg/door-closed.svg", "icons/svg/door-closed-outline.svg",
  "icons/svg/door-exit.svg", "icons/svg/door-locked-outline.svg",
  "icons/svg/door-open-outline.svg", "icons/svg/door-secret-outline.svg",
  "icons/svg/door-steel.svg", "icons/svg/down.svg", "icons/svg/downgrade.svg",
  "icons/svg/explosion.svg", "icons/svg/eye.svg", "icons/svg/falling.svg",
  "icons/svg/fire.svg", "icons/svg/fire-shield.svg", "icons/svg/frozen.svg",
  "icons/svg/hanging-sign.svg", "icons/svg/hazard.svg", "icons/svg/heal.svg",
  "icons/svg/holy-shield.svg", "icons/svg/house.svg",
  "icons/svg/ice-aura.svg", "icons/svg/ice-shield.svg",
  "icons/svg/invisible.svg", "icons/svg/item-bag.svg",
  "icons/svg/jump.svg", "icons/svg/ladder.svg", "icons/svg/leg.svg",
  "icons/svg/lever.svg", "icons/svg/light.svg", "icons/svg/light-off.svg",
  "icons/svg/lightning.svg", "icons/svg/mage-shield.svg",
  "icons/svg/mole.svg", "icons/svg/mountain.svg",
  "icons/svg/mystery-man.svg", "icons/svg/mystery-man-black.svg",
  "icons/svg/net.svg", "icons/svg/oak.svg", "icons/svg/obelisk.svg",
  "icons/svg/padlock.svg", "icons/svg/paralysis.svg", "icons/svg/pawprint.svg",
  "icons/svg/pill.svg", "icons/svg/poison.svg", "icons/svg/portal.svg",
  "icons/svg/radiation.svg", "icons/svg/regen.svg", "icons/svg/ruins.svg",
  "icons/svg/shield.svg", "icons/svg/silenced.svg", "icons/svg/skull.svg",
  "icons/svg/sleep.svg", "icons/svg/sound.svg", "icons/svg/sound-off.svg",
  "icons/svg/statue.svg", "icons/svg/stoned.svg", "icons/svg/stone-path.svg",
  "icons/svg/sun.svg", "icons/svg/sword.svg", "icons/svg/tankard.svg",
  "icons/svg/target.svg", "icons/svg/teleport.svg", "icons/svg/temple.svg",
  "icons/svg/terror.svg", "icons/svg/thrust.svg",
  "icons/svg/tower.svg", "icons/svg/tower-flag.svg", "icons/svg/trap.svg",
  "icons/svg/unconscious.svg", "icons/svg/up.svg", "icons/svg/upgrade.svg",
  "icons/svg/video.svg", "icons/svg/village.svg", "icons/svg/walk.svg",
  "icons/svg/wall-direction.svg", "icons/svg/waterfall.svg",
  "icons/svg/whale.svg", "icons/svg/windmill.svg", "icons/svg/wing.svg",
  "icons/svg/wingfoot.svg"
];

function pathToLabel(filePath) {
  const base = filePath.split("/").pop()?.replace(/\.[^.]+$/, "") ?? filePath;
  return base.replace(/[-_]+/g, " ").replace(/\b\w/g, c => c.toUpperCase());
}

function pathToId(filePath, locationId) {
  const base = filePath.split("/").pop()?.replace(/\.[^.]+$/, "") ?? filePath;
  return `${locationId}:${base.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
}

function buildLocation(id, label, path, removable, iconPaths) {
  return {
    id, label, path, removable,
    icons: iconPaths.map(f => ({ id: pathToId(f, id), path: f, label: pathToLabel(f), locationId: id })),
  };
}

export function getIconCatalog() {
  if (catalogSingleton) return catalogSingleton;
  const locations = [buildLocation("default", "Default Icons", "icons/svg/", false, DEFAULT_ICONS)];
  try {
    const userLocations = game.user?.getFlag(DEFAULT_MODULE_ID, "iconLocations");
    if (Array.isArray(userLocations)) {
      for (const loc of userLocations) {
        if (loc?.id && loc?.path) {
          const paths = (loc.icons ?? []).map(i => typeof i === "string" ? i : i.path);
          locations.push(buildLocation(loc.id, loc.label || pathToLabel(loc.path), loc.path, true, paths));
        }
      }
    }
  } catch (e) { console.warn(`[${DEFAULT_MODULE_ID}:ICON-CATALOG]`, e); }
  for (const loc of locations) { for (const i of loc.icons) Object.freeze(i); Object.freeze(loc.icons); Object.freeze(loc); }
  catalogSingleton = Object.freeze({ locations: Object.freeze(locations) });
  return catalogSingleton;
}

export function invalidateIconCatalog() { catalogSingleton = null; }

export async function scanIconDirectory(dirPath) {
  try {
    const FC = globalThis.foundry?.applications?.apps?.FilePicker ?? globalThis.FilePicker;
    if (FC?.browse) {
      const r = await FC.browse("data", dirPath);
      if (Array.isArray(r?.files)) return r.files.filter(f => /\.(svg|png|webp|jpg|jpeg)$/i.test(f));
    }
  } catch (e) { console.warn(`[${DEFAULT_MODULE_ID}:ICON-CATALOG]`, e); }
  return [];
}

export async function addUserLocation(location) {
  const current = game.user?.getFlag(DEFAULT_MODULE_ID, "iconLocations") ?? [];
  const idx = current.findIndex(l => l.id === location.id);
  if (idx >= 0) current[idx] = location; else current.push(location);
  await game.user?.setFlag(DEFAULT_MODULE_ID, "iconLocations", current);
  invalidateIconCatalog();
}

export async function removeUserLocation(locationId) {
  const current = game.user?.getFlag(DEFAULT_MODULE_ID, "iconLocations") ?? [];
  const filtered = current.filter(l => l.id !== locationId);
  if (filtered.length !== current.length) {
    await game.user?.setFlag(DEFAULT_MODULE_ID, "iconLocations", filtered);
    invalidateIconCatalog();
  }
}
