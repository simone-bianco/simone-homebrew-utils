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
assert.equal(registeredSettings.get("simone-homebrew.connectorHostname")?.scope, "world");
assert.equal(registeredSettings.get("simone-homebrew.connectorPort")?.scope, "world");
assert.equal(registeredSettings.get("simone-homebrew.connectorToken")?.scope, "client");
assert.equal(registeredSettings.get("simone-homebrew.connectorToken")?.config, false);
for (const name of ["setupAudioPicker", "setupAnimationPicker", "setupIconPicker"]) {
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

console.log("PASS simone-homebrew Core/API/connector/transaction");
