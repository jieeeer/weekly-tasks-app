const assert = require('assert');
const fs = require('fs');

const petFiles = [
  'pet-doraemon.webp',
  'pet-jinx.webp',
  'pet-kabi.webp',
  'pet-pikachu.webp',
  'pet-raze.webp',
  'pet-seraphine.webp',
  'pet-teemo.webp'
];

const packageJson = JSON.parse(fs.readFileSync('_gitee_assets_wt/package.json', 'utf8'));
const files = packageJson.build.files;
for (const petFile of petFiles) {
  assert(files.includes(petFile), `build.files must include ${petFile}`);
}

const petHtml = fs.readFileSync('pet.html', 'utf8');
for (const petFile of petFiles) {
  const entryPattern = new RegExp(`sprite:\\s*'${petFile.replace('.', '\\.')}'\\s*,\\s*needsDownload:\\s*false`);
  assert(entryPattern.test(petHtml), `pet.html must use bundled ${petFile}`);
}

const weeklyHtml = fs.readFileSync('weekly-tasks.html', 'utf8');
for (const petFile of petFiles) {
  const entryPattern = new RegExp(`sprite:\\s*'${petFile.replace('.', '\\.')}'\\s*,\\s*needsDownload:\\s*false`);
  assert(entryPattern.test(weeklyHtml), `weekly-tasks.html must use bundled ${petFile}`);
}

console.log('bundled pet tests passed');
