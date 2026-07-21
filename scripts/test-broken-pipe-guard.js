const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { EventEmitter } = require('events');

const source = fs.readFileSync(process.env.TEST_MAIN_JS || 'main.js', 'utf8');
const start = source.indexOf('function guardProcessStream');
assert(start >= 0, 'guardProcessStream is missing');
const end = source.indexOf("guardProcessStream(process.stdout, 'stdout')", start);
assert(end > start, 'guardProcessStream installation is missing');

const streamErrors = [];
const sandbox = {
  fs: { appendFileSync: (_file, text) => streamErrors.push(text) },
  path,
  os: { tmpdir: () => 'C:/Temp' },
  Date,
  String
};
vm.runInNewContext(source.slice(start, end), sandbox);

const stream = new EventEmitter();
sandbox.guardProcessStream(stream, 'stdout');
assert.doesNotThrow(() => stream.emit('error', Object.assign(new Error('broken pipe'), { code: 'EPIPE' })));
assert.strictEqual(streamErrors.length, 0, 'EPIPE should be ignored without another write');

assert.doesNotThrow(() => stream.emit('error', Object.assign(new Error('other failure'), { code: 'EIO' })));
assert.strictEqual(streamErrors.length, 1, 'unexpected stream errors should be recorded');
assert.match(streamErrors[0], /stdout: Error: other failure/);

assert.match(source, /guardProcessStream\(process\.stdout, 'stdout'\)/);
assert.match(source, /guardProcessStream\(process\.stderr, 'stderr'\)/);

console.log('broken pipe guard tests passed');
