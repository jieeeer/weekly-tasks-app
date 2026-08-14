const PetCatalog = require('./pet-catalog');

const PRIORITY = Object.freeze({
  idle: 0,
  system: 10,
  task: 20,
  user: 30
});

const DOMAIN_EVENT_TYPES = Object.freeze([
  'task.created',
  'task.imported',
  'task.status.changed',
  'task.deleted',
  'subtask.status.changed',
  'focus.started',
  'focus.stopped'
]);

function clampDuration(value) {
  const duration = Number(value || 0);
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  return Math.min(30000, Math.round(duration));
}

function normalizePayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return {};
  const normalized = {};
  Object.keys(payload).slice(0, 12).forEach((key) => {
    const value = payload[key];
    if (typeof value === 'string') normalized[key] = value.slice(0, 200);
    else if (typeof value === 'number' && Number.isFinite(value)) normalized[key] = value;
    else if (typeof value === 'boolean') normalized[key] = value;
  });
  return normalized;
}

function activityStatusForDomainEvent(type, payload) {
  const data = normalizePayload(payload);
  if (type === 'task.created' || type === 'task.imported' || type === 'focus.started') return 'working';
  if (type === 'task.deleted' || type === 'focus.stopped') return 'slacking';
  if (type === 'task.status.changed' || type === 'subtask.status.changed') {
    if (data.status === 'processing') return 'working';
    if (data.status === 'done') return 'slacking';
  }
  return null;
}

class PetController {
  constructor(dispatch, options) {
    if (typeof dispatch !== 'function') throw new TypeError('PetController requires a dispatch function');
    const config = options && typeof options === 'object' ? options : {};
    this.dispatch = dispatch;
    this.onActivityStatus = typeof config.onActivityStatus === 'function' ? config.onActivityStatus : null;
    this.revision = 0;
    this.lastIntent = Object.freeze({
      state: 'idle',
      source: 'idle',
      priority: PRIORITY.idle,
      durationMs: 0,
      revision: 0,
      payload: {}
    });
  }

  requestState(state, options) {
    if (!PetCatalog.hasAnimationState(state)) return null;
    const config = options && typeof options === 'object' ? options : {};
    const source = Object.prototype.hasOwnProperty.call(PRIORITY, config.source) ? config.source : 'system';
    const intent = Object.freeze({
      state,
      source,
      priority: PRIORITY[source],
      durationMs: clampDuration(config.durationMs),
      revision: ++this.revision,
      payload: normalizePayload(config.payload)
    });
    this.lastIntent = intent;
    this.dispatch(intent);
    return intent;
  }

  handleDomainEvent(type, payload) {
    if (DOMAIN_EVENT_TYPES.indexOf(type) === -1) return null;
    const data = normalizePayload(payload);
    const activityStatus = activityStatusForDomainEvent(type, data);
    if (activityStatus && this.onActivityStatus) this.onActivityStatus(activityStatus, type, data);
    if (type === 'task.created') return this.requestState('waving', { source: 'task', durationMs: 1400, payload: data });
    if (type === 'task.imported') return this.requestState('review', { source: 'task', durationMs: 1800, payload: data });
    if (type === 'task.deleted') return this.requestState('review', { source: 'task', durationMs: 1200, payload: data });
    if (type === 'focus.started') return this.requestState('running', { source: 'task', payload: data });
    if (type === 'focus.stopped') return this.requestState('idle', { source: 'task', payload: data });

    const status = String(data.status || '');
    if (status === 'done') {
      return this.requestState(type.indexOf('subtask.') === 0 ? 'waving' : 'jumping', {
        source: 'task',
        durationMs: type.indexOf('subtask.') === 0 ? 1800 : 2400,
        payload: data
      });
    }
    if (status === 'processing') return this.requestState('running', { source: 'task', durationMs: 1600, payload: data });
    if (status === 'pending') return this.requestState('waiting', { source: 'task', durationMs: 1200, payload: data });
    return null;
  }

  handleInteraction(type) {
    if (type === 'double-click') return this.requestState('waving', { source: 'user', durationMs: 2000 });
    if (type === 'feed') return this.requestState('jumping', { source: 'user', durationMs: 2000 });
    return null;
  }

  getSnapshot() {
    return this.lastIntent;
  }
}

module.exports = {
  PetController,
  PRIORITY,
  DOMAIN_EVENT_TYPES,
  normalizePayload,
  activityStatusForDomainEvent
};
