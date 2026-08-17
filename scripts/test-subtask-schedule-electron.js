const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

function loadPlaywright() {
  const configuredPath = process.env.WORKBUDDY_PLAYWRIGHT_PATH;
  if (configuredPath) return require(configuredPath);
  try {
    return require('playwright');
  } catch (_) {
    throw new Error('Playwright is required. Set WORKBUDDY_PLAYWRIGHT_PATH to its module directory.');
  }
}

async function waitForValue(readValue, predicate, message, timeoutMs = 10000) {
  const startedAt = Date.now();
  let value;
  while (Date.now() - startedAt < timeoutMs) {
    value = await readValue();
    if (predicate(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
  throw new Error(`${message}; last value: ${JSON.stringify(value)}`);
}

async function findWindow(electronApp, title) {
  return waitForValue(
    async () => {
      for (const window of electronApp.windows()) {
        if (await window.title() === title) return window;
      }
      return null;
    },
    Boolean,
    `Window not found: ${title}`
  );
}

(async () => {
  const { _electron } = loadPlaywright();
  const projectRoot = path.resolve(__dirname, '..');
  const configuredExecutable = process.env.WORKBUDDY_E2E_EXECUTABLE;
  const electronPath = configuredExecutable
    ? path.resolve(configuredExecutable)
    : require(path.join(projectRoot, 'node_modules', 'electron'));
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'workbuddy-subtask-e2e-'));
  const screenshotDir = path.join(projectRoot, 'artifacts');
  const mainCalendarScreenshotPath = path.join(screenshotDir, 'main-task-date-picker.png');
  const calendarScreenshotPath = path.join(screenshotDir, 'subtask-date-time-picker.png');
  const reminderScreenshotPath = path.join(screenshotDir, 'subtask-pet-talk-reminder.png');
  fs.mkdirSync(screenshotDir, { recursive: true });
  let electronApp;

  try {
    const launchArgs = [`--user-data-dir=${profileDir}`];
    if (!configuredExecutable) launchArgs.push(projectRoot);
    electronApp = await _electron.launch({
      executablePath: electronPath,
      args: launchArgs,
      cwd: configuredExecutable ? path.dirname(electronPath) : projectRoot,
      env: Object.assign({}, process.env, { ELECTRON_ENABLE_LOGGING: '1' })
    });

    await electronApp.firstWindow();
    const petPage = await findWindow(electronApp, 'Desktop Pet');
    const mainPage = await waitForValue(
      async () => {
        for (const window of electronApp.windows()) {
          if (await window.title() !== 'Desktop Pet') return window;
        }
        return null;
      },
      Boolean,
      'main window not found'
    );
    await mainPage.waitForSelector('#taskInput');
    const rendererErrors = [];
    mainPage.on('pageerror', (error) => rendererErrors.push(error.message));
    await petPage.waitForSelector('#pet-talk-bubble', { state: 'attached' });
    await electronApp.evaluate(({ BrowserWindow }) => {
      const mainWindow = BrowserWindow.getAllWindows().find((window) => window.getTitle() !== 'Desktop Pet');
      mainWindow.setSize(760, 520);
      mainWindow.show();
    });

    const schedule = await mainPage.evaluate(() => {
      const now = new Date();
      return {
        date: todayLocalStr(),
        time: pad(now.getHours()) + ':' + pad(now.getMinutes())
      };
    });
    await petPage.evaluate(() => {
      window.__subtaskTalks = [];
      window.workbuddy.ipc.on('pet-talk', (_event, payload) => window.__subtaskTalks.push(payload));
    });
    await mainPage.evaluate((currentSchedule) => {
      localStorage.removeItem('pet_subtask_reminder_state_v1');
      applyTheme('pure');
      const tasks = [{
        id: 'schedule-task',
        text: '版本准备',
        status: 'pending',
        createdAt: Date.now(),
        updatedAt: null,
        _expanded: true,
        subItems: [
          { text: '预维护', status: 'pending' },
          {
            text: '处理中项目',
            status: 'processing',
            subDate: currentSchedule.date,
            subTime: currentSchedule.time
          },
          { text: '待删除项目', status: 'done' }
        ]
      }];
      localStorage.setItem('weekly_tasks_' + getWeekKey(0), JSON.stringify(tasks));
      render();
    }, schedule);

    const mainDateButton = mainPage.locator('.task-item[data-id="schedule-task"] .mac-date-btn');
    await mainDateButton.click();
    const mainPopup = mainPage.locator('.cal-popup.show');
    await mainPopup.waitFor();
    await mainPage.waitForTimeout(200);
    const mainPopupLayout = await mainPopup.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      return { left: rect.left, right: rect.right, viewportWidth: window.innerWidth };
    });
    assert(mainPopupLayout.left >= 12, 'main task calendar must stay inside the left viewport edge');
    assert(mainPopupLayout.right <= mainPopupLayout.viewportWidth - 12, 'main task calendar must stay inside the right viewport edge');
    await mainPage.screenshot({ path: mainCalendarScreenshotPath });
    assert(fs.statSync(mainCalendarScreenshotPath).size > 1000, 'main task calendar screenshot should contain rendered content');
    await mainDateButton.click();

    const scheduleButton = mainPage.locator('.subitem-row[data-sub-idx="0"] .sub-date-btn');
    await scheduleButton.click();
    const popup = mainPage.locator('.cal-popup.show');
    await popup.waitFor();
    await mainPage.waitForTimeout(200);
    const popupLayout = await popup.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      const selected = node.querySelector('.cal-day.selected');
      const selectedStyle = selected ? getComputedStyle(selected) : null;
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        selectedBorderWidth: selectedStyle && selectedStyle.borderTopWidth
      };
    });
    assert(popupLayout.left >= 8, `calendar must stay inside the left viewport edge: ${JSON.stringify(popupLayout)}`);
    assert(popupLayout.right <= popupLayout.viewportWidth - 8, `calendar must stay inside the right viewport edge: ${JSON.stringify(popupLayout)}`);
    assert(popupLayout.top >= 8, `calendar must stay inside the top viewport edge: ${JSON.stringify(popupLayout)}`);
    assert(popupLayout.bottom <= popupLayout.viewportHeight - 8, `calendar must stay inside the bottom viewport edge: ${JSON.stringify(popupLayout)}`);
    assert.strictEqual(popupLayout.selectedBorderWidth, '1px', 'calendar days must not inherit thick native borders');
    const timeInput = popup.locator('.cal-time-input');
    assert.strictEqual(await timeInput.inputValue(), '', 'subtask time must be unselected by default');
    await mainPage.screenshot({ path: calendarScreenshotPath });
    assert(fs.statSync(calendarScreenshotPath).size > 1000, 'calendar screenshot should contain rendered content');

    await timeInput.fill(schedule.time);
    await popup.locator('.cal-confirm-btn').click();
    const storedSubtask = await mainPage.evaluate(() => {
      const tasks = JSON.parse(localStorage.getItem('weekly_tasks_' + getWeekKey(0)) || '[]');
      return tasks[0] && tasks[0].subItems[0];
    });
    assert.strictEqual(storedSubtask.subDate, schedule.date);
    assert.strictEqual(storedSubtask.subTime, schedule.time);
    assert((await scheduleButton.textContent()).includes(schedule.time), 'selected time must be visible in the subtask row');

    const reminderPayload = await waitForValue(
      () => petPage.evaluate(() => window.__subtaskTalks[window.__subtaskTalks.length - 1] || null),
      (payload) => payload && payload.reason === 'subtask-due',
      'pending timed subtask did not trigger Pet Talk'
    );
    assert.strictEqual(reminderPayload.message, '时间到了，「预维护」还未完成。');
    await petPage.waitForFunction(() => document.body.dataset.talkVisible === 'true');
    assert.strictEqual(await petPage.locator('#pet-talk-bubble').textContent(), reminderPayload.message);
    await petPage.screenshot({ path: reminderScreenshotPath, omitBackground: true });
    assert(fs.statSync(reminderScreenshotPath).size > 1000, 'reminder screenshot should contain rendered content');

    const reminderState = await mainPage.evaluate(() => JSON.parse(
      localStorage.getItem('pet_subtask_reminder_state_v1') || '{}'
    ));
    assert.strictEqual(Object.keys(reminderState).length, 2, 'pending reminder and processing suppression must both be deduplicated');

    const subtaskRow = mainPage.locator('.subitem-row[data-sub-idx="0"]');
    await subtaskRow.locator('.status-btn').click();
    await mainPage.locator('#subdd-schedule-task-0 .status-dropdown-item.processing').click();
    let updatedSubtask = await mainPage.evaluate(() => JSON.parse(
      localStorage.getItem('weekly_tasks_' + getWeekKey(0)) || '[]'
    )[0].subItems[0]);
    assert.strictEqual(updatedSubtask.status, 'processing', 'subtask status command must remain interactive');

    await mainPage.locator('.subitem-row[data-sub-idx="0"] .subitem-text').dblclick();
    const subtaskEditor = mainPage.locator('#subtext-schedule-task-0 .subitem-text-input');
    await subtaskEditor.fill('预维护（已编辑）');
    await subtaskEditor.press('Enter');
    updatedSubtask = await mainPage.evaluate(() => JSON.parse(
      localStorage.getItem('weekly_tasks_' + getWeekKey(0)) || '[]'
    )[0].subItems[0]);
    assert.strictEqual(updatedSubtask.text, '预维护（已编辑）', 'subtask edit command must remain interactive');
    assert.strictEqual(updatedSubtask.subDate, schedule.date, 'subtask editing must preserve its selected date');
    assert.strictEqual(updatedSubtask.subTime, schedule.time, 'subtask editing must preserve its selected time');

    await mainPage.locator('.subitem-row[data-sub-idx="2"] .btn-danger').click();
    const subtaskCount = await mainPage.evaluate(() => JSON.parse(
      localStorage.getItem('weekly_tasks_' + getWeekKey(0)) || '[]'
    )[0].subItems.length);
    assert.strictEqual(subtaskCount, 2, 'subtask delete command must remain interactive');
    assert.deepStrictEqual(rendererErrors, [], 'subtask interactions must not raise renderer errors');

    console.log(`subtask schedule Electron interaction passed; screenshots=${mainCalendarScreenshotPath},${calendarScreenshotPath},${reminderScreenshotPath}`);
  } finally {
    if (electronApp) await electronApp.close().catch(() => {});
    fs.rmSync(profileDir, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
