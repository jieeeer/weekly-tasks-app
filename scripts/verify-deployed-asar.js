const assert = require('assert');
const asar = require('../_gitee_assets_wt/node_modules/asar');

const deployedAsar = 'E:/rj/weekly-tasks-memo/Weekly Tasks Memo/resources/app.asar';
const pkg = JSON.parse(asar.extractFile(deployedAsar, 'package.json').toString());
const main = asar.extractFile(deployedAsar, 'main.js').toString();
const renderer = asar.extractFile(deployedAsar, 'weekly-tasks.html').toString();
const petSprites = asar.listPackage(deployedAsar)
  .filter((name) => /^\\pet-[^\\]+\.webp$/.test(name));

assert.strictEqual(pkg.version, '1.4.6');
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

console.log(`deployed app.asar verified: v${pkg.version}`);
