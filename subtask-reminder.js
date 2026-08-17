(function exposeSubtaskReminder(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.WorkBuddySubtaskReminder = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createSubtaskReminderModule() {
  const REMINDER_GRACE_MS = 5 * 60 * 1000;

  function pad(value) {
    return value < 10 ? '0' + value : String(value);
  }

  function normalizeDate(value) {
    const text = String(value || '').trim();
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (!match) return '';
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return '';
    return year + '-' + pad(month) + '-' + pad(day);
  }

  function normalizeTime(value) {
    const text = String(value || '').trim();
    const match = /^(\d{2}):(\d{2})$/.exec(text);
    if (!match) return '';
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour > 23 || minute > 59) return '';
    return pad(hour) + ':' + pad(minute);
  }

  function getDueAt(dateValue, timeValue) {
    const date = normalizeDate(dateValue);
    const time = normalizeTime(timeValue);
    if (!date || !time) return null;
    const dateParts = date.split('-').map(Number);
    const timeParts = time.split(':').map(Number);
    return new Date(
      dateParts[0], dateParts[1] - 1, dateParts[2], timeParts[0], timeParts[1], 0, 0
    ).getTime();
  }

  function createReminderKey(storageKey, taskId, subtaskIndex, date, time) {
    return [storageKey, taskId, subtaskIndex, date, time].map((value) => String(value)).join('|');
  }

  function collectReminderCandidates(buckets, options) {
    const config = options && typeof options === 'object' ? options : {};
    const now = Number.isFinite(Number(config.now)) ? Number(config.now) : Date.now();
    const graceMs = Math.max(0, Number(config.graceMs === undefined ? REMINDER_GRACE_MS : config.graceMs) || 0);
    const triggeredKeys = config.triggeredKeys instanceof Set ? config.triggeredKeys : new Set(config.triggeredKeys || []);
    const due = [];
    const suppressedKeys = [];
    let nextDueAt = null;

    (Array.isArray(buckets) ? buckets : []).forEach((bucket) => {
      const storageKey = String(bucket && bucket.storageKey || '');
      const tasks = bucket && Array.isArray(bucket.tasks) ? bucket.tasks : [];
      tasks.forEach((task) => {
        const taskId = String(task && task.id || '');
        const subItems = task && Array.isArray(task.subItems) ? task.subItems : [];
        subItems.forEach((subtask, subtaskIndex) => {
          if (!subtask || typeof subtask !== 'object') return;
          const date = normalizeDate(subtask.subDate);
          const time = normalizeTime(subtask.subTime);
          const dueAt = getDueAt(date, time);
          if (!date || !time || dueAt === null) return;
          const key = createReminderKey(storageKey, taskId, subtaskIndex, date, time);
          if (dueAt > now) {
            if (nextDueAt === null || dueAt < nextDueAt) nextDueAt = dueAt;
            return;
          }
          if (now - dueAt > graceMs || triggeredKeys.has(key)) return;
          if (subtask.status !== 'pending') {
            suppressedKeys.push(key);
            return;
          }
          due.push(Object.freeze({
            key,
            storageKey,
            taskId,
            subtaskIndex,
            text: String(subtask.text || '').trim().slice(0, 80),
            date,
            time,
            dueAt
          }));
        });
      });
    });

    return Object.freeze({
      due: Object.freeze(due),
      suppressedKeys: Object.freeze(suppressedKeys),
      nextDueAt
    });
  }

  function formatReminderMessage(items, totalCount) {
    const list = Array.isArray(items) ? items : [];
    const count = Math.max(list.length, Math.floor(Number(totalCount) || 0));
    if (count > 1) return '有 ' + count + ' 个子任务到时间仍未完成，记得查看计划。';
    const text = String(list[0] && list[0].text || '').trim().slice(0, 40);
    return text ? '时间到了，「' + text + '」还未完成。' : '有一个子任务到时间仍未完成，记得查看计划。';
  }

  return Object.freeze({
    REMINDER_GRACE_MS,
    normalizeDate,
    normalizeTime,
    getDueAt,
    createReminderKey,
    collectReminderCandidates,
    formatReminderMessage
  });
});
