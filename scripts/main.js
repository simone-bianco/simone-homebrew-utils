import { createFeatureWindow, windowRenderOptions } from './core/panel-feature-window.js';
import {installCombatRenderCompatibility} from './core/combat-render-compat.js';
import {createCompatibilityDiagnostics} from './core/compatibility.js';
import {installVideoPlayCompatibility} from './core/video-play-compat.js';
import {registerImageSettings} from './pickers/image/image-settings.js';
import {installNativeImagePickerOverride} from './pickers/image/image-native-adapter.js';
import { createPickerApi } from "./core/picker-api.js";
import {registerForgeCampaignMenu} from "./app/forge-campaign-menu.mjs";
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
import { installConcentrationGuard } from "./core/concentration.js";
import { REACTION_EXPIRY_SETTING, installReactionExpiryAdapter } from "./core/reaction-expiry.js";
import { dismissArgonTargetTutorial } from "./core/argon-target-tutorial.js";
import { VISIBILITY_SETTING, installVisibilityCompatibility } from "./core/visibility-compat.js";
import { installAnimationSequencing } from "./core/animation-sequencing.js";
import { installImportPriority, installImportConsumptionGuard, importPriorityApi } from "./core/import-priority.js";
import { TARGET_HIGHLIGHT_SETTING, installTargetHighlight } from "./core/target-highlight.js";
import { installGwmToggleCompatibility } from "./core/gwm-toggle-compat.js";
import {gwmPresentationApi,installGwmPresentation} from './core/gwm-presentation.js';
import {installStatusCreationCompatibility} from './core/status-creation.js';
import {turnCostPresentationApi} from './core/turn-cost-presentation.js';
import {statusPresentationApi} from './core/status-presentation.js';
import {installScrollingTextCompatibility} from './core/scrolling-text-compat.js';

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
  image: await loadOptionalPicker("image", "./pickers/image/image-picker.js"),
});

// Versioned, visible readiness; picker implementations remain in this Core module.
const pickerApi = createPickerApi(pickerModules, {
  notify: message => globalThis.ui?.notifications?.error?.(message),
  log: (code, kind) => console.error(`${LOG_PREFIX}[PICKER] ${kind}: ${code}`),
});

let compatibility;
export function createPublicApi() {
  return Object.freeze({
    id: CORE_ID,
    version: CORE_VERSION,
    apiVersion: API_VERSION,
    panelWorkspace: Object.freeze({createFeatureWindow, windowRenderOptions}),
    createLogger: (moduleId = CORE_ID) => createLogger(moduleId),
    settings: Object.freeze({ registerSetting, getSetting, setSetting }),
    Transaction,
    importPriority: importPriorityApi,
    greatWeaponMaster:gwmPresentationApi,
    turnCosts:turnCostPresentationApi,
    effectPresentation:statusPresentationApi,
    compatibility: Object.freeze({version:1,diagnostics:()=>compatibility?.diagnostics() ?? {}}),
    helpers: Object.freeze({
      dom: Object.freeze({ ...domHelpers }),
      foundry: Object.freeze({ ...foundryHelpers }),
      hash: Object.freeze({ ...hashHelpers }),
      pickers: pickerApi,
    }),
  });
}

Hooks.once("init", () => {
  registerImageSettings();
  registerForgeCampaignMenu({game, foundry:globalThis.foundry, notify:globalThis.ui?.notifications});
  game.settings.register(CORE_ID, TARGET_HIGHLIGHT_SETTING, {
    name: "Indicatore bersaglio ad alta visibilità",
    hint: "Evidenzia i tuoi bersagli con un bordo e la scritta Selected.",
    scope: "client", config: true, type: Boolean, default: true,
    onChange: () => game.modules.get(CORE_ID)?.targetHighlight?.refresh(),
  });
  game.settings.register(CORE_ID, VISIBILITY_SETTING, {
    name: "Compatibilità visibilità Midi / Vision5e",
    hint: "Usa il calcolo LOS di Vision5e anche nei controlli Midi. Richiede Foundry 14.368, dnd5e 5.3.3, Midi 14.0.12 e Vision5e 3.2.2.",
    scope: "world", config: true, type: Boolean, default: false,
  });
  game.settings.register(CORE_ID, REACTION_EXPIRY_SETTING, {
    name: "Compatibilità scadenza reazione Midi 14.0.12",
    hint: "Affida a Midi il reset delle nuove reazioni standard, evitando la scadenza nativa concorrente. Non migra effetti esistenti.",
    scope: "world", config: true, type: Boolean, default: false,
  });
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
  const override=installNativeImagePickerOverride();
  if(override.reason==='another-picker-override')ui.notifications?.warn?.('Simone Image Picker: override nativo non attivato per conflitto con un altro modulo.');
  compatibility = createCompatibilityDiagnostics(game);
  game.modules.get(CORE_ID).compatibility = compatibility;
  compatibility.install('videoPlayback', () => installVideoPlayCompatibility());
  compatibility.install('scrollingText', () => installScrollingTextCompatibility());
  compatibility.install('combatRender', () => installCombatRenderCompatibility());
  const statusCreation = compatibility.install('statusCreation', () => installStatusCreationCompatibility());
  compatibility.install('worgSave', () => statusCreation ? true : null);
  const targetHighlight = compatibility.install('targetHighlight', () => installTargetHighlight());
  if (targetHighlight) game.modules.get(CORE_ID).targetHighlight = targetHighlight;
  installImportConsumptionGuard();
  compatibility.install('importPriority', () => installImportPriority());
  compatibility.install('animationSequencing', () => installAnimationSequencing());
  compatibility.install('gwmToggle', () => installGwmToggleCompatibility());
  const presentation = compatibility.install('effectPresentation', () => installGwmPresentation());
  compatibility.install('turnCosts', () => presentation ? true : null);
  try {
    const visibility = compatibility.install('visibility', () => installVisibilityCompatibility());
    if (visibility) game.modules.get(CORE_ID).visibilityCompatibility = visibility;
    else if (game.settings.get(CORE_ID, VISIBILITY_SETTING))
      console.warn(`${LOG_PREFIX}[VISION] Compatibility adapter inactive: installed contract does not match.`);
  } catch (error) {
    console.error(`${LOG_PREFIX}[VISION] Compatibility adapter registration failed`, error);
  }
  void dismissArgonTargetTutorial().catch(error => console.warn(`${LOG_PREFIX}[ARGON] Tutorial preference could not be applied`, error));
  compatibility.install('reactionExpiry', () => installReactionExpiryAdapter());
  const concentration=compatibility.install('concentration', () => installConcentrationGuard());
  if(concentration)game.modules.get(CORE_ID).concentrationGuard=concentration;
  console.info(`${LOG_PREFIX}[COMPATIBILITY]`, compatibility.diagnostics());
  console.log(`${LOG_PREFIX}[READY] ${CORE_ID} v${CORE_VERSION} is ready`);
});
