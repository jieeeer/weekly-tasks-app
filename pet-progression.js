(function exposePetProgression(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.WorkBuddyPetProgression = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createPetProgression() {
  const CHEST_COOLDOWN_MS = 30 * 60 * 1000;
  const AFFECTION_PER_FOOD = 15;
  const AFFECTION_PER_LEVEL = 100;
  const MAX_LEVEL = 10;
  const MAX_AFFECTION = (MAX_LEVEL - 1) * AFFECTION_PER_LEVEL;

  const FOOD_ITEMS = Object.freeze([
    Object.freeze({ id: 'cookie', name: '\u66f2\u5947', icon: '\ud83c\udf6a', quality: 'basic', qualityLabel: '\u521d\u7ea7', affection: AFFECTION_PER_FOOD }),
    Object.freeze({ id: 'milk', name: '\u725b\u5976', icon: '\ud83e\udd5b', quality: 'basic', qualityLabel: '\u521d\u7ea7', affection: AFFECTION_PER_FOOD }),
    Object.freeze({ id: 'apple', name: '\u82f9\u679c', icon: '\ud83c\udf4e', quality: 'basic', qualityLabel: '\u521d\u7ea7', affection: AFFECTION_PER_FOOD }),
    Object.freeze({ id: 'sandwich', name: '\u4e09\u660e\u6cbb', icon: '\ud83e\udd6a', quality: 'basic', qualityLabel: '\u521d\u7ea7', affection: AFFECTION_PER_FOOD }),
    Object.freeze({ id: 'pudding', name: '\u5e03\u4e01', icon: '\ud83c\udf6e', quality: 'basic', qualityLabel: '\u521d\u7ea7', affection: AFFECTION_PER_FOOD })
  ]);

  const FOOD_BY_ID = Object.freeze(FOOD_ITEMS.reduce(function indexFoods(result, item) {
    result[item.id] = item;
    return result;
  }, {}));

  function normalizeCount(value) {
    const count = Math.floor(Number(value));
    return Number.isFinite(count) ? Math.max(0, count) : 0;
  }

  function normalizeAffection(value) {
    const affection = Math.floor(Number(value));
    return Number.isFinite(affection) ? Math.min(MAX_AFFECTION, Math.max(0, affection)) : 0;
  }

  function normalizeFoodInventory(value) {
    const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    return FOOD_ITEMS.reduce(function copyInventory(result, item) {
      result[item.id] = normalizeCount(source[item.id]);
      return result;
    }, {});
  }

  function normalizeAffectionByPet(value, petIds) {
    const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const ids = Array.isArray(petIds) ? petIds : Object.keys(source);
    return ids.reduce(function copyAffection(result, petId) {
      const id = String(petId || '');
      if (id) result[id] = normalizeAffection(source[id]);
      return result;
    }, {});
  }

  function normalizeNextAvailableAt(value) {
    const timestamp = Math.floor(Number(value));
    return Number.isFinite(timestamp) && timestamp > 0 ? timestamp : null;
  }

  function getAffectionProgress(value) {
    const total = normalizeAffection(value);
    if (total >= MAX_AFFECTION) {
      return Object.freeze({ total, level: MAX_LEVEL, current: null, required: null, isMax: true });
    }
    return Object.freeze({
      total,
      level: Math.floor(total / AFFECTION_PER_LEVEL) + 1,
      current: total % AFFECTION_PER_LEVEL,
      required: AFFECTION_PER_LEVEL,
      isMax: false
    });
  }

  function getChestState(nextAvailableAt, now) {
    const currentTime = Number.isFinite(Number(now)) ? Math.floor(Number(now)) : Date.now();
    const nextTime = normalizeNextAvailableAt(nextAvailableAt);
    const remainingMs = nextTime ? Math.max(0, nextTime - currentTime) : 0;
    return Object.freeze({
      available: remainingMs === 0,
      remainingMs,
      nextAvailableAt: nextTime
    });
  }

  function pickFood(random) {
    const randomValue = typeof random === 'function' ? Number(random()) : Math.random();
    const safeValue = Number.isFinite(randomValue) ? Math.min(0.999999999, Math.max(0, randomValue)) : 0;
    return FOOD_ITEMS[Math.floor(safeValue * FOOD_ITEMS.length)];
  }

  function openChest(state, options) {
    const source = state && typeof state === 'object' ? state : {};
    const config = options && typeof options === 'object' ? options : {};
    const now = Number.isFinite(Number(config.now)) ? Math.floor(Number(config.now)) : Date.now();
    const chest = getChestState(source.chestNextAvailableAt, now);
    const inventory = normalizeFoodInventory(source.foodInventory);
    if (!chest.available) {
      return Object.freeze({ ok: false, reason: 'cooldown', chest, foodInventory: inventory });
    }
    const item = pickFood(config.random);
    inventory[item.id] += 1;
    const nextAvailableAt = now + CHEST_COOLDOWN_MS;
    return Object.freeze({
      ok: true,
      item,
      foodInventory: inventory,
      chestNextAvailableAt: nextAvailableAt,
      chest: getChestState(nextAvailableAt, now)
    });
  }

  function feedFood(state, petId, foodId) {
    const source = state && typeof state === 'object' ? state : {};
    const targetPetId = String(petId || '');
    const item = FOOD_BY_ID[String(foodId || '')];
    const inventory = normalizeFoodInventory(source.foodInventory);
    const affectionByPet = normalizeAffectionByPet(source.affectionByPet, Object.keys(source.affectionByPet || {}));
    if (!targetPetId || !item) {
      return Object.freeze({ ok: false, reason: 'invalid', foodInventory: inventory, affectionByPet });
    }
    const previousAffection = normalizeAffection(affectionByPet[targetPetId]);
    affectionByPet[targetPetId] = previousAffection;
    if (getAffectionProgress(previousAffection).isMax) {
      return Object.freeze({ ok: false, reason: 'max-level', item, foodInventory: inventory, affectionByPet });
    }
    if (inventory[item.id] <= 0) {
      return Object.freeze({ ok: false, reason: 'empty', item, foodInventory: inventory, affectionByPet });
    }
    inventory[item.id] -= 1;
    affectionByPet[targetPetId] = normalizeAffection(previousAffection + item.affection);
    return Object.freeze({
      ok: true,
      item,
      gained: affectionByPet[targetPetId] - previousAffection,
      progress: getAffectionProgress(affectionByPet[targetPetId]),
      foodInventory: inventory,
      affectionByPet
    });
  }

  function formatCooldown(remainingMs) {
    const totalSeconds = Math.max(0, Math.ceil(Number(remainingMs) / 1000) || 0);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0');
  }

  return Object.freeze({
    CHEST_COOLDOWN_MS,
    AFFECTION_PER_FOOD,
    AFFECTION_PER_LEVEL,
    MAX_LEVEL,
    MAX_AFFECTION,
    FOOD_ITEMS,
    FOOD_BY_ID,
    normalizeFoodInventory,
    normalizeAffectionByPet,
    normalizeNextAvailableAt,
    getAffectionProgress,
    getChestState,
    pickFood,
    openChest,
    feedFood,
    formatCooldown
  });
});
