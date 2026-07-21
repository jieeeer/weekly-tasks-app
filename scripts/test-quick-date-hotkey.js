const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const source = fs.readFileSync('main.js', 'utf8');
const renderer = fs.readFileSync('weekly-tasks.html', 'utf8');

function extractFunction(name) {
  const marker = `function ${name}`;
  const start = source.indexOf(marker);
  assert(start >= 0, `${name} is missing`);
  const braceStart = source.indexOf('{', start);
  let depth = 0;
  for (let i = braceStart; i < source.length; i++) {
    if (source[i] === '{') depth++;
    if (source[i] === '}') depth--;
    if (depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`Could not extract ${name}`);
}

const sandbox = {};
vm.runInNewContext(extractFunction('formatCompactLocalDate'), sandbox);

assert.strictEqual(
  sandbox.formatCompactLocalDate(new Date(2026, 6, 16, 23, 59, 59)),
  '20260716'
);
assert.strictEqual(
  sandbox.formatCompactLocalDate(new Date(2026, 0, 2, 0, 0, 0)),
  '20260102'
);

const shortcutSandbox = {};
vm.runInNewContext(
  "const DEFAULT_DATE_INPUT_SHORTCUT = 'F9';\n" + extractFunction('normalizeDateInputShortcut'),
  shortcutSandbox
);
assert.strictEqual(shortcutSandbox.normalizeDateInputShortcut('F8'), 'F8');
assert.strictEqual(shortcutSandbox.normalizeDateInputShortcut('f12'), 'F12');
assert.strictEqual(shortcutSandbox.normalizeDateInputShortcut('A'), 'F9');
assert.strictEqual(shortcutSandbox.normalizeDateInputShortcut('F13'), 'F9');

assert.match(source, /globalShortcut\.register\(currentDateInputShortcut, typeCurrentDateIntoForegroundWindow\)/);
assert.match(source, /ipcMain\.on\('update-date-input-hotkey'/);
assert.match(renderer, /id="dateInputHotkeySlot"/);
assert.match(renderer, /const DATE_INPUT_HOTKEY_STORAGE_KEY = 'date_input_hotkey_config'/);
assert.match(renderer, /const DATE_INPUT_ALLOWED_KEYS = new Set\(\['F1'.*'F12'\]\)/);
assert.match(renderer, /ipc\.send\('update-date-input-hotkey', config\.key\)/);
assert.match(renderer, /快速输入日期仅支持 F1-F12 功能键/);

console.log('quick date hotkey tests passed');
