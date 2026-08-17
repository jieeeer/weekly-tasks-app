const assert = require('assert');
const PetActivity = require('../pet-activity-monitor');

assert.strictEqual(PetActivity.ACTIVITY_WINDOW_MS, 300000);
assert.strictEqual(PetActivity.DEFAULT_ACTIVITY_THRESHOLD, 60);
assert.strictEqual(PetActivity.PROCESSING_ANIMATION_MS, 750);

const animationGate = new PetActivity.PetActivityAnimationGate();
assert.deepStrictEqual(animationGate.getSnapshot(), {
  manualState: 'idle',
  playing: false,
  enabled: true
});
assert.strictEqual(animationGate.start(), true, 'first input starts one processing animation');
assert.strictEqual(animationGate.start(), false, 'input during playback must not restart the animation');
assert.strictEqual(animationGate.finish(), true);
assert.strictEqual(animationGate.finish(), false);
assert.strictEqual(animationGate.start(), true, 'input starts again after the previous animation finishes');
assert.strictEqual(animationGate.setManualState('waving'), 'waving');
assert.strictEqual(animationGate.start(), false, 'manual non-idle state disables input animation');
assert.strictEqual(animationGate.setManualState('idle'), 'idle');
assert.strictEqual(animationGate.start(), true, 'selecting idle restores input animation');
assert.strictEqual(animationGate.finish(), true);

const changes = [];
const interactions = [];
const monitor = new PetActivity.PetActivityMonitor({
  threshold: 2,
  windowMs: 300000,
  onActivityChange(active, snapshot) { changes.push({ active, count: snapshot.count }); },
  onInteraction(type, snapshot) { interactions.push({ type, count: snapshot.count }); }
});

assert.deepStrictEqual(monitor.recordInput('keyboard', 1000), {
  count: 1,
  threshold: 2,
  windowMs: 300000,
  active: false,
  evaluatedAt: 1000
});
assert.strictEqual(monitor.recordInput('mouse', 1001).active, false);
assert.strictEqual(monitor.recordInput('keyboard', 1002).active, true);
assert.deepStrictEqual(changes, [{ active: true, count: 3 }]);
assert.deepStrictEqual(interactions.map((item) => item.type), ['keyboard', 'mouse', 'keyboard']);

const expired = monitor.tick(301001);
assert.strictEqual(expired.count, 1);
assert.strictEqual(expired.active, false);
assert.deepStrictEqual(changes[1], { active: false, count: 1 });

const defaultMonitor = new PetActivity.PetActivityMonitor();
for (let index = 0; index < 60; index += 1) {
  assert.strictEqual(defaultMonitor.recordInput('keyboard', 10000 + index).active, false);
}
const working = defaultMonitor.recordInput('mouse', 10060);
assert.strictEqual(working.count, 61);
assert.strictEqual(working.active, true, 'working status starts only when the count exceeds 60');
assert.strictEqual(defaultMonitor.reset(10061).active, false);
assert.strictEqual(defaultMonitor.tick(10062).count, 0);

console.log('pet activity monitor tests passed');
