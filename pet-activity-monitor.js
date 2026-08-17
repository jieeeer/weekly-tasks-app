(function exposePetActivityMonitor(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.WorkBuddyPetActivityMonitor = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createPetActivityMonitorModule() {
  const ACTIVITY_WINDOW_MS = 5 * 60 * 1000;
  const DEFAULT_ACTIVITY_THRESHOLD = 60;
  const PROCESSING_ANIMATION_MS = 750;

  function normalizePositiveInteger(value, fallback) {
    const number = Math.floor(Number(value));
    return Number.isFinite(number) && number > 0 ? number : fallback;
  }

  class PetActivityMonitor {
    constructor(options) {
      const config = options && typeof options === 'object' ? options : {};
      this.windowMs = normalizePositiveInteger(config.windowMs, ACTIVITY_WINDOW_MS);
      this.threshold = normalizePositiveInteger(config.threshold, DEFAULT_ACTIVITY_THRESHOLD);
      this.now = typeof config.now === 'function' ? config.now : Date.now;
      this.onInteraction = typeof config.onInteraction === 'function' ? config.onInteraction : null;
      this.onActivityChange = typeof config.onActivityChange === 'function' ? config.onActivityChange : null;
      this.timestamps = [];
      this.active = false;
    }

    getTime(value) {
      const timestamp = value === undefined ? Number(this.now()) : Number(value);
      return Number.isFinite(timestamp) ? Math.floor(timestamp) : Date.now();
    }

    prune(now) {
      const cutoff = now - this.windowMs;
      let firstActiveIndex = 0;
      while (firstActiveIndex < this.timestamps.length && this.timestamps[firstActiveIndex] <= cutoff) {
        firstActiveIndex += 1;
      }
      if (firstActiveIndex > 0) this.timestamps.splice(0, firstActiveIndex);
    }

    snapshot(now) {
      return Object.freeze({
        count: this.timestamps.length,
        threshold: this.threshold,
        windowMs: this.windowMs,
        active: this.active,
        evaluatedAt: now
      });
    }

    evaluate(now) {
      this.prune(now);
      const nextActive = this.timestamps.length > this.threshold;
      const changed = nextActive !== this.active;
      this.active = nextActive;
      const result = this.snapshot(now);
      if (changed && this.onActivityChange) this.onActivityChange(this.active, result);
      return result;
    }

    recordInput(type, value) {
      const now = this.getTime(value);
      this.prune(now);
      this.timestamps.push(now);
      const result = this.evaluate(now);
      if (this.onInteraction) {
        this.onInteraction(type === 'mouse' ? 'mouse' : 'keyboard', result);
      }
      return result;
    }

    tick(value) {
      return this.evaluate(this.getTime(value));
    }

    getSnapshot(value) {
      return this.tick(value);
    }

    reset(value) {
      const now = this.getTime(value);
      const wasActive = this.active;
      this.timestamps.length = 0;
      this.active = false;
      const result = this.snapshot(now);
      if (wasActive && this.onActivityChange) this.onActivityChange(false, result);
      return result;
    }
  }

  class PetActivityAnimationGate {
    constructor() {
      this.manualState = 'idle';
      this.playing = false;
    }

    start() {
      if (this.manualState !== 'idle' || this.playing) return false;
      this.playing = true;
      return true;
    }

    finish() {
      const wasPlaying = this.playing;
      this.playing = false;
      return wasPlaying;
    }

    setManualState(state) {
      this.manualState = state === 'idle' ? 'idle' : String(state || 'idle');
      this.playing = false;
      return this.manualState;
    }

    getSnapshot() {
      return Object.freeze({
        manualState: this.manualState,
        playing: this.playing,
        enabled: this.manualState === 'idle'
      });
    }
  }

  return Object.freeze({
    ACTIVITY_WINDOW_MS,
    DEFAULT_ACTIVITY_THRESHOLD,
    PROCESSING_ANIMATION_MS,
    PetActivityMonitor,
    PetActivityAnimationGate
  });
});
