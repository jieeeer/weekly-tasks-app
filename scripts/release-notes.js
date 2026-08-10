const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const publicTypes = new Set(['feature', 'improvement', 'fix']);
const internalTypes = new Set([
  'architecture',
  'security',
  'build',
  'dependency',
  'refactor',
  'tooling',
  'test',
  'other'
]);
const internalOnlyPattern = /(?:框架|架构|重构|构建流程|打包流程|内部实现|依赖升级|安全架构|安全策略|权限模型|Electron|Node(?:\.js)?|IPC|preload|contextIsolation|nodeIntegration|CI(?:\/CD)?|refactor|framework|architecture|build pipeline)/i;
const publicStartMarker = '<!-- workbuddy:public-notes:start -->';
const publicEndMarker = '<!-- workbuddy:public-notes:end -->';

function readPackageVersion() {
  const packagePath = path.join(projectRoot, 'package.json');
  return JSON.parse(fs.readFileSync(packagePath, 'utf8')).version;
}

function getDefaultManifestPath(version = readPackageVersion()) {
  return path.join(projectRoot, 'release-notes', `v${version}.json`);
}

function loadManifest(manifestPath) {
  const resolvedPath = path.resolve(manifestPath || getDefaultManifestPath());
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`Release notes manifest not found: ${resolvedPath}`);
  }
  return {
    path: resolvedPath,
    value: JSON.parse(fs.readFileSync(resolvedPath, 'utf8'))
  };
}

function validateTextEntry(entry, allowedTypes, field, index) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    throw new Error(`${field}[${index}] must be an object`);
  }
  if (!allowedTypes.has(entry.type)) {
    throw new Error(`${field}[${index}].type is invalid: ${entry.type || ''}`);
  }
  if (typeof entry.text !== 'string' || entry.text !== entry.text.trim() || !entry.text) {
    throw new Error(`${field}[${index}].text must be a non-empty trimmed string`);
  }
  if (/\r|\n/.test(entry.text) || /^[-*+#]/.test(entry.text)) {
    throw new Error(`${field}[${index}].text must be plain single-line text`);
  }
  if (entry.text.length > 80) {
    throw new Error(`${field}[${index}].text exceeds 80 characters`);
  }
}

function validateManifest(manifest, expectedVersion = readPackageVersion()) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new Error('Release notes manifest must be an object');
  }
  if (!/^\d+\.\d+\.\d+$/.test(String(manifest.version || ''))) {
    throw new Error('Release notes version must use x.y.z format');
  }
  if (expectedVersion && manifest.version !== expectedVersion) {
    throw new Error(`Release notes version ${manifest.version} does not match package version ${expectedVersion}`);
  }
  if (!Array.isArray(manifest.publicNotes) || manifest.publicNotes.length < 1) {
    throw new Error('publicNotes must contain at least one user-visible change');
  }
  if (manifest.publicNotes.length > 8) {
    throw new Error('publicNotes cannot exceed the in-app limit of 8 entries');
  }
  if (!Array.isArray(manifest.internalChanges)) {
    throw new Error('internalChanges must be an array, even when it is empty');
  }

  const seenPublicNotes = new Set();
  manifest.publicNotes.forEach((entry, index) => {
    validateTextEntry(entry, publicTypes, 'publicNotes', index);
    if (internalOnlyPattern.test(entry.text)) {
      throw new Error(`publicNotes[${index}] contains implementation language; move it to internalChanges and describe the user outcome instead`);
    }
    const normalized = entry.text.toLocaleLowerCase();
    if (seenPublicNotes.has(normalized)) {
      throw new Error(`publicNotes[${index}] duplicates another public note`);
    }
    seenPublicNotes.add(normalized);
  });
  manifest.internalChanges.forEach((entry, index) => {
    validateTextEntry(entry, internalTypes, 'internalChanges', index);
  });

  return manifest;
}

function renderPublicNotes(manifest) {
  validateManifest(manifest);
  const lines = manifest.publicNotes.map(entry => `- ${entry.text}`);
  return [
    publicStartMarker,
    '## 更新内容',
    ...lines,
    publicEndMarker,
    ''
  ].join('\n');
}

function checkManifest(manifestPath) {
  const loaded = loadManifest(manifestPath);
  validateManifest(loaded.value);
  return loaded;
}

function main(args) {
  const command = args[0] || 'check';
  const manifestPath = args[1] || getDefaultManifestPath();
  const loaded = checkManifest(manifestPath);

  if (command === 'check') {
    console.log(`Release notes check passed: v${loaded.value.version}, ${loaded.value.publicNotes.length} public, ${loaded.value.internalChanges.length} internal`);
    console.log(`manifest=${loaded.path}`);
    return;
  }

  if (command === 'render') {
    const outputPath = path.resolve(
      args[2] || path.join(projectRoot, 'artifacts', `release-notes-v${loaded.value.version}.md`)
    );
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, renderPublicNotes(loaded.value), 'utf8');
    console.log(`Public release notes rendered: ${outputPath}`);
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`Release notes error: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = {
  publicStartMarker,
  publicEndMarker,
  getDefaultManifestPath,
  loadManifest,
  validateManifest,
  renderPublicNotes
};
