const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

const source = fs.readFileSync(process.env.TEST_MAIN_JS || 'main.js', 'utf8');
function extractFunction(name) {
  const marker = `function ${name}`;
  const start = source.indexOf(marker);
  assert(start >= 0, `${name} is not defined`);
  const braceStart = source.indexOf('{', start);
  let depth = 0;
  for (let i = braceStart; i < source.length; i++) {
    if (source[i] === '{') depth++;
    if (source[i] === '}') depth--;
    if (depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`Could not extract ${name}`);
}

const sandbox = {
  module: {},
  console,
  ASAR_ASSET_NAME: 'app.asar',
  GITEE_REPO: 'example/repo',
  GITEE_TOKEN: '',
  GITEE_ASSETS_REF: ''
};
vm.runInNewContext([
  extractFunction('appendQuery'),
  extractFunction('compareVersions'),
  extractFunction('getGiteeAssetRef'),
  extractFunction('getGiteeContentApiUrl'),
  extractFunction('parseGiteeReleaseDirectory'),
  extractFunction('buildAsarDownloadCandidates')
].join('\n\n'), sandbox);

function assertJsonEqual(actual, expected) {
  assert.strictEqual(JSON.stringify(actual), JSON.stringify(expected));
}

const githubRelease = {
  candidates: [
    {
      source: 'GitHub official',
      kind: 'github',
      assetUrl: 'https://github.com/example/repo/releases/download/v1.4.0/app.asar'
    }
  ]
};

let candidates = sandbox.buildAsarDownloadCandidates(githubRelease, '');
assertJsonEqual(candidates.map(item => item.name), ['GitHub official']);
assert.strictEqual(candidates[0].url, githubRelease.candidates[0].assetUrl);

candidates = sandbox.buildAsarDownloadCandidates(githubRelease, 'https://mirror.example/');
assertJsonEqual(candidates.map(item => item.name), ['GitHub mirror', 'GitHub official']);
assert.strictEqual(candidates[0].url, 'https://mirror.example/https://github.com/example/repo/releases/download/v1.4.0/app.asar');
assert.strictEqual(candidates[1].url, githubRelease.candidates[0].assetUrl);

const giteeRelease = {
  candidates: [
    {
      source: 'Gitee contents API',
      kind: 'gitee-api',
      assetUrl: 'https://gitee.com/api/v5/repos/example/repo/contents/releases/v1.4.0/app.asar'
    }
  ]
};
candidates = sandbox.buildAsarDownloadCandidates(giteeRelease, '');
assertJsonEqual(candidates, [
  {
    name: 'Gitee contents API',
    url: giteeRelease.candidates[0].assetUrl,
    apiContent: true
  }
]);

const giteeDirRelease = sandbox.parseGiteeReleaseDirectory([
  { name: 'v1.3.22', type: 'dir' },
  { name: 'notes', type: 'dir' },
  { name: 'v1.4.3', type: 'dir' },
  { name: 'v1.4.2', type: 'dir' }
]);
assert.strictEqual(giteeDirRelease.version, '1.4.3');
assert.match(giteeDirRelease.assetUrl, /contents\/releases%2Fv1\.4\.3%2Fapp\.asar/);
assert.match(giteeDirRelease.assetUrl, /ref=update-assets-v1\.4\.3/);

console.log('update source candidate tests passed');
