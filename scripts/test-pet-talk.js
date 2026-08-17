const assert = require('assert');
const PetTalk = require('../pet-talk');

assert.strictEqual(PetTalk.TALK_INTERVAL_MS, 3600000);
assert.strictEqual(PetTalk.TALK_DISPLAY_MS, 8000);
assert.strictEqual(PetTalk.TALK_MESSAGES.length, 5);
assert.strictEqual(new Set(PetTalk.TALK_MESSAGES).size, 5);

const samples = [0, 0.2, 0.4, 0.6, 0.999999];
assert.deepStrictEqual(
  samples.map((sample) => PetTalk.pickTalkMessage(() => sample)),
  PetTalk.TALK_MESSAGES,
  'five equal random ranges must map to the five talk messages'
);

let nextTimerId = 0;
const timers = new Map();
const talks = [];
const scheduler = new PetTalk.PetTalkScheduler({
  intervalMs: 100,
  random: () => 0.4,
  now: () => 12345,
  onTalk(_message, payload) { talks.push(payload); },
  setTimer(callback, delay) {
    const id = ++nextTimerId;
    timers.set(id, { callback, delay });
    return id;
  },
  clearTimer(id) { timers.delete(id); }
});

assert.strictEqual(scheduler.start(), true);
assert.strictEqual(scheduler.start(), false, 'starting twice must not create a duplicate hourly timer');
assert.strictEqual(timers.size, 1);
const firstTimer = timers.values().next().value;
assert.strictEqual(firstTimer.delay, 100);
timers.clear();
firstTimer.callback();
assert.strictEqual(talks.length, 1);
assert.strictEqual(talks[0].message, PetTalk.TALK_MESSAGES[2]);
assert.strictEqual(talks[0].durationMs, 8000);
assert.strictEqual(talks[0].triggeredAt, 12345);
assert.strictEqual(timers.size, 1, 'scheduler must queue the next hourly talk after firing');
assert.strictEqual(scheduler.stop(), true);
assert.strictEqual(timers.size, 0);
assert.strictEqual(scheduler.stop(), false);

console.log('pet talk tests passed');
