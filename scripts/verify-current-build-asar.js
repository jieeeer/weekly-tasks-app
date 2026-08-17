const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const asar = require('../_gitee_assets_wt/node_modules/asar');

const projectRoot = path.resolve(__dirname, '..');
const archivePath = path.resolve(
  process.argv[2] || path.join(projectRoot, '_gitee_assets_wt', 'dist', 'win-unpacked', 'resources', 'app.asar')
);
const sourceFiles = [
  'main.js',
  'preload-main.js',
  'preload-pet.js',
  'pet-catalog.js',
  'pet-activity-monitor.js',
  'pet-talk.js',
  'subtask-reminder.js',
  'pet-progression.js',
  'pet-controller.js',
  'pet-state-machine.js',
  'pet-surface-layout.js',
  'weekly-tasks.html',
  'pet.html',
  'spritesheet.webp'
];

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex').toUpperCase();
}

assert(fs.existsSync(archivePath), `app.asar not found: ${archivePath}`);
const rootPackage = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
const archivePackage = JSON.parse(asar.extractFile(archivePath, 'package.json').toString('utf8'));
assert.strictEqual(archivePackage.version, rootPackage.version, 'archive package version does not match source');

for (const file of sourceFiles) {
  const source = fs.readFileSync(path.join(projectRoot, file));
  const archived = asar.extractFile(archivePath, file);
  assert.strictEqual(sha256(archived), sha256(source), `archive content mismatch: ${file}`);
}

const archiveHash = sha256(fs.readFileSync(archivePath));
console.log(`verified app.asar v${archivePackage.version}: ${sourceFiles.length} source files match`);
console.log(`path=${archivePath}`);
console.log(`size=${fs.statSync(archivePath).size}`);
console.log(`sha256=${archiveHash}`);
