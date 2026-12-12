import { createFeatureWindow, windowRenderOptions } from './core/panel-feature-window.js';
import {
  CORE_ID,
  CORE_VERSION,
  CONNECTOR_HOSTNAME,
  CONNECTOR_PORT,
  CONNECTOR_TOKEN,
} from "./core/constants.js";
import * as domHelpers from "./core/dom-helpers.js";
import * as foundryHelpers from "./core/foundry-helpers.js";
import * as hashHelpers from "./core/hash.js";
import { createLogger } from "./core/logger.js";
import { getSetting, registerSetting, setSetting } from "./core/settings-base.js";
import { Transaction } from "./core/transaction.js";

export const API_VERSION = 1;
const LOG_PREFIX = `[${CORE_ID.toUpperCase()}]`;

async function registerConnectorSettings() {
  registerSetting(CORE_ID, CONNECTOR_HOSTNAME, {
    name: "Connector Hostname",
    hint: "The hostname or IP address of the Simone Tools microservice.",
    scope: "world",
    config: false,
    type: String,
    default: "",
  });
  registerSetting(CORE_ID, CONNECTOR_PORT, {
    name: "Connector Port",
    hint: "Optional port number for the microservice.",
    scope: "world",
    config: false,
    type: String,
    default: "",
  });
  registerSetting(CORE_ID, CONNECTOR_TOKEN, {
    name: "Connector Token",
    hint: "Bearer authentication token stored only in this GM browser.",
    scope: "client",
    config: false,
    type: String,
    default: "",
  });

  const { ConnectorConfig } = await import("./app/connector-config.mjs");
  game.settings.registerMenu(CORE_ID, "connectorSettings", {
    name: "Simone Tools Connector",
    label: "Configure Connector",
    hint: "Configure hostname, port, and token for the Simone Tools microservice, and test the connection.",
    icon: "fa-solid fa-plug",
    type: ConnectorConfig,
    restricted: true,
  });
}

async function loadOptionalPicker(name, path) {
  try {
    return await import(path);
  } catch (error) {
    console.error(`${LOG_PREFIX}[PICKER] Optional ${name} picker failed to load`, error);
    return null;
  }
}

const pickerModules = Object.freeze({
  audio: await loadOptionalPicker("audio", "./pickers/audio/audio-picker-integration.js"),
  animation: await loadOptionalPicker("animation", "./pickers/animation/animation-picker-integration.js"),
  icon: await loadOptionalPicker("icon", "./pickers/icon/icon-picker-integration.js"),
});

function invokeOptionalPicker(name, exportName, args) {
  const pickerModule = pickerModules[name];
  if (!pickerModule) return;
  try {
    pickerModule[exportName](...args);
  } catch (error) {
    console.error(`${LOG_PREFIX}[PICKER] Optional ${name} picker failed`, error);
  }
}

function setupAudioPicker(container, options = {}) {
  invokeOptionalPicker("audio", "setupAudioPicker", [container, options]);
}
function setupAnimationPicker(container) {
  invokeOptionalPicker("animation", "setupAnimationPicker", [container]);
}
function setupIconPicker(container) {
  invokeOptionalPicker("icon", "setupIconPicker", [container]);
}

export function createPublicApi() {
  return Object.freeze({
    id: CORE_ID,
    version: CORE_VERSION,
    apiVersion: API_VERSION,
    panelWorkspace: Object.freeze({createFeatureWindow, windowRenderOptions}),
    createLogger: (moduleId = CORE_ID) => createLogger(moduleId),
    settings: Object.freeze({ registerSetting, getSetting, setSetting }),
    Transaction,
    helpers: Object.freeze({
      dom: Object.freeze({ ...domHelpers }),
      foundry: Object.freeze({ ...foundryHelpers }),
      hash: Object.freeze({ ...hashHelpers }),
      pickers: Object.freeze({ setupAudioPicker, setupAnimationPicker, setupIconPicker }),
    }),
  });
}

Hooks.once("init", () => {
  console.log(`${LOG_PREFIX}[INIT] Booting ${CORE_ID} v${CORE_VERSION}`);
  const api = createPublicApi();
  const mod = game.modules.get(CORE_ID);
  if (mod) mod.api = api;
  globalThis.simoneHomebrew = Object.freeze({ api });
  console.log(`${LOG_PREFIX}[API] API v${API_VERSION} published during init`);

  void registerConnectorSettings().catch((error) => {
    console.error(`${LOG_PREFIX}[CONNECTOR] Optional connector settings failed to register`, error);
  });
});

Hooks.once("ready", () => {
  console.log(`${LOG_PREFIX}[READY] ${CORE_ID} v${CORE_VERSION} is ready`);
});
