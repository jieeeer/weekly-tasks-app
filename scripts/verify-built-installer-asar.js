const assert = require('assert');
const asar = require('../_gitee_assets_wt/node_modules/asar');

const builtAsar = '_gitee_assets_wt/dist/win-unpacked/resources/app.asar';
const pkg = JSON.parse(asar.extractFile(builtAsar, 'package.json').toString());
const main = asar.extractFile(builtAsar, 'main.js').toString();

assert.strictEqual(pkg.version, '1.4.2');
assert(main.includes("path.join(tmpAsar, 'package.json')"));
assert(!main.includes("path.join(tmpFile, 'package.json')"));

console.log(`built installer app.asar verified: v${pkg.version}`);
