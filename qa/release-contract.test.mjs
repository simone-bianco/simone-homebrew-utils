import assert from "node:assert/strict";
import { access, readFile, readdir, stat } from "node:fs/promises";
import { dirname, extname, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const qaDir = dirname(fileURLToPath(import.meta.url));
const root = resolve(qaDir, "..");

async function readJson(path) {
  const raw = await readFile(path);
  assert.equal(raw.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])), false, `${path} must not contain UTF-8 BOM`);
  return JSON.parse(raw.toString("utf8"));
}

async function walk(path) {
  const output = [];
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const child = resolve(path, entry.name);
    if (entry.isDirectory()) output.push(...await walk(child));
    else output.push(child);
  }
  return output;
}

const manifest = await readJson(resolve(root, "module.json"));
const pkg = await readJson(resolve(root, "package.json"));
const constants = await readFile(resolve(root, "scripts/core/constants.js"), "utf8");

assert.equal(manifest.id, "simone-homebrew");
assert.equal(manifest.type, "module");
assert.equal(manifest.title, "Simone Homebrew Utils");
assert.equal(manifest.version, "1.0.0");
assert.equal(manifest.version, pkg.version);
assert.match(constants, new RegExp(`CORE_VERSION\\s*=\\s*["']${manifest.version}["']`));
assert.equal(manifest.compatibility.minimum, "14");
assert.equal(manifest.compatibility.verified, "14");
assert.equal(manifest.library, true);
assert.deepEqual(manifest.relationships.requires, []);
assert.deepEqual(manifest.relationships.recommends, []);
assert.deepEqual(manifest.relationships.conflicts, []);
assert.match(manifest.url, /^https:\/\/github\.com\/simone-bianco\/simone-homebrew-utils$/);
assert.equal(manifest.manifest, `${manifest.url}/releases/latest/download/module.json`);
assert.equal(manifest.download, `${manifest.url}/releases/download/v${manifest.version}/simone-homebrew.zip`);
assert.equal(manifest.readme, `${manifest.url}/blob/main/README.md`);
assert.equal(manifest.changelog, `${manifest.url}/blob/main/CHANGELOG.md`);
assert.equal(manifest.license, `${manifest.url}/blob/main/LICENSE`);
assert.equal(manifest.bugs, `${manifest.url}/issues`);

for (const declared of [
  ...(manifest.esmodules ?? []),
  ...(manifest.scripts ?? []),
  ...(manifest.styles ?? []),
  ...(manifest.languages ?? []).map((entry) => entry.path),
]) {
  const declaredPath = resolve(root, declared);
  assert.equal((await stat(declaredPath)).isFile(), true, `declared manifest path missing: ${declared}`);
}

for (const path of [
  "README.md",
  "CHANGELOG.md",
  "LICENSE",
  "RELEASE.md",
  ".gitignore",
  "scripts/main.js",
  "scripts/api.js",
  "scripts/core/argon-target-tutorial.js",
  ".github/workflows/release.yml",
]) {
  const fullPath = resolve(root, path);
  await access(fullPath);
  assert.ok((await readFile(fullPath, "utf8")).trim().length > 0, `${path} must not be empty`);
}

const staticApi = await import(pathToFileURL(resolve(root, "scripts/api.js")).href);
assert.deepEqual(Object.keys(staticApi).sort(), [
  "Transaction",
  "createLogger",
  "domHelpers",
  "foundryHelpers",
  "getSetting",
  "hashHelpers",
  "registerSetting",
  "setSetting",
]);
for (const name of ["Transaction", "createLogger", "getSetting", "registerSetting", "setSetting"]) {
  assert.equal(typeof staticApi[name], "function", `static API export ${name} must be callable`);
}
for (const name of ["domHelpers", "foundryHelpers", "hashHelpers"]) {
  assert.equal(typeof staticApi[name], "object", `static API namespace ${name} must be exported`);
}

const sourceFiles = (await walk(root)).filter((path) => [".js", ".mjs"].includes(extname(path)));
assert.equal(sourceFiles.length, 95, 'reviewed release inventory including the panel workspace surface and test');
assert.ok(sourceFiles.includes(resolve(root,'scripts/core/panel-feature-window.js')));
assert.ok(sourceFiles.includes(resolve(root,'qa/panel-feature-window.test.mjs')));
assert.ok(sourceFiles.includes(resolve(root,'scripts/core/compatibility.js')));
assert.ok(sourceFiles.includes(resolve(root,'qa/compatibility.test.mjs')));
assert.ok(sourceFiles.includes(resolve(root,'scripts/app/forge-campaign-menu.mjs')));
assert.ok(sourceFiles.includes(resolve(root,'qa/forge-campaign-menu.test.mjs')));
for (const file of ['image-paths','image-roots','image-query','image-cache','image-catalog','image-thumbnails','image-upload','image-settings','image-picker'])
  assert.ok(sourceFiles.includes(resolve(root,`scripts/pickers/image/${file}.js`)),`required image-library source missing: ${file}`);
assert.ok(sourceFiles.includes(resolve(root,'scripts/pickers/image/image-native-adapter.js')),
  'required optional native FilePicker image adapter must be packaged');
for (const file of ['image-domain','image-catalog','image-upload'])
  assert.ok(sourceFiles.includes(resolve(root,`qa/${file}.test.mjs`)),`image-library QA missing: ${file}`);
assert.ok(sourceFiles.includes(resolve(root,'scripts/core/light-presentation.js')));
assert.ok(sourceFiles.includes(resolve(root,'qa/light-presentation.test.mjs')));
assert.ok(sourceFiles.includes(resolve(root,'scripts/core/video-play-compat.js')));
assert.ok(sourceFiles.includes(resolve(root,'qa/video-play-compat.test.mjs')));
assert.ok(sourceFiles.includes(resolve(root,'scripts/core/scrolling-text-compat.js')));
assert.ok(sourceFiles.includes(resolve(root,'qa/scrolling-text-compat.test.mjs')));
assert.ok(sourceFiles.includes(resolve(root,'qa/vendor-lifecycle.test.mjs')));
assert.ok(sourceFiles.includes(resolve(root, 'scripts/core/import-priority.js')));
assert.ok(sourceFiles.includes(resolve(root, 'qa/import-priority.test.mjs')));
assert.ok(sourceFiles.includes(resolve(root, 'scripts/core/target-highlight.js')));
assert.ok(sourceFiles.includes(resolve(root, 'qa/target-highlight.test.mjs')));
assert.ok(sourceFiles.includes(resolve(root, 'scripts/core/gwm-toggle-compat.js')));
  assert.ok(sourceFiles.includes(resolve(root, 'qa/gwm-toggle-compat.test.mjs')));
  assert.ok(sourceFiles.includes(resolve(root, 'scripts/core/gwm-presentation.js')));
  assert.ok(sourceFiles.includes(resolve(root, 'qa/gwm-presentation.test.mjs')));
const staticImportPattern = /(?:import|export)\s+(?:[^"']*?\s+from\s+)?["'](\.[^"']+)["']/g;
const dynamicImportPattern = /import\(\s*["'](\.[^"']+)["']\s*\)/g;
let staticImportCount = 0;
let dynamicImportCount = 0;
for (const sourcePath of sourceFiles) {
  const source = await readFile(sourcePath, "utf8");
  for (const [pattern, kind] of [[staticImportPattern, "static"], [dynamicImportPattern, "dynamic"]]) {
    pattern.lastIndex = 0;
    for (const match of source.matchAll(pattern)) {
      if (kind === "static") staticImportCount += 1;
      else dynamicImportCount += 1;
      const target = resolve(dirname(sourcePath), match[1]);
      assert.equal((await stat(target)).isFile(), true, `missing ${kind} import ${match[1]} from ${relative(root, sourcePath)}`);
      const targetRelative = relative(root, target);
      assert.equal(targetRelative.startsWith(`..${sep}`) || targetRelative === "..", false, `cross-package relative import from ${relative(root, sourcePath)} to ${match[1]}`);
    }
  }
}
assert.equal(staticImportCount, 142, "reviewed static imports including per-feature compatibility and QA");
assert.equal(dynamicImportCount, 4, "reviewed dynamic relative imports: prior 3 plus native async audio preview regression");

let moduleAssetReferences = 0;
for (const sourcePath of (await walk(root)).filter((path) => [".js", ".mjs", ".hbs", ".css"].includes(extname(path)))) {
  const source = await readFile(sourcePath, "utf8");
  for (const match of source.matchAll(/modules\/simone-homebrew\/([A-Za-z0-9_./-]+)/g)) {
    moduleAssetReferences += 1;
    const target = resolve(root, match[1]);
    assert.equal((await stat(target)).isFile(), true, `missing module asset ${match[0]} from ${relative(root, sourcePath)}`);
  }
}
assert.ok(moduleAssetReferences > 0, "package must contain module-root asset/template references to validate");

const workflow = await readFile(resolve(root, ".github/workflows/release.yml"), "utf8");
assert.match(workflow, /push:\s*\n\s*tags:\s*\n\s*-\s*["']v\*["']/);
assert.match(workflow, /node-version:\s*["']24["']/);
assert.match(workflow, /run:\s*npm test/);
assert.match(workflow, /find scripts qa -type f/);
assert.match(workflow, /npm run validate:release/);
assert.match(workflow, /\(cd dist\/package && zip -r \.\.\/simone-homebrew\.zip \.\)/);
assert.match(workflow, /cp module\.json dist\/module\.json/);
assert.match(workflow, /dist\/module\.json dist\/simone-homebrew\.zip/);
assert.match(workflow, /gh release (?:upload|create)/);
assert.match(workflow, /secrets\.FOUNDRY_RELEASE_TOKEN/);
assert.match(workflow, /publish-foundry-release\.mjs/);
const foundryPublisher = await readFile(resolve(root, ".github/scripts/publish-foundry-release.mjs"), "utf8");
assert.match(foundryPublisher, /https:\/\/foundryvtt\.com\/_api\/packages\/release_version\//);
assert.match(foundryPublisher, /"dry-run": true/);
assert.match(foundryPublisher, /retry-after/);
assert.match(foundryPublisher, /Authorization: token/);

const readme = await readFile(resolve(root, "README.md"), "utf8");
const releaseGuide = await readFile(resolve(root, "RELEASE.md"), "utf8");
const license = await readFile(resolve(root, "LICENSE"), "utf8");
assert.ok(readme.includes(manifest.manifest));
assert.ok(readme.includes("game.modules.get(\"simone-homebrew\")?.api"));
assert.ok(readme.includes("helpers.pickers"));
assert.ok(releaseGuide.includes(`v${manifest.version}`));
assert.ok(releaseGuide.includes("simone-homebrew.zip"));
assert.match(license, /Permission is granted to download, install, and use unmodified copies/);
assert.match(license, /No permission is granted to redistribute/);

if (process.env.GITHUB_REF_NAME) {
  assert.equal(process.env.GITHUB_REF_NAME, `v${manifest.version}`, "Git tag must match module version");
}

console.log("PASS simone-homebrew release contract");
