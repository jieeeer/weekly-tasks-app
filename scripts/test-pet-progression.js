const assert = require('assert');
const PetProgression = require('../pet-progression');

assert.strictEqual(PetProgression.FOOD_ITEMS.length, 5);
assert(PetProgression.FOOD_ITEMS.every((item) => item.affection === 15));
assert(PetProgression.FOOD_ITEMS.every((item) => item.quality === 'basic' && item.qualityLabel === '初级'));

const mappedFoods = [0, 0.2, 0.4, 0.6, 0.8].map((value) => (
  PetProgression.pickFood(() => value).id
));
assert.deepStrictEqual(mappedFoods, ['cookie', 'milk', 'apple', 'sandwich', 'pudding']);

const firstOpen = PetProgression.openChest({}, { now: 1000, random: () => 0.99 });
assert.strictEqual(firstOpen.ok, true, 'the first chest must be immediately available');
assert.strictEqual(firstOpen.item.id, 'pudding');
assert.strictEqual(firstOpen.foodInventory.pudding, 1);
assert.strictEqual(firstOpen.chestNextAvailableAt, 1000 + PetProgression.CHEST_COOLDOWN_MS);

const duringCooldown = PetProgression.openChest(firstOpen, {
  now: firstOpen.chestNextAvailableAt - 1,
  random: () => 0
});
assert.strictEqual(duringCooldown.ok, false);
assert.strictEqual(duringCooldown.reason, 'cooldown');
assert.strictEqual(duringCooldown.chest.remainingMs, 1);

const afterOfflineTime = PetProgression.openChest(firstOpen, {
  now: firstOpen.chestNextAvailableAt,
  random: () => 0
});
assert.strictEqual(afterOfflineTime.ok, true, 'wall-clock cooldown must continue while the app is closed');
assert.strictEqual(afterOfflineTime.foodInventory.cookie, 1);

let feedingState = {
  foodInventory: { cookie: 60 },
  affectionByPet: { codenono: 0, raze: 0 }
};
for (let index = 0; index < 60; index += 1) {
  const result = PetProgression.feedFood(feedingState, 'codenono', 'cookie');
  assert.strictEqual(result.ok, true);
  feedingState = result;
}
assert.deepStrictEqual(PetProgression.getAffectionProgress(feedingState.affectionByPet.codenono), {
  total: 900,
  level: 10,
  current: null,
  required: null,
  isMax: true
});
assert.strictEqual(feedingState.affectionByPet.raze, 0, 'affection must remain independent per pet');
assert.strictEqual(feedingState.foodInventory.cookie, 0);

const maxLevelFeed = PetProgression.feedFood({
  foodInventory: { milk: 1 },
  affectionByPet: { codenono: 900 }
}, 'codenono', 'milk');
assert.strictEqual(maxLevelFeed.ok, false);
assert.strictEqual(maxLevelFeed.reason, 'max-level');
assert.strictEqual(maxLevelFeed.foodInventory.milk, 1, 'feeding at max level must not consume food');

const emptyFeed = PetProgression.feedFood({}, 'codenono', 'apple');
assert.strictEqual(emptyFeed.ok, false);
assert.strictEqual(emptyFeed.reason, 'empty');
assert.strictEqual(PetProgression.formatCooldown(1799001), '30:00');
assert.strictEqual(PetProgression.formatCooldown(1799000), '29:59');

console.log('pet progression tests passed');
