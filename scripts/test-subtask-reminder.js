const assert = require('assert');
const Reminder = require('../subtask-reminder');

assert.strictEqual(Reminder.normalizeDate('2026-08-14'), '2026-08-14');
assert.strictEqual(Reminder.normalizeDate('2026-02-30'), '');
assert.strictEqual(Reminder.normalizeTime('09:05'), '09:05');
assert.strictEqual(Reminder.normalizeTime(''), '');
assert.strictEqual(Reminder.normalizeTime('24:00'), '');

const dueAt = new Date(2026, 7, 14, 9, 30, 0, 0).getTime();
assert.strictEqual(Reminder.getDueAt('2026-08-14', '09:30'), dueAt);
assert.strictEqual(Reminder.getDueAt('2026-08-14', ''), null);

const buckets = [{
  storageKey: 'weekly_tasks_week_2026-08-10_2026-08-16',
  tasks: [{
    id: 'task-1',
    subItems: [
      { text: '待处理提醒', status: 'pending', subDate: '2026-08-14', subTime: '09:30' },
      { text: '处理中不提醒', status: 'processing', subDate: '2026-08-14', subTime: '09:30' },
      { text: '已完成不提醒', status: 'done', subDate: '2026-08-14', subTime: '09:30' },
      { text: '没有时间不提醒', status: 'pending', subDate: '2026-08-14' },
      { text: '未来提醒', status: 'pending', subDate: '2026-08-14', subTime: '10:00' }
    ]
  }]
}];

const result = Reminder.collectReminderCandidates(buckets, { now: dueAt + 30000 });
assert.strictEqual(result.due.length, 1);
assert.strictEqual(result.due[0].text, '待处理提醒');
assert.strictEqual(result.suppressedKeys.length, 2);
assert.strictEqual(result.nextDueAt, new Date(2026, 7, 14, 10, 0, 0, 0).getTime());

const duplicate = Reminder.collectReminderCandidates(buckets, {
  now: dueAt + 30000,
  triggeredKeys: new Set([result.due[0].key])
});
assert.strictEqual(duplicate.due.length, 0);

const stale = Reminder.collectReminderCandidates(buckets, {
  now: dueAt + Reminder.REMINDER_GRACE_MS + 1
});
assert.strictEqual(stale.due.length, 0);
assert.strictEqual(Reminder.formatReminderMessage([{ text: '预维护' }], 1), '时间到了，「预维护」还未完成。');
assert.strictEqual(Reminder.formatReminderMessage([{ text: 'A' }, { text: 'B' }], 2), '有 2 个子任务到时间仍未完成，记得查看计划。');

console.log('subtask reminder tests passed');
