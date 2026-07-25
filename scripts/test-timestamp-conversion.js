const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const renderer = fs.readFileSync('weekly-tasks.html', 'utf8');

function extractFunction(name) {
  const marker = `function ${name}`;
  const start = renderer.indexOf(marker);
  assert(start >= 0, `${name} is missing`);
  const braceStart = renderer.indexOf('{', start);
  let depth = 0;
  for (let i = braceStart; i < renderer.length; i++) {
    if (renderer[i] === '{') depth++;
    if (renderer[i] === '}') depth--;
    if (depth === 0) return renderer.slice(start, i + 1);
  }
  throw new Error(`Could not extract ${name}`);
}

const sandbox = {};
vm.runInNewContext(
  [
    extractFunction('padTimestampDatePart'),
    extractFunction('convertDateTextToTimestamp'),
    extractFunction('convertTimestampTextToStandardTime')
  ].join('\n'),
  sandbox
);

const expectedSeconds = String(
  Math.floor(new Date(2026, 6, 26, 1, 58, 4, 0).getTime() / 1000)
);

assert.strictEqual(
  sandbox.convertDateTextToTimestamp('20260726015804'),
  expectedSeconds
);
assert.strictEqual(
  sandbox.convertDateTextToTimestamp('2026-07-26 01:58:04'),
  expectedSeconds
);
assert.strictEqual(
  sandbox.convertDateTextToTimestamp('2026\\07\\26 01\\58\\04'),
  expectedSeconds
);
assert.strictEqual(
  sandbox.convertDateTextToTimestamp('日期 2026 年 07 月 26 日 01 时 58 分 04 秒'),
  expectedSeconds
);
assert.strictEqual(sandbox.convertDateTextToTimestamp('2026-07-26'), null);
assert.strictEqual(sandbox.convertDateTextToTimestamp('2026-02-30 01:58:04'), null);
assert.strictEqual(sandbox.convertDateTextToTimestamp('2026-13-26 01:58:04'), null);

assert.strictEqual(
  sandbox.convertTimestampTextToStandardTime(expectedSeconds),
  '2026-07-26 01:58:04'
);
assert.strictEqual(
  sandbox.convertTimestampTextToStandardTime(String(Number(expectedSeconds) * 1000)),
  '2026-07-26 01:58:04'
);
assert.strictEqual(sandbox.convertTimestampTextToStandardTime('123456789'), null);
assert.strictEqual(sandbox.convertTimestampTextToStandardTime('123456789012'), null);
assert.strictEqual(sandbox.convertTimestampTextToStandardTime('timestamp 1785002284'), null);

assert.match(renderer, />转时间戳<\/button>/);
assert.match(renderer, />转时间<\/button>/);
assert.match(renderer, /timestamp_hotkey_config/);
assert.match(renderer, /Ctrl<\/option>/);
assert.match(renderer, /key: '3', action: 'toTimestamp'/);
assert.match(renderer, /key: '4', action: 'toTime'/);
assert.match(renderer, /showMacAlert\('文本异常', '提示'\)/);

console.log('timestamp conversion tests passed');
