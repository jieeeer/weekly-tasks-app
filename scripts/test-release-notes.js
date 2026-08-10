const assert = require('assert');
const {
  publicStartMarker,
  publicEndMarker,
  validateManifest,
  renderPublicNotes
} = require('./release-notes');

const validManifest = {
  version: require('../package.json').version,
  publicNotes: [
    { type: 'feature', text: 'Added a pet information panel' },
    { type: 'fix', text: 'Fixed file import becoming unresponsive' }
  ],
  internalChanges: [
    { type: 'architecture', text: 'Refactored the renderer bridge' }
  ]
};

assert.strictEqual(validateManifest(validManifest), validManifest);
const rendered = renderPublicNotes(validManifest);
assert(rendered.includes(publicStartMarker));
assert(rendered.includes(publicEndMarker));
assert(rendered.includes('Added a pet information panel'));
assert(!rendered.includes('Refactored the renderer bridge'));

assert.throws(
  () => validateManifest({
    ...validManifest,
    publicNotes: [{ type: 'improvement', text: 'Refactored the IPC framework' }]
  }),
  /implementation language/
);
assert.throws(
  () => validateManifest({
    ...validManifest,
    publicNotes: Array.from({ length: 9 }, (_, index) => ({ type: 'fix', text: `Visible fix ${index}` }))
  }),
  /cannot exceed/
);
assert.throws(
  () => validateManifest({ ...validManifest, version: '9.9.9' }),
  /does not match package version/
);

console.log('release notes workflow tests passed');
