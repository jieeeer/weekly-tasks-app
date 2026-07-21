const assert = require('assert');
const fs = require('fs');

const source = fs.readFileSync('main.js', 'utf8');
const start = source.indexOf('async function checkAsarUpdate()');
const end = source.indexOf('// ===== asar', start + 1);

assert(start >= 0, 'checkAsarUpdate function is missing');
assert(end > start, 'checkAsarUpdate function end marker is missing');

const body = source.slice(start, end);
const renameIndex = body.indexOf('fs.renameSync(tmpFile, tmpAsar)');
const validateIndex = body.indexOf("fs.readFileSync(path.join(tmpAsar, 'package.json'), 'utf8')");
const oldValidateIndex = body.indexOf("fs.readFileSync(path.join(tmpFile, 'package.json'), 'utf8')");

assert(renameIndex >= 0, 'downloaded .asar.tmp file must be renamed before validation');
assert(validateIndex >= 0, 'validation must read package.json from the .asar path');
assert.strictEqual(oldValidateIndex, -1, 'validation must not read package.json from .asar.tmp');
assert(renameIndex < validateIndex, 'rename must happen before package.json validation');

console.log('asar update flow test passed');
