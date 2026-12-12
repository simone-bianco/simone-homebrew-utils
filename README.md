# Simone Homebrew Utils

A Foundry Virtual Tabletop 14 library module containing shared utilities used by Simone modules.

## Features

- Stable runtime API published as `game.modules.get("simone-homebrew").api`.
- Console logger, Foundry settings helpers, DOM helpers, actor/HP helpers and deterministic hashing.
- Transaction helper with rollback for embedded-document create, update and delete operations.
- Audio, animation and icon picker integrations.
- Optional connector configuration UI for a Simone Tools microservice.

## Installation

Use this manifest URL in Foundry VTT **Add-on Modules ? Install Module**:

```text
https://github.com/simone-bianco/simone-homebrew-utils/releases/latest/download/module.json
```

The GitHub release must contain both `module.json` and `simone-homebrew.zip`.

## Public API

Access the supported runtime API during or after Foundry's `init` hook:

```js
const api = game.modules.get("simone-homebrew")?.api;
const logger = api.createLogger("your-module-id");
api.settings.registerSetting("your-module-id", "enabled", {
  scope: "world",
  config: true,
  type: Boolean,
  default: true,
});
```

Available API groups:

- `createLogger(moduleId)`
- `settings.registerSetting`, `settings.getSetting`, `settings.setSetting`
- `Transaction`
- `helpers.dom`
- `helpers.foundry`
- `helpers.hash`
- `helpers.pickers`

A static ESM surface is also available at `scripts/api.js` for modules that intentionally use file imports.

## Optional connector

The connector is disabled until a GM configures a hostname. Remote hosts require HTTPS; HTTP is accepted only for localhost or private-network addresses. Credentials embedded in URLs are rejected. Bearer tokens are stored as client-scoped settings in the GM browser and are never rendered back into the settings form.

## Native panel workspace (Foundry V14)

`game.modules.get('simone-homebrew').api.panelWorkspace.createFeatureWindow` owns a single native ApplicationV2 surface. The host owns feature identity and may transfer it only after successful cleanup. Rejected cleanup blocks render and close; ownership must remain until teardown succeeds. `requestNativePopout()` (also used by the native detach header control) awaits `foundry.applications.detached.openWindow`, then adopts the existing application through native render `windowId`. Repeated requests coalesce; cancellation or timeout discards a late empty popup. A registered window ID remains reserved while its prior native open is unresolved. No additional client or direct `window.open` is used. A blocked popup leaves the feature internal. `windowRenderOptions(root)` scopes secondary dialogs to their native document.
## Compatibility

- Foundry Virtual Tabletop 14
- Module ID: `simone-homebrew`
- API version: 1

## Development

```text
npm test
npm run validate:release
```

Tagging `v1.0.0` triggers the GitHub release workflow, validates the tag against `module.json`, creates a Foundry-ready ZIP, and publishes both release assets.

## License

See [LICENSE](LICENSE).
