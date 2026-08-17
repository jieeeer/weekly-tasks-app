const assert = require('assert');
const fs = require('fs');
const PetCatalog = require('../pet-catalog');
const PetActivity = require('../pet-activity-monitor');
const PetTalk = require('../pet-talk');
const SubtaskReminder = require('../subtask-reminder');
const PetProgression = require('../pet-progression');
const { PetController, PRIORITY } = require('../pet-controller');
const { PetStateMachine } = require('../pet-state-machine');
const PetSurfaceLayout = require('../pet-surface-layout');

assert.strictEqual(PetCatalog.PETS.length, 8);
assert(PetCatalog.has('codenono'));
assert(PetCatalog.hasAnimationState('jumping'));
assert.strictEqual(PetCatalog.get('missing'), null);
assert.strictEqual(PetCatalog.getActivityStatus('working').label, '工作中');
assert.strictEqual(PetCatalog.getActivityStatus('missing').label, '摸鱼中');
assert.strictEqual(PetCatalog.getCompanionDays('2026-08-08T00:00:00.000Z', '2026-08-08T23:59:59.000Z'), 1);
assert.strictEqual(PetCatalog.getCompanionDays('2026-08-08T00:00:00.000Z', '2026-08-10T00:00:00.000Z'), 3);
assert.strictEqual(PetProgression.MAX_LEVEL, 10);
assert.strictEqual(PetProgression.MAX_AFFECTION, 900);
assert.strictEqual(PetActivity.DEFAULT_ACTIVITY_THRESHOLD, 60);
assert.strictEqual(PetTalk.TALK_MESSAGES.length, 5);
assert.strictEqual(SubtaskReminder.REMINDER_GRACE_MS, 300000);

const dispatched = [];
const activityStatuses = [];
const controller = new PetController((intent) => dispatched.push(intent), {
  onActivityStatus(status, type) { activityStatuses.push({ status, type }); }
});
controller.handleDomainEvent('task.status.changed', { taskId: 'a', status: 'done' });
assert.strictEqual(dispatched[0].state, 'jumping');
assert.strictEqual(dispatched[0].priority, PRIORITY.task);
assert.strictEqual(dispatched[0].durationMs, 2400);
controller.handleDomainEvent('subtask.status.changed', { taskId: 'a', subtaskIndex: 0, status: 'done' });
assert.strictEqual(dispatched[1].state, 'waving');
controller.handleInteraction('double-click');
assert.strictEqual(dispatched[2].priority, PRIORITY.user);
controller.handleInteraction('feed');
assert.strictEqual(dispatched[3].state, 'jumping');
assert.strictEqual(dispatched[3].priority, PRIORITY.user);
assert.strictEqual(dispatched[3].durationMs, 2000);
assert.strictEqual(controller.handleDomainEvent('unknown', {}), null);
controller.handleDomainEvent('focus.started', {});
controller.handleDomainEvent('focus.stopped', {});
assert.deepStrictEqual(activityStatuses.slice(-2), [
  { status: 'working', type: 'focus.started' },
  { status: 'slacking', type: 'focus.stopped' }
]);

const fixedLeftLayout = PetSurfaceLayout.computePetSurfaceLayout({
  mode: 'expanded',
  anchor: { x: 100, y: 200 },
  scale: 1,
  workArea: { x: 0, y: 0, width: 1200, height: 800 }
});
assert.strictEqual(PetSurfaceLayout.PET_ACTION_SIDE, 'left');
assert.strictEqual(fixedLeftLayout.side, 'left');
assert.strictEqual(fixedLeftLayout.window.x + fixedLeftLayout.pet.x, fixedLeftLayout.anchor.x);
assert.strictEqual(fixedLeftLayout.window.y + fixedLeftLayout.pet.y, fixedLeftLayout.anchor.y);
assert(fixedLeftLayout.actions && fixedLeftLayout.panel);
assert.strictEqual(
  fixedLeftLayout.pet.x - (fixedLeftLayout.actions.info.x + fixedLeftLayout.actions.info.size),
  PetSurfaceLayout.BUBBLE_PET_GAP
);
assert.strictEqual(
  fixedLeftLayout.pet.x - (fixedLeftLayout.actions.chest.x + fixedLeftLayout.actions.chest.size),
  PetSurfaceLayout.BUBBLE_PET_GAP
);
assert(fixedLeftLayout.actions.info.y < fixedLeftLayout.pet.y + (fixedLeftLayout.pet.height / 2));
assert(fixedLeftLayout.actions.chest.y > fixedLeftLayout.pet.y + (fixedLeftLayout.pet.height / 2));
const petCenter = {
  x: fixedLeftLayout.pet.x + (fixedLeftLayout.pet.width / 2),
  y: fixedLeftLayout.pet.y + (fixedLeftLayout.pet.height / 2)
};
const actionRadius = (action) => Math.hypot(
  action.x + (action.size / 2) - petCenter.x,
  action.y + (action.size / 2) - petCenter.y
);
assert(Math.abs(actionRadius(fixedLeftLayout.actions.info) - actionRadius(fixedLeftLayout.actions.chest)) <= 1);
assert.strictEqual(fixedLeftLayout.actions.info.x - (fixedLeftLayout.panel.x + fixedLeftLayout.panel.width), 8);
assert(fixedLeftLayout.talk, 'expanded layout must reserve a pet talk bubble');
assert.strictEqual(fixedLeftLayout.talk.width, PetSurfaceLayout.TALK_BUBBLE_WIDTH);
assert.strictEqual(fixedLeftLayout.talk.height, PetSurfaceLayout.TALK_BUBBLE_HEIGHT);
assert(fixedLeftLayout.talk.x + fixedLeftLayout.talk.width < fixedLeftLayout.pet.x);
assert(fixedLeftLayout.talk.y > fixedLeftLayout.actions.info.y + fixedLeftLayout.actions.info.size);
assert(fixedLeftLayout.talk.y + fixedLeftLayout.talk.height < fixedLeftLayout.actions.chest.y);

const leftLayout = PetSurfaceLayout.computePetSurfaceLayout({
  mode: 'expanded',
  anchor: { x: 940, y: 200 },
  scale: 1,
  workArea: { x: 0, y: 0, width: 1200, height: 800 }
});
assert.strictEqual(leftLayout.side, 'left');
assert.strictEqual(leftLayout.window.x + leftLayout.pet.x, leftLayout.anchor.x);
assert.strictEqual(
  leftLayout.pet.x - (leftLayout.actions.info.x + leftLayout.actions.info.size),
  PetSurfaceLayout.BUBBLE_PET_GAP
);

const collapsedLayout = PetSurfaceLayout.computePetSurfaceLayout({
  mode: 'collapsed',
  anchor: { x: 100, y: 200 },
  scale: 1,
  workArea: { x: 0, y: 0, width: 1200, height: 800 }
});
assert.strictEqual(collapsedLayout.window.width, PetSurfaceLayout.PET_BASE_WIDTH);
assert.strictEqual(collapsedLayout.action, null);
assert.strictEqual(collapsedLayout.actions, null);

function createFakeTimers() {
  let nextId = 0;
  const timers = new Map();
  return {
    set(callback) {
      const id = ++nextId;
      timers.set(id, callback);
      return id;
    },
    clear(id) { timers.delete(id); },
    runNext() {
      const first = timers.entries().next();
      assert(!first.done, 'expected a pending timer');
      const [id, callback] = first.value;
      timers.delete(id);
      callback();
    },
    count() { return timers.size; }
  };
}

const timers = createFakeTimers();
const states = [];
const stateMachine = new PetStateMachine({
  onStateChange(state) { states.push(state); },
  setTimer: (callback) => timers.set(callback),
  clearTimer: (id) => timers.clear(id),
  idleTimeoutMs: 100,
  idleActionDurationMs: 50,
  idleActions: [['waving']],
  random: () => 0
});

stateMachine.applyIntent({ state: 'running', source: 'system', priority: 10, revision: 1 });
stateMachine.applyIntent({ state: 'jumping', source: 'task', priority: 20, durationMs: 100, revision: 2 });
stateMachine.applyIntent({ state: 'failed', source: 'system', priority: 10, revision: 3 });
assert.strictEqual(states[states.length - 1], 'jumping', 'lower priority base state must wait for transient feedback');
timers.runNext();
assert.strictEqual(states[states.length - 1], 'failed', 'latest base state must resume after transient feedback');

stateMachine.applyIntent({ state: 'waving', source: 'user', priority: 30, durationMs: 100, revision: 4 });
assert.strictEqual(
  stateMachine.applyIntent({ state: 'review', source: 'task', priority: 20, durationMs: 100, revision: 5 }),
  false,
  'lower priority transient feedback must not replace a user interaction'
);
stateMachine.dispose();
assert.strictEqual(timers.count(), 0);

const mainSource = fs.readFileSync('main.js', 'utf8');
const weeklySource = fs.readFileSync('weekly-tasks.html', 'utf8');
const petSource = fs.readFileSync('pet.html', 'utf8');
const mainPreloadSource = fs.readFileSync('preload-main.js', 'utf8');
const petPreloadSource = fs.readFileSync('preload-pet.js', 'utf8');
const packageConfig = JSON.parse(fs.readFileSync('_gitee_assets_wt/package.json', 'utf8'));
assert.match(mainSource, /nodeIntegration:\s*false/);
assert.match(mainSource, /contextIsolation:\s*true/);
assert.match(mainSource, /ipcMain\.on\('pet-state'/);
assert.match(mainSource, /ipcMain\.on\('pet-surface-mode'/);
assert.match(mainSource, /ipcMain\.handle\('pet-get-visible'/);
assert.match(mainSource, /ipcMain\.on\('pet-set-visible'/);
assert.match(mainSource, /ipcMain\.on\('pet-surface-hit-test'/);
assert.match(mainSource, /setIgnoreMouseEvents\(true, \{ forward: true \}\)/);
assert.match(mainSource, /companionStartedAt/);
assert.match(mainSource, /version:\s*3/);
assert.match(mainSource, /ipcMain\.handle\('pet-open-chest'/);
assert.match(mainSource, /ipcMain\.handle\('pet-feed-food'/);
assert.match(mainSource, /ipcMain\.handle\('pet-get-activity-snapshot'/);
assert.match(mainSource, /require\('uiohook-napi'\)/);
assert.match(mainSource, /startGlobalInputMonitoring\(\)/);
assert.match(mainSource, /stopGlobalInputMonitoring\(\)/);
assert.match(mainSource, /new PetTalk\.PetTalkScheduler\(/);
assert.match(mainSource, /petTalkScheduler\.start\(\)/);
assert.match(mainSource, /petTalkScheduler\.stop\(\)/);
assert.match(mainSource, /ipcMain\.on\('pet-task-reminder'/);
assert.match(mainSource, /new PetActivity\.PetActivityAnimationGate\(\)/);
assert.match(mainSource, /function playPetInputAnimationOnce\(\)/);
assert.match(mainSource, /function selectManualPetState\(state\)/);
assert.match(mainSource, /click: \(\) => selectManualPetState\('idle'\)/);
assert.match(mainSource, /click: \(\) => selectManualPetState\('running'\)/);
assert.match(weeklySource, /emitPetDomainEvent\('task\.status\.changed'/);
assert.match(weeklySource, /petLabel\.contentEditable !== 'true'/);
assert.match(weeklySource, /id="petVisibilityToggle"/);
assert.match(weeklySource, /ipc\.on\('pet-visible-changed'/);
assert.doesNotMatch(weeklySource, /btn\.ondblclick[\s\S]{0,300}selectPet\(pet\.id\)/);
assert.doesNotMatch(weeklySource, /require\s*\(/);
assert.doesNotMatch(petSource, /require\s*\(/);
assert.doesNotMatch(mainPreloadSource, /contextBridge\.exposeInMainWorld\([^,]+,\s*ipcRenderer/);
assert.doesNotMatch(petPreloadSource, /contextBridge\.exposeInMainWorld\([^,]+,\s*ipcRenderer/);
assert.match(mainPreloadSource, /pet-get-visible/);
assert.match(mainPreloadSource, /pet-set-visible/);
assert.match(mainPreloadSource, /pet-visible-changed/);
assert.match(mainPreloadSource, /'pet-task-reminder'/);
assert.match(petPreloadSource, /pet-surface-layout/);
assert.match(petPreloadSource, /'pet-talk'/);
assert.match(petPreloadSource, /pet-surface-hit-test/);
assert.match(petSource, /id="pet-info-action"/);
assert.match(petSource, /id="pet-talk-bubble"/);
assert.match(petSource, /ipcRenderer\.on\('pet-talk'/);
assert.match(weeklySource, /<script src="subtask-reminder\.js"><\/script>/);
assert.match(weeklySource, /timeInput\.className = 'cal-time-input'/);
assert.match(weeklySource, /function checkSubtaskReminders\(\)/);
assert.match(weeklySource, /ipc\.send\('pet-task-reminder'/);
assert.match(petSource, /id="pet-info-panel"/);
assert.match(petSource, /id="pet-chest-action"/);
assert.match(petSource, /id="pet-chest-panel"/);
assert.match(petSource, /id="pet-info-affection"/);
assert.match(petSource, /PetCatalog\.getCompanionDays/);
for (const runtimeFile of [
  'preload-main.js', 'preload-pet.js', 'pet-catalog.js', 'pet-activity-monitor.js', 'pet-talk.js', 'subtask-reminder.js', 'pet-progression.js', 'pet-controller.js', 'pet-state-machine.js',
  'pet-surface-layout.js'
]) {
  assert(packageConfig.build.files.includes(runtimeFile), `build.files must include ${runtimeFile}`);
}

console.log('pet architecture tests passed');
