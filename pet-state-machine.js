(function exposePetStateMachine(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.WorkBuddyPetStateMachine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createPetStateMachineModule() {
  const DEFAULT_STATES = [
    'idle', 'running-right', 'running-left', 'waving', 'jumping',
    'failed', 'waiting', 'running', 'review'
  ];

  const DEFAULT_IDLE_ACTIONS = [
    ['waving'],
    ['jumping'],
    ['waving', 'jumping'],
    ['jumping', 'waving'],
    ['running-right'],
    ['running-left'],
    ['running-right', 'waving'],
    ['running-left', 'jumping'],
    ['review'],
    ['waiting', 'waving']
  ];

  class PetStateMachine {
    constructor(options) {
      const config = options || {};
      if (typeof config.onStateChange !== 'function') {
        throw new TypeError('PetStateMachine requires onStateChange');
      }
      this.onStateChange = config.onStateChange;
      this.setTimer = config.setTimer || function scheduleTimer(callback, delay) { return setTimeout(callback, delay); };
      this.clearTimer = config.clearTimer || function cancelTimer(timer) { clearTimeout(timer); };
      this.random = config.random || Math.random;
      this.allowedStates = new Set(config.allowedStates || DEFAULT_STATES);
      this.idleTimeoutMs = Number(config.idleTimeoutMs || 600000);
      this.idleActionDurationMs = Number(config.idleActionDurationMs || 30000);
      this.idleActions = config.idleActions || DEFAULT_IDLE_ACTIONS;
      this.baseIntent = { state: 'idle', source: 'idle', priority: 0, durationMs: 0, revision: 0 };
      this.transientIntent = null;
      this.currentState = '';
      this.transientTimer = null;
      this.idleTimer = null;
      this.sequenceTimer = null;
      this.sequenceToken = 0;
      this.disposed = false;
      this.render(this.baseIntent);
    }

    normalizeIntent(value) {
      if (!value || !this.allowedStates.has(value.state)) return null;
      return {
        state: value.state,
        source: String(value.source || 'system'),
        priority: Number.isFinite(Number(value.priority)) ? Number(value.priority) : 10,
        durationMs: Math.max(0, Number(value.durationMs || 0)),
        revision: Number(value.revision || 0),
        payload: value.payload && typeof value.payload === 'object' ? value.payload : {}
      };
    }

    applyIntent(value) {
      if (this.disposed) return false;
      const intent = this.normalizeIntent(value);
      if (!intent) return false;
      this.cancelIdleActivity();

      if (intent.durationMs > 0) {
        if (this.transientIntent && intent.priority < this.transientIntent.priority) return false;
        this.clearTransient();
        this.transientIntent = intent;
        this.render(intent);
        const revision = intent.revision;
        this.transientTimer = this.setTimer(() => {
          if (!this.transientIntent || this.transientIntent.revision !== revision) return;
          this.transientIntent = null;
          this.transientTimer = null;
          this.render(this.baseIntent);
        }, intent.durationMs);
        return true;
      }

      this.baseIntent = intent;
      if (this.transientIntent && intent.priority <= this.transientIntent.priority) return true;
      this.clearTransient();
      this.render(this.baseIntent);
      return true;
    }

    notifyInteraction() {
      if (this.disposed) return;
      const hadSequence = !!this.sequenceTimer;
      this.cancelIdleActivity();
      if (hadSequence && !this.transientIntent) this.render(this.baseIntent);
      else this.scheduleIdle();
    }

    render(intent) {
      if (this.disposed || !intent || !this.allowedStates.has(intent.state)) return;
      this.currentState = intent.state;
      this.onStateChange(intent.state, intent);
      this.scheduleIdle();
    }

    scheduleIdle() {
      if (this.idleTimer) this.clearTimer(this.idleTimer);
      this.idleTimer = null;
      if (this.currentState !== 'idle' || this.transientIntent || this.baseIntent.state !== 'idle') return;
      this.idleTimer = this.setTimer(() => {
        this.idleTimer = null;
        this.startIdleSequence();
      }, this.idleTimeoutMs);
    }

    startIdleSequence() {
      if (this.disposed || this.transientIntent || this.baseIntent.state !== 'idle' || !this.idleActions.length) return;
      const selected = this.idleActions[Math.floor(this.random() * this.idleActions.length)] || [];
      const actions = selected.filter((state) => this.allowedStates.has(state));
      if (!actions.length) return this.scheduleIdle();
      const token = ++this.sequenceToken;
      const play = (index) => {
        if (this.disposed || token !== this.sequenceToken || this.transientIntent || this.baseIntent.state !== 'idle') return;
        if (index >= actions.length) {
          this.sequenceTimer = null;
          this.render(this.baseIntent);
          return;
        }
        this.currentState = actions[index];
        this.onStateChange(actions[index], { state: actions[index], source: 'idle', priority: -1, durationMs: this.idleActionDurationMs });
        this.sequenceTimer = this.setTimer(() => play(index + 1), this.idleActionDurationMs);
      };
      play(0);
    }

    cancelIdleActivity() {
      if (this.idleTimer) this.clearTimer(this.idleTimer);
      if (this.sequenceTimer) this.clearTimer(this.sequenceTimer);
      this.idleTimer = null;
      this.sequenceTimer = null;
      this.sequenceToken++;
    }

    clearTransient() {
      if (this.transientTimer) this.clearTimer(this.transientTimer);
      this.transientTimer = null;
      this.transientIntent = null;
    }

    dispose() {
      this.disposed = true;
      this.cancelIdleActivity();
      this.clearTransient();
    }
  }

  return Object.freeze({ PetStateMachine, DEFAULT_STATES, DEFAULT_IDLE_ACTIONS });
});
