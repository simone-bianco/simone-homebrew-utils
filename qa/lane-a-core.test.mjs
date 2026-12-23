import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const qaDir = dirname(fileURLToPath(import.meta.url));
const moduleRoot = resolve(qaDir, "..");
const hooks = new Map();
const moduleRecord = { api: null };
const registeredSettings = new Map();
const settings = new Map([
  ["simone-homebrew.connectorHostname", "localhost"],
  ["simone-homebrew.connectorPort", "3000"],
  ["simone-homebrew.connectorToken", "stored-secret"],
]);

globalThis.Hooks = {
  on(name, callback) { hooks.set(name, callback); return name; },
  callAll(name, ...args) { hooks.get(name)?.(...args); },
  once(name, callback) {
    hooks.set(name, callback);
  },
};
globalThis.game = {
  modules: new Map([["simone-homebrew", moduleRecord]]),
  settings: {
    register(namespace, key, config) { registeredSettings.set(`${namespace}.${key}`, config); },
    registerMenu() {},
    get(namespace, key) {
      return settings.get(`${namespace}.${key}`) ?? "";
    },
    async set(namespace, key, value) {
      settings.set(`${namespace}.${key}`, value);
    },
  },
  user: {
    getFlag() { return []; },
    async setFlag() {},
  },
};
globalThis.ui = { notifications: { info() {}, warn() {}, error() {} } };
class ApplicationV2 {
  async _prepareContext() { return {}; }
  _onRender() {}
  _onClose() {}
}
globalThis.foundry = {
  applications: {
    api: {
      ApplicationV2,
      HandlebarsApplicationMixin: (Base) => class extends Base {},
    },
  },
};

const connectorUrl = pathToFileURL(resolve(moduleRoot, "scripts/app/connector-config.mjs")).href;
const { buildBaseUrl, resolveConnectorToken, ConnectorConfig } = await import(connectorUrl);
assert.equal(buildBaseUrl("localhost", "3000"), "http://localhost:3000");
assert.equal(buildBaseUrl("localhost:3000", ""), "http://localhost:3000");
assert.equal(buildBaseUrl("127.0.0.1", "3001"), "http://127.0.0.1:3001");
assert.equal(buildBaseUrl("10.0.0.5", ""), "http://10.0.0.5");
assert.equal(buildBaseUrl("172.16.1.5", ""), "http://172.16.1.5");
assert.equal(buildBaseUrl("172.31.255.5", ""), "http://172.31.255.5");
assert.equal(buildBaseUrl("192.168.1.5", ""), "http://192.168.1.5");
assert.equal(buildBaseUrl("api.example.test", ""), "https://api.example.test");
assert.equal(buildBaseUrl("https://api.example.test/path", "8443"), "https://api.example.test:8443");
assert.throws(() => buildBaseUrl("http://api.example.test", ""), /require HTTPS/);
assert.throws(() => buildBaseUrl("http://172.15.1.5", ""), /require HTTPS/);
assert.throws(() => buildBaseUrl("http://172.32.1.5", ""), /require HTTPS/);
assert.throws(() => buildBaseUrl("https://user:secret@example.test", ""), /must not include credentials/);
assert.throws(() => buildBaseUrl("localhost", "0"), /1 to 65535/);
assert.throws(() => buildBaseUrl("localhost", "70000"), /1 to 65535/);
assert.throws(() => buildBaseUrl("localhost", "1.5"), /1 to 65535/);
for (const unsupported of ["ftp://example.test", "file://server/path", "custom+saf://service"]) {
  assert.throws(() => buildBaseUrl(unsupported, ""), /Only HTTP and HTTPS/, unsupported);
}
assert.equal(resolveConnectorToken({ enteredToken: "", storedToken: "stored-secret" }), "stored-secret");
assert.equal(resolveConnectorToken({ enteredToken: "new-secret", storedToken: "stored-secret" }), "new-secret");
assert.equal(resolveConnectorToken({ enteredToken: "new-secret", storedToken: "stored-secret", clearToken: true }), "");
const connectorContext = await new ConnectorConfig()._prepareContext({});
assert.equal(connectorContext.hostname, "localhost");
assert.equal(connectorContext.port, "3000");
assert.equal(connectorContext.token, "", "stored bearer token must not enter the render context");
assert.equal(connectorContext.hasStoredToken, true);

const template = await readFile(resolve(moduleRoot, "templates/connector-config.hbs"), "utf8");
assert.ok(!template.includes('value="{{token}}"'), "stored token must not be rendered into the form");
assert.ok(template.includes('value=""'), "token input must render empty");
assert.ok(template.includes('name="clearToken"'), "stored token must have an explicit clear action");

await import(pathToFileURL(resolve(moduleRoot, "scripts/main.js")).href);
assert.equal(typeof hooks.get("init"), "function");
hooks.get("init")();
assert.equal(typeof hooks.get('updateUser'),'function');
let imagePolicyChanges=0;
hooks.set('simoneImageLibrariesChanged',()=>imagePolicyChanges++);
game.user.id='qa-current-user';
hooks.get('updateUser')({id:'another-user'},{permissions:{FILES_BROWSE:false}});
assert.equal(imagePolicyChanges,0);
hooks.get('updateUser')({id:game.user.id},{permissions:{FILES_BROWSE:false}});
assert.equal(imagePolicyChanges,1,'own permission revocation must invalidate image projections');
delete game.user.id;hooks.delete('simoneImageLibrariesChanged');
assert.equal(moduleRecord.api?.id, "simone-homebrew");
assert.equal(moduleRecord.api?.version, "1.0.0");
assert.equal(moduleRecord.api?.apiVersion, 1);
assert.equal(typeof moduleRecord.api?.createLogger, "function");
assert.equal(typeof moduleRecord.api?.settings?.registerSetting, "function");
assert.equal(typeof moduleRecord.api?.settings?.getSetting, "function");
assert.equal(typeof moduleRecord.api?.settings?.setSetting, "function");
assert.equal(typeof moduleRecord.api?.Transaction, "function");
assert.ok(Object.isFrozen(moduleRecord.api.settings), "settings API must be frozen");
assert.ok(Object.isFrozen(moduleRecord.api.helpers), "helpers API must be frozen");
for (const group of ["dom", "foundry", "hash", "pickers"]) {
  assert.ok(Object.isFrozen(moduleRecord.api.helpers[group]), `${group} helper API must be frozen`);
}
assert.equal(globalThis.simoneHomebrew?.api, moduleRecord.api);
assert.ok(Object.isFrozen(moduleRecord.api));
assert.equal(moduleRecord.api.compatibility.version, 1);
assert.ok(Object.isFrozen(moduleRecord.api.compatibility));
// Exercise the actual ready lifecycle with unavailable optional APIs. No world
// Documents exist in this fixture; an optional adapter cannot break shared Core.
game.version='14.370';game.system={id:'dnd5e',version:'6.0.6'};
hooks.get('ready')();
const compatibility=moduleRecord.api.compatibility.diagnostics();
assert.equal(compatibility.concentration.installed,false);
assert.match(compatibility.concentration.reason,/midi-qol/);
assert.equal(compatibility.combatRender.installed,false);
assert.match(compatibility.combatRender.reason,/Fixed in Foundry/);
assert.equal(typeof moduleRecord.api.Transaction,'function');
assert.equal(globalThis.simoneHomebrew.api,moduleRecord.api);
assert.equal(registeredSettings.get("simone-homebrew.connectorHostname")?.scope, "world");
assert.equal(registeredSettings.get("simone-homebrew.connectorPort")?.scope, "world");
assert.equal(registeredSettings.get("simone-homebrew.connectorToken")?.scope, "client");
assert.equal(registeredSettings.get("simone-homebrew.connectorToken")?.config, false);
for (const name of ["setupAudioPicker", "setupAnimationPicker", "getAnimationCatalog", "invalidateAnimationCatalog", "setupIconPicker"]) {
  assert.equal(typeof moduleRecord.api.helpers.pickers[name], "function", `${name} API must be published during init`);
}

let immediatePickerQueries = 0;
const emptyContainer = {
  querySelector() { immediatePickerQueries += 1; return null; },
  querySelectorAll() { immediatePickerQueries += 1; return []; },
};
const pickerCalls = [
  moduleRecord.api.helpers.pickers.setupAudioPicker(emptyContainer, { callerModuleId: "qa" }),
  moduleRecord.api.helpers.pickers.setupAnimationPicker(emptyContainer),
  moduleRecord.api.helpers.pickers.setupIconPicker(emptyContainer),
];
for (const result of pickerCalls) {
  assert.equal(result, undefined, "frozen picker API must retain its synchronous undefined return value");
  assert.equal(result instanceof Promise, false, "frozen picker API must not return a Promise");
}
assert.ok(immediatePickerQueries > 0, "picker integrations must execute before the public call returns");

const { Transaction } = await import(pathToFileURL(resolve(moduleRoot, "scripts/core/transaction.js")).href);

function applyUpdate(target, update) {
  for (const [path, value] of Object.entries(update)) {
    if (path.startsWith("-=")) {
      delete target[path.slice(2)];
      continue;
    }
    const segments = path.split(".");
    let cursor = target;
    for (const segment of segments.slice(0, -1)) cursor = cursor[segment] ??= {};
    const last = segments.at(-1);
    if (last.startsWith("-=")) delete cursor[last.slice(2)];
    else cursor[last] = value;
  }
}

function createParent({ failRollbackDelete = false } = {}) {
  const documents = new Map([["old-id", { _id: "old-id", name: "Old" }]]);
  return {
    documents,
    async createEmbeddedDocuments(_documentName, data, options = {}) {
      return data.map((source, index) => {
        const id = options.keepId ? (source._id ?? source.id) : `new-${index}`;
        const document = { ...structuredClone(source), id, _id: id };
        documents.set(id, document);
        return document;
      });
    },
    async deleteEmbeddedDocuments(_documentName, ids) {
      if (failRollbackDelete && ids.includes("new-0")) throw new Error("rollback delete failed");
      ids.forEach((id) => documents.delete(id));
      return ids;
    },
  };
}

const parent = createParent();
const collection = { parent, documentName: "Item" };
const updateDocument = {
  _source: { name: "Before", system: { value: 1 } },
  name: "Before",
  system: { value: 1 },
  async update(update) {
    applyUpdate(this, update);
    return this;
  },
};
const deletedDocument = {
  id: "old-id",
  parent,
  documentName: "Item",
  toObject: () => ({ _id: "old-id", name: "Old" }),
};
const failingDocument = {
  _source: { name: "Failure" },
  async update() { throw new Error("primary failure"); },
};
const transaction = new Transaction();
transaction
  .addCreate(collection, { name: "Created" })
  .addUpdate(updateDocument, { name: "After", "system.value": 2, "system.createdByQa": 5 })
  .addDelete(deletedDocument)
  .addUpdate(failingDocument, { name: "Never" });
await assert.rejects(transaction.commit(), /primary failure/);
assert.equal(parent.documents.has("new-0"), false, "created document must be removed by rollback");
assert.equal(parent.documents.has("old-id"), true, "deleted document must be restored with its id");
assert.equal(updateDocument.name, "Before");
assert.equal(updateDocument.system.value, 1);
assert.equal("createdByQa" in updateDocument.system, false, "rollback must delete keys that did not previously exist");
await transaction.rollback();

const rollbackFailParent = createParent({ failRollbackDelete: true });
const rollbackFailTransaction = new Transaction();
rollbackFailTransaction
  .addCreate({ parent: rollbackFailParent, documentName: "Item" }, { name: "Created" })
  .addUpdate(failingDocument, { name: "Never" });
await assert.rejects(
  rollbackFailTransaction.commit(),
  (error) => error instanceof AggregateError && error.errors.length === 2
);

const previousSequencer = globalThis.Sequencer;
const visualA = "modules/jb2a_patreon/Library/Generic/Marker/OnTokenMask01_01_Regular_Yellow02_Loop_300x300.webm";
const visualB = "modules/eskie-effects/assets/spells/arcane_hand/human_01_idle_rainbow.webm";
const visualC = "modules/future-fx/Library/Necromancy/Shadow_Burst_Blue_01.webm";
const databaseEntries = new Map([
  ["jb2a.markers.on_token_mask.loop.01.yellow02", { file: visualA }],
  ["jb2a.markers.yellow_alias", [visualA]],
  ["eskie.spells.arcane_hand.human.rainbow", visualB],
  ["futurefx.necromancy.shadow_burst.blue", { file: visualC }],
  ["psfx.sounds.boom", { file: "modules/psfx/audio/boom.ogg" }],
]);
globalThis.Sequencer = {
  Database: {
    publicFlattenedEntries: [...databaseEntries.keys()],
    getEntry(path) { return databaseEntries.get(path); },
  },
};
game.modules.set("jb2a_patreon", { id: "jb2a_patreon", title: "JB2A - Patreon" });
game.modules.set("eskie-effects", { id: "eskie-effects", title: "Eskie Effects" });
const collectorUrl = pathToFileURL(resolve(moduleRoot, "scripts/pickers/animation/animation-catalog-collectors.js")).href;
const utilsUrl = pathToFileURL(resolve(moduleRoot, "scripts/pickers/animation/animation-catalog-utils.js")).href;
const { collectSequencerVisualEffects } = await import(collectorUrl);
const { matchesEffectSearch } = await import(utilsUrl);
const visualEffects = collectSequencerVisualEffects(new Set());
assert.equal(visualEffects.length, 3, "all visual roots must be indexed while audio-only roots stay excluded");
const marker = visualEffects.find(effect => effect.filePath === visualA);
assert.ok(marker, "JB2A marker must be present");
assert.deepEqual(marker.databasePaths.sort(), ["jb2a.markers.on_token_mask.loop.01.yellow02", "jb2a.markers.yellow_alias"].sort(), "duplicate database aliases must collapse into one media card");
assert.equal(matchesEffectSearch(marker, "on token mask yellow02"), true, "database path aliases must be searchable");
assert.equal(matchesEffectSearch(marker, "marker regular yellow02 loop"), true, "human filename tokens must be searchable");
assert.equal(matchesEffectSearch(visualEffects.find(effect => effect.filePath === visualB), "arcane hand human rainbow"), true, "Eskie filename/folder tokens must be searchable");
assert.equal(matchesEffectSearch(visualEffects.find(effect => effect.filePath === visualC), "necromancy shadow burst blue"), true, "future visual roots must be indexed without a whitelist");
const animationIntegration = await readFile(resolve(moduleRoot, "scripts/pickers/animation/animation-picker-integration.js"), "utf8");
assert.doesNotMatch(animationIntegration, /filterTags|filter\s*:\s*\{\s*tags/, "shared AnimationPicker 'All' must not be restricted to ring/token/buff tags");
assert.match(animationIntegration, /currentInput\?\.value[\s\S]*pickerEffect[\s\S]*filePath \|\| parsed\.jb2aPath/, "animation picker must reconcile live hidden state and structured persisted identity");
const iconCatalogUrl = pathToFileURL(resolve(moduleRoot, "scripts/pickers/icon/icon-catalog.js")).href;
const { buildUniqueIconIds, makeUserLocationId: makeIconLocationId, sameLocationPath: sameIconLocationPath } = await import(iconCatalogUrl);
assert.deepEqual(buildUniqueIconIds([
  "icons/commodities/materials/feather-red-.webp",
  "icons/commodities/materials/feather-red.webp",
], "default"), [
  "default:icons-commodities-materials-feather-red-webp",
  "default:icons-commodities-materials-feather-red-webp~2",
], "only colliding icon IDs receive stable suffixes");
assert.notEqual(makeIconLocationId("Data/ICONS/Fire+FX/"), makeIconLocationId("Data/icons/Fire FX/"), "custom icon folders with the same lossy slug need distinct IDs");
assert.equal(sameIconLocationPath("Data/ICONS/Fire/", "data/icons/fire"), true, "re-adding the same legacy custom icon folder must reuse its existing ID");
const iconIntegration = await readFile(resolve(moduleRoot, "scripts/pickers/icon/icon-picker-integration.js"), "utf8");
assert.match(iconIntegration, /hiddenInput\?\.value \|\| textInput\?\.value \|\| btn\.dataset\.pickerValue/, "icon picker must read the live field before stale dataset state");
globalThis.Sequencer = previousSequencer;

const audioHelpersUrl = pathToFileURL(resolve(moduleRoot, "scripts/pickers/audio/audio-picker-helpers.js")).href;
const { autoSelectCurrent, normalizeAudioPath, buildCurrentSelectionLocation } = await import(audioHelpersUrl);
const hydratedSounds = Array.from({ length: 40 }, (_, index) => ({
  id: `psfx-${index}`,
  path: `modules/psfx/library/spells/track ${index}.ogg`,
}));
const hydratedCatalog = { locations: [
  { id: "default", sounds: [{ id: "default-0", path: "sounds/dice.wav" }] },
  { id: "psfx", sounds: hydratedSounds },
] };
assert.equal(normalizeAudioPath("https://localhost/modules/psfx/library/spells/track%2033.ogg?cache=1"), "modules/psfx/library/spells/track 33.ogg");
const audioSelection = autoSelectCurrent(hydratedCatalog, "/modules\\psfx\\library\\spells\\track 33.ogg", null, 16);
assert.deepEqual(audioSelection, { activeCategory: "psfx", page: 2, selectedId: "psfx-33", found: true }, "current Spell Forge sound must open its source tab/page and selected card");
assert.equal(autoSelectCurrent({ locations: hydratedCatalog.locations.slice(0, 1) }, hydratedSounds[33].path, null, 16).found, false, "pre-hydration miss must remain retryable");
const externalPath = "modules/future-sounds/assets/unknown-hit.mp3";
const currentLocation = buildCurrentSelectionLocation(externalPath);
assert.equal(currentLocation?.id, "current-selection");
assert.equal(currentLocation?.sounds?.[0]?.path, externalPath, "an authored external path must stay selectable even if no provider catalog knows it yet");
assert.deepEqual(autoSelectCurrent({ locations: [currentLocation] }, externalPath, null, 16), { activeCategory: "current-selection", page: 0, selectedId: `current-selection:${externalPath}`, found: true });
const audioCatalogSource = await readFile(resolve(moduleRoot, "scripts/pickers/audio/audio-catalog.js"), "utf8");
assert.match(audioCatalogSource, /modules\/dnd5e-animations\/assets\/sounds/, "D&D 5e Animations audio library must be hydrated into the shared picker");
assert.match(audioCatalogSource, /const MODULE_ID = "simone-homebrew"/);
assert.match(audioCatalogSource, /LEGACY_MODULE_ID = "simone-aura-forge"/);
assert.match(audioCatalogSource, /game\.user\?\.flags\?\.\[LEGACY_MODULE_ID\]\?\.audioLocations/, "legacy custom audio folders must remain readable without an active Aura Forge scope");
const audioUtilsUrl = pathToFileURL(resolve(moduleRoot, "scripts/pickers/audio/audio-catalog-utils.js")).href;
const { buildLocation: buildAudioLocation, makeUserLocationId: makeAudioLocationId, sameLocationPath: sameAudioLocationPath } = await import(audioUtilsUrl);
const collidingAudio = buildAudioLocation("default", "Core", "sounds", false, ["sounds/lock.wav", "sounds/doors/wood/lock.ogg"]);
assert.deepEqual(collidingAudio.sounds.map(sound => sound.id), ["default:lock", "default:lock~2"], "audio IDs must disambiguate duplicate filenames without changing the first historical ID");
assert.notEqual(makeAudioLocationId("Data/SOUNDS/Fire+FX/"), makeAudioLocationId("Data/sounds/Fire FX/"), "custom audio folders with the same lossy slug need distinct IDs");
assert.equal(sameAudioLocationPath("Data/SOUNDS/Fire/", "data/sounds/fire"), true, "re-adding the same legacy custom audio folder must reuse its existing ID");
const audioPickerSource = await readFile(resolve(moduleRoot, "scripts/pickers/audio/audio-picker.js"), "utf8");
assert.match(audioPickerSource, /if \(selection\.found\)[\s\S]*#autoSelectDone = true[\s\S]*else if \(this\.#hydrationComplete\)/, "AudioPicker must not finish auto-selection before async hydration can find the current sound");
const audioIntegration = await readFile(resolve(moduleRoot, "scripts/pickers/audio/audio-picker-integration.js"), "utf8");
assert.match(audioIntegration, /hiddenInput\?\.value \|\| button\.dataset\.pickerValue/, "Spell Forge live hidden audio value must override stale button dataset state");

console.log("PASS simone-homebrew Core/API/connector/transaction/picker catalog/audio current selection");
