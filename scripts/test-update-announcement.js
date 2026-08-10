const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const mainSource = fs.readFileSync('main.js', 'utf8');
const rendererSource = fs.readFileSync('weekly-tasks.html', 'utf8');
const rendererScriptStart = rendererSource.indexOf('<script type="text/javascript">');
const rendererScriptEnd = rendererSource.lastIndexOf('</script>');
assert(rendererScriptStart >= 0 && rendererScriptEnd > rendererScriptStart, 'renderer script block is missing');
new vm.Script(
  rendererSource.slice(rendererScriptStart + '<script type="text/javascript">'.length, rendererScriptEnd),
  { filename: 'weekly-tasks-inline.js' }
);

function extractUntilNextFunction(source, name, nextName) {
  const start = source.indexOf(`function ${name}`);
  const end = source.indexOf(`function ${nextName}`, start + 1);
  assert(start >= 0, `${name} is missing`);
  assert(end > start, `${name} end marker is missing`);
  return source.slice(start, end);
}

function extractFunction(source, name) {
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

const mainSandbox = {};
vm.runInNewContext(
  extractUntilNextFunction(mainSource, 'parseReleaseNotes', 'parseGiteeReleaseDirectory'),
  mainSandbox
);

const parsedNotes = mainSandbox.parseReleaseNotes([
  { notes: '# v1.4.8\n- 新增更新公告\n* 修复 [下载提示](https://example.com)\n1. 优化后台下载\n---' }
]);
assert.strictEqual(
  JSON.stringify(parsedNotes),
  JSON.stringify(['新增更新公告', '修复 下载提示', '优化后台下载'])
);
assert.strictEqual(mainSandbox.parseReleaseNotes('').length, 0);
assert.deepStrictEqual(
  Array.from(mainSandbox.parseReleaseNotes([
    '# v2.0.0',
    '<!-- workbuddy:public-notes:start -->',
    '## Visible changes',
    '- Added a pet information panel',
    '<!-- workbuddy:public-notes:end -->',
    '## Internal changes',
    '- Refactored the IPC framework'
  ].join('\n'))),
  ['Added a pet information panel']
);
assert.strictEqual(mainSandbox.parseReleaseNotes(Array.from({ length: 10 }, (_, i) => `条目 ${i + 1}`)).length, 8);
assert.match(mainSource, /releaseNotes:\s*release\.releaseNotes\s*\|\|\s*\[\]/);
assert.match(mainSource, /releaseNotes:\s*parseReleaseNotes\(info\.releaseNotes\)/);
const trayStart = mainSource.indexOf('function createTray()');
const trayEnd = mainSource.indexOf('function showWindow()', trayStart);
const traySource = mainSource.slice(trayStart, trayEnd);
assert.match(traySource, /const result = await checkAsarVersion\(\)/);
assert.doesNotMatch(traySource, /const result = await checkAsarUpdate\(\)/);

const events = [];
const announcement = {
  classList: {
    remove(name) {
      if (name === 'show') events.push('hidden');
    }
  },
  setAttribute() {}
};
const sandbox = {
  document: {
    getElementById(id) {
      return id === 'updateAnnouncement' ? announcement : null;
    }
  },
  ipcRenderer: {
    send(channel, value) {
      events.push(`${channel}:${value}`);
    }
  },
  setTimeout(callback) {
    events.push('scheduled');
    callback();
  },
  downloadAsarUpdate(options) {
    events.push(`asar:${options.background}`);
  },
  downloadUpdate(options) {
    events.push(`installer:${options.background}`);
  },
  _updateAnnouncementAction: 'asar',
  _updateAnnouncementReturnFocus: null,
  _updateDownloadInBackground: false
};

vm.runInNewContext(
  [
    extractFunction(rendererSource, 'normalizeUpdateNotes'),
    extractFunction(rendererSource, 'hideUpdateAnnouncement'),
    extractFunction(rendererSource, 'handleUpdateAnnouncementAction')
  ].join('\n\n'),
  sandbox
);

assert.strictEqual(
  JSON.stringify(sandbox.normalizeUpdateNotes([])),
  JSON.stringify(['优化应用体验并修复已知问题'])
);

events.length = 0;
sandbox._updateAnnouncementAction = 'asar';
sandbox.handleUpdateAnnouncementAction(true);
assert.deepStrictEqual(events, ['hidden', 'scheduled', 'asar:true']);
assert(events.indexOf('hidden') < events.indexOf('asar:true'), 'announcement must hide before asar download starts');

events.length = 0;
sandbox._updateAnnouncementAction = 'installer';
sandbox.handleUpdateAnnouncementAction(true);
assert.deepStrictEqual(events, ['hidden', 'scheduled', 'installer:true']);

events.length = 0;
sandbox._updateAnnouncementAction = 'asar';
sandbox.handleUpdateAnnouncementAction(false);
assert.deepStrictEqual(events, ['hidden', 'pet-state:idle']);

assert.match(rendererSource, /class="update-announcement-dialog"/);
assert.match(rendererSource, /\.update-announcement-dialog\s*{[\s\S]*?border-radius:\s*4px/);
assert.match(rendererSource, /handleUpdateAnnouncementAction\(false\)">取消<\/button>/);
assert.match(rendererSource, /handleUpdateAnnouncementAction\(true\)">更新<\/button>/);
assert.match(rendererSource, /showUpdateAnnouncement\(_updateVersion, result\.releaseNotes, 'asar'\)/);
assert.match(rendererSource, /showUpdateAnnouncement\(_updateVersion, data\.releaseNotes, 'installer'\)/);

console.log('update announcement tests passed');
