(function exposePetTalk(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.WorkBuddyPetTalk = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createPetTalkModule() {
  const TALK_INTERVAL_MS = 60 * 60 * 1000;
  const TALK_DISPLAY_MS = 8000;
  const TALK_MESSAGES = Object.freeze([
    '工作一小时了，起来活动一下吧。',
    '记得喝点水，补充一下能量。',
    '看看远处，让眼睛放松一下吧。',
    '伸个懒腰，活动活动肩颈。',
    '深呼吸几次，给自己一点缓冲。'
  ]);

  function normalizePositiveInteger(value, fallback) {
    const number = Math.floor(Number(value));
    return Number.isFinite(number) && number > 0 ? number : fallback;
  }

  function pickTalkMessage(random) {
    const sampleRandom = typeof random === 'function' ? random : Math.random;
    let sample;
    try {
      sample = Number(sampleRandom());
    } catch (_) {
      sample = Math.random();
    }
    if (!Number.isFinite(sample)) sample = Math.random();
    const normalized = Math.max(0, Math.min(0.999999999, sample));
    return TALK_MESSAGES[Math.floor(normalized * TALK_MESSAGES.length)];
  }

  class PetTalkScheduler {
    constructor(options) {
      const config = options && typeof options === 'object' ? options : {};
      if (typeof config.onTalk !== 'function') throw new TypeError('PetTalkScheduler requires onTalk');
      this.onTalk = config.onTalk;
      this.intervalMs = normalizePositiveInteger(config.intervalMs, TALK_INTERVAL_MS);
      this.random = typeof config.random === 'function' ? config.random : Math.random;
      this.now = typeof config.now === 'function' ? config.now : Date.now;
      this.setTimer = typeof config.setTimer === 'function' ? config.setTimer : setTimeout;
      this.clearTimer = typeof config.clearTimer === 'function' ? config.clearTimer : clearTimeout;
      this.timer = null;
    }

    start() {
      if (this.timer !== null) return false;
      this.timer = this.setTimer(() => {
        this.timer = null;
        try {
          this.trigger();
        } finally {
          this.start();
        }
      }, this.intervalMs);
      return true;
    }

    trigger() {
      const message = pickTalkMessage(this.random);
      const currentTime = Number(this.now());
      const payload = Object.freeze({
        message,
        durationMs: TALK_DISPLAY_MS,
        triggeredAt: Number.isFinite(currentTime) ? Math.floor(currentTime) : Date.now()
      });
      this.onTalk(message, payload);
      return payload;
    }

    stop() {
      if (this.timer === null) return false;
      this.clearTimer(this.timer);
      this.timer = null;
      return true;
    }

    isRunning() {
      return this.timer !== null;
    }
  }

  return Object.freeze({
    TALK_INTERVAL_MS,
    TALK_DISPLAY_MS,
    TALK_MESSAGES,
    pickTalkMessage,
    PetTalkScheduler
  });
});
