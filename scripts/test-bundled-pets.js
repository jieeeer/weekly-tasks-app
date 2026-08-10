const assert = require('assert');
const fs = require('fs');
const PetCatalog = require('../pet-catalog');

const petFiles = PetCatalog.PETS.filter((pet) => pet.id !== 'codenono').map((pet) => pet.sprite);

const packageJson = JSON.parse(fs.readFileSync('_gitee_assets_wt/package.json', 'utf8'));
const files = packageJson.build.files;
for (const petFile of petFiles) {
  assert(files.includes(petFile), `build.files must include ${petFile}`);
}

const petHtml = fs.readFileSync('pet.html', 'utf8');
assert(petHtml.includes('<script src="pet-catalog.js"></script>'), 'pet.html must load the shared pet catalog');

const weeklyHtml = fs.readFileSync('weekly-tasks.html', 'utf8');
assert(weeklyHtml.includes('<script src="pet-catalog.js"></script>'), 'weekly-tasks.html must load the shared pet catalog');
assert.strictEqual(new Set(PetCatalog.PETS.map((pet) => pet.id)).size, PetCatalog.PETS.length, 'pet ids must be unique');

console.log('bundled pet tests passed');
