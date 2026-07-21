const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const source = fs.readFileSync(process.env.TEST_MAIN_JS || 'main.js', 'utf8');
const start = source.indexOf('function getHeaderValue');
assert(start >= 0, 'getHeaderValue helper is missing');
const end = source.indexOf('// 用 electron net 模块请求', start);
assert(end > start, 'netGet helper block end marker is missing');

const sandbox = { module: {}, console };
vm.runInNewContext(source.slice(start, end), sandbox);

assert.strictEqual(
  sandbox.shouldRejectForContentLength({ 'content-length': '933', 'content-encoding': 'gzip' }, 3399),
  false,
  'compressed responses may be decompressed by Electron before data events'
);

assert.strictEqual(
  sandbox.shouldRejectForContentLength({ 'content-length': '1000' }, 900),
  true,
  'plain responses with fewer bytes than content-length should be rejected'
);

assert.strictEqual(
  sandbox.shouldRejectForContentLength({ 'content-length': '1000' }, 1000),
  false,
  'plain responses with exact content-length should be accepted'
);

assert.strictEqual(
  sandbox.shouldRejectForContentLength({ 'content-length': '1000' }, 1100),
  false,
  'extra bytes should not be treated as an incomplete response'
);

assert.strictEqual(
  sandbox.getHeaderValue({ 'Content-Length': ['12'] }, 'content-length'),
  '12'
);

console.log('netGet content-length tests passed');
