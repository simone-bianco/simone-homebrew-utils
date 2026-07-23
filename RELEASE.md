# Release Guide

1. Update the version in `module.json`, `package.json`, and `scripts/core/constants.js`.
2. Update `CHANGELOG.md` and ensure the manifest `download` URL contains the same version.
3. Run `npm test` and `npm run validate:release`.
4. Commit and push only after explicit authorization.
5. Create and push a matching tag such as `v1.0.0`.
6. The GitHub workflow publishes `module.json` and `simone-homebrew.zip`.
7. Test installation from the public manifest URL in a clean Foundry VTT data path.
8. Submit the package to Foundry only after the public install/update flow succeeds.
