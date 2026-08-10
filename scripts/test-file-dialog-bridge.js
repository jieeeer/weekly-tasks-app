const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const mainSource = fs.readFileSync('main.js', 'utf8');
const rendererSource = fs.readFileSync('weekly-tasks.html', 'utf8');

assert.match(mainSource, /dialog\.showOpenDialog\(\{/);
assert.match(mainSource, /dialog\.showSaveDialog\(\{/);
assert.doesNotMatch(mainSource, /dialog\.showOpenDialog\(mainWindow/);
assert.doesNotMatch(mainSource, /dialog\.showSaveDialog\(mainWindow/);

function extractFunction(name) {
  const start = rendererSource.indexOf(`async function ${name}`);
  assert(start >= 0, `${name} is missing`);
  const braceStart = rendererSource.indexOf('{', start);
  let depth = 0;
  for (let i = braceStart; i < rendererSource.length; i++) {
    if (rendererSource[i] === '{') depth++;
    if (rendererSource[i] === '}') depth--;
    if (depth === 0) return rendererSource.slice(start, i + 1);
  }
  throw new Error(`Could not extract ${name}`);
}

(async () => {
  let resolveDialog;
  let invokeCount = 0;
  const sandbox = {
    _notepadFileDialogPending: false,
    ipc: {
      invoke(channel) {
        assert.strictEqual(channel, 'file-open-text');
        invokeCount++;
        return new Promise((resolve) => { resolveDialog = resolve; });
      }
    },
    document: { getElementById() { return {}; } },
    setPlainText() {},
    saveNotepad() {},
    showMacAlert() {}
  };
  vm.runInNewContext(extractFunction('notepadOpenFile'), sandbox);

  const firstOpen = sandbox.notepadOpenFile();
  await sandbox.notepadOpenFile();
  assert.strictEqual(invokeCount, 1, 'repeated clicks must not open another native dialog');
  resolveDialog({ canceled: true });
  await firstOpen;
  assert.strictEqual(sandbox._notepadFileDialogPending, false, 'dialog guard must reset after cancel');

  const secondOpen = sandbox.notepadOpenFile();
  assert.strictEqual(invokeCount, 2, 'dialog must be available after the previous request settles');
  resolveDialog({ canceled: true });
  await secondOpen;
  console.log('file dialog bridge tests passed');
})().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
