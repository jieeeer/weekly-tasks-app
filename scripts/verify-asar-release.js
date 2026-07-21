const assert = require('assert');
const asar = require('../_gitee_assets_wt/node_modules/asar');

const version = process.argv[2];
assert(version, 'Usage: node scripts/verify-asar-release.js <version>');

const asarPath = `releases/v${version}/app.asar`;
const pkg = JSON.parse(asar.extractFile(asarPath, 'package.json').toString());
const main = asar.extractFile(asarPath, 'main.js').toString();
const renderer = asar.extractFile(asarPath, 'weekly-tasks.html').toString();
const petSprites = asar.listPackage(asarPath)
  .filter((name) => /^\\pet-[^\\]+\.webp$/.test(name));

assert.strictEqual(pkg.version, version);
assert(main.includes("fs.renameSync(tmpFile, tmpAsar)"));
assert(main.includes("path.join(tmpAsar, 'package.json')"));
assert(!main.includes("path.join(tmpFile, 'package.json')"));
assert(main.includes('function shouldRejectForContentLength'));
assert(main.includes('if (!expectedBytes || encoding) return false'));
assert(main.includes('/contents/releases'));
assert(main.includes('parseGiteeReleaseDirectory'));
assert(main.includes("guardProcessStream(process.stdout, 'stdout')"));
assert(main.includes("guardProcessStream(process.stderr, 'stderr')"));
assert(main.includes("const DEFAULT_DATE_INPUT_SHORTCUT = 'F9'"));
assert(main.includes('globalShortcut.register(currentDateInputShortcut, typeCurrentDateIntoForegroundWindow)'));
assert(main.includes("ipcMain.on('update-date-input-hotkey'"));
assert(renderer.includes('id="dateInputHotkeySlot"'));
assert(renderer.includes("const DATE_INPUT_HOTKEY_STORAGE_KEY = 'date_input_hotkey_config'"));
assert(!renderer.includes('markdownPreviewBtn'));
assert.strictEqual((renderer.match(/needsDownload:\s*false/g) || []).length, 8);
assert.strictEqual(petSprites.length, 7);

console.log(`asar release ${version} verified`);
