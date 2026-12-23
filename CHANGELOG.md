# Changelog

## Unreleased

- Adapt optional adapters individually to Foundry 14.370 / dnd5e 6.0.6; publish compatibility diagnostics without changing the frozen Core API contract.
- Keep GWM automation restricted to explicitly authored 2014 rules. Preserve native reaction expiry and the corrected Combat Tracker; keep unverified LOS/import adapters inactive.
- Preserve user AA settings; gate sequencing on supported providers and compatible preferences.
- Include every QA suite in `npm test`, update installed-source fixtures and report an absent optional Patreon provider as skipped.

## 1.0.0 - 2026-07-23

- Initial public Foundry VTT 14 release.
- Added stable runtime API version 1.
- Added audio, animation and icon picker integrations.
- Added transactional embedded-document helper with rollback.
- Added optional secure connector configuration UI with client-local bearer token storage.
- Added automated release validation and GitHub tag workflow.
