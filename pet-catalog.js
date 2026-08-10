(function exposePetCatalog(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.WorkBuddyPetCatalog = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createPetCatalog() {
  const PETS = Object.freeze([
    Object.freeze({ id: 'codenono', name: 'CodeNoNo', sprite: 'spritesheet.webp', needsDownload: false }),
    Object.freeze({ id: 'doraemon', name: 'Doraemon', sprite: 'pet-doraemon.webp', needsDownload: false }),
    Object.freeze({ id: 'jinx', name: 'Jinx', sprite: 'pet-jinx.webp', needsDownload: false }),
    Object.freeze({ id: 'kabi', name: '\u5361\u6bd4\u517d', sprite: 'pet-kabi.webp', needsDownload: false }),
    Object.freeze({ id: 'raze', name: 'Raze Mini', sprite: 'pet-raze.webp', needsDownload: false }),
    Object.freeze({ id: 'pikachu', name: 'Pikachu', sprite: 'pet-pikachu.webp', needsDownload: false }),
    Object.freeze({ id: 'seraphine', name: '\u8428\u52d2\u82ac\u59ae', sprite: 'pet-seraphine.webp', needsDownload: false }),
    Object.freeze({ id: 'teemo', name: 'Bee Teemo', sprite: 'pet-teemo.webp', needsDownload: false })
  ]);

  const PET_BY_ID = Object.freeze(PETS.reduce(function indexPets(result, pet) {
    result[pet.id] = pet;
    return result;
  }, {}));

  const ANIMATION_STATES = Object.freeze([
    'idle',
    'running-right',
    'running-left',
    'waving',
    'jumping',
    'failed',
    'waiting',
    'running',
    'review'
  ]);

  const ACTIVITY_STATUSES = Object.freeze({
    working: Object.freeze({ id: 'working', label: '\u5de5\u4f5c\u4e2d' }),
    slacking: Object.freeze({ id: 'slacking', label: '\u6478\u9c7c\u4e2d' })
  });

  function list() {
    return PETS.map(function copyPet(pet) { return Object.assign({}, pet); });
  }

  function get(petId) {
    return PET_BY_ID[String(petId || '')] || null;
  }

  function has(petId) {
    return !!get(petId);
  }

  function hasAnimationState(state) {
    return ANIMATION_STATES.indexOf(String(state || '')) !== -1;
  }

  function normalizeActivityStatus(status) {
    return Object.prototype.hasOwnProperty.call(ACTIVITY_STATUSES, status) ? status : 'slacking';
  }

  function getActivityStatus(status) {
    return ACTIVITY_STATUSES[normalizeActivityStatus(status)];
  }

  function getCompanionDays(startedAt, now) {
    const startedTime = new Date(startedAt).getTime();
    const currentTime = now === undefined ? Date.now() : new Date(now).getTime();
    if (!Number.isFinite(startedTime) || !Number.isFinite(currentTime)) return 1;
    return Math.max(1, Math.floor((currentTime - startedTime) / 86400000) + 1);
  }

  return Object.freeze({
    PETS,
    ANIMATION_STATES,
    ACTIVITY_STATUSES,
    list,
    get,
    has,
    hasAnimationState,
    normalizeActivityStatus,
    getActivityStatus,
    getCompanionDays
  });
});
