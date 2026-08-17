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
      const windows = electronApp.windows();
      for (const window of windows) {
        if (await window.title() === title) return window;
      }
      return null;
    },
    Boolean,
    `Window not found: ${title}`
  );
}

async function getPetBounds(electronApp) {
  return electronApp.evaluate(({ BrowserWindow }) => {
    const petWindow = BrowserWindow.getAllWindows().find((window) => window.getTitle() === 'Desktop Pet');
    return petWindow ? petWindow.getBounds() : null;
  });
}

async function isPetWindowVisible(electronApp) {
  return electronApp.evaluate(({ BrowserWindow }) => {
    const petWindow = BrowserWindow.getAllWindows().find((window) => window.getTitle() === 'Desktop Pet');
    return !!(petWindow && petWindow.isVisible());
  });
}

async function getStablePetBounds(electronApp) {
  let previous = null;
  let stableSamples = 0;
  const result = await waitForValue(
    async () => {
      const bounds = await getPetBounds(electronApp);
      if (previous && JSON.stringify(previous) === JSON.stringify(bounds)) stableSamples += 1;
      else stableSamples = 0;
      previous = bounds;
      return { bounds, stableSamples };
    },
    (value) => value.bounds && value.stableSamples >= 4,
    'pet window bounds did not settle'
  );
  return result.bounds;
}

(async () => {
  const { _electron } = loadPlaywright();
  const projectRoot = path.resolve(__dirname, '..');
  const configuredExecutable = process.env.WORKBUDDY_E2E_EXECUTABLE;
  const electronPath = configuredExecutable
    ? path.resolve(configuredExecutable)
    : require(path.join(projectRoot, 'node_modules', 'electron'));
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'workbuddy-pet-e2e-'));
  const screenshotDir = path.join(projectRoot, 'artifacts');
  const screenshotPath = path.join(screenshotDir, 'pet-info-panel.png');
  const chestScreenshotPath = path.join(screenshotDir, 'pet-chest-panel.png');
  const feedingScreenshotPath = path.join(screenshotDir, 'pet-feeding-jump.png');
  const settingsScreenshotPath = path.join(screenshotDir, 'pet-visibility-setting.png');
  const talkScreenshotPath = path.join(screenshotDir, 'pet-talk-bubble.png');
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
        const windows = electronApp.windows();
        for (const window of windows) {
          if (await window.title() !== 'Desktop Pet') return window;
        }
        return null;
      },
      Boolean,
      'main window not found'
    );
    await petPage.waitForSelector('#pet');

    const initialBounds = await getStablePetBounds(electronApp);
    assert(initialBounds, 'pet window should exist');
    assert.strictEqual(await petPage.locator('body').getAttribute('data-surface-mode'), 'collapsed');
    const initialSettings = await petPage.evaluate(() => window.workbuddy.ipc.invoke('pet-get-settings'));
    const activitySnapshot = await petPage.evaluate(() => window.workbuddy.ipc.invoke('pet-get-activity-snapshot'));
    assert.strictEqual(activitySnapshot.monitoring, true, 'native global input monitoring must be running');
    assert.strictEqual(activitySnapshot.threshold, 60);
    assert.strictEqual(activitySnapshot.windowMs, 300000);
    const talkMessage = '看看远处，让眼睛放松一下吧。';
    await electronApp.evaluate(({ BrowserWindow }, payload) => {
      const petWindow = BrowserWindow.getAllWindows().find((window) => window.getTitle() === 'Desktop Pet');
      petWindow.webContents.send('pet-talk', payload);
    }, { message: talkMessage, durationMs: 3000 });
    await petPage.waitForFunction(() => document.body.dataset.talkVisible === 'true');
    assert.strictEqual(await petPage.locator('#pet-talk-bubble').textContent(), talkMessage);
    assert.strictEqual(await petPage.locator('#pet-talk-bubble').getAttribute('aria-hidden'), 'false');
    const talkLayout = await petPage.evaluate(() => {
      const pet = document.getElementById('pet').getBoundingClientRect();
      const talk = document.getElementById('pet-talk-bubble').getBoundingClientRect();
      return { petLeft: pet.left, talkRight: talk.right, talkWidth: talk.width, talkHeight: talk.height };
    });
    assert(talkLayout.talkRight < talkLayout.petLeft, 'talk bubble must stay to the left of the pet');
    assert(talkLayout.talkWidth >= 210 && talkLayout.talkHeight >= 50, 'talk bubble must keep a stable readable size');
    await petPage.screenshot({ path: talkScreenshotPath, omitBackground: true });
    assert(fs.statSync(talkScreenshotPath).size > 1000, 'talk screenshot should contain rendered content');
    await electronApp.evaluate(({ BrowserWindow }) => {
      const petWindow = BrowserWindow.getAllWindows().find((window) => window.getTitle() === 'Desktop Pet');
      const original = petWindow.setIgnoreMouseEvents;
      petWindow.__hitTestCalls = [];
      petWindow.setIgnoreMouseEvents = function recordIgnoreMouseEvents(ignore, options) {
        petWindow.__hitTestCalls.push({ ignore, forward: !!(options && options.forward) });
        return original.call(petWindow, ignore, options);
      };
    });
    const initialPetPosition = await petPage.locator('#pet').evaluate((node) => ({
      x: window.screenX + node.getBoundingClientRect().left,
      y: window.screenY + node.getBoundingClientRect().top
    }));

    await petPage.locator('#pet').hover();
    await petPage.waitForFunction(() => document.body.dataset.surfaceMode === 'expanded');
    assert.strictEqual(await petPage.locator('body').getAttribute('data-panel-side'), 'left');
    const expandedBounds = await getPetBounds(electronApp);
    assert.deepStrictEqual(expandedBounds, initialBounds, 'hover must not move or resize the native pet window');
    const expandedPetPosition = await petPage.locator('#pet').evaluate((node) => ({
      x: window.screenX + node.getBoundingClientRect().left,
      y: window.screenY + node.getBoundingClientRect().top
    }));
    assert.deepStrictEqual(expandedPetPosition, initialPetPosition, 'hover must keep the pet at the same screen position');
    await waitForValue(
      () => electronApp.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows().find((item) => item.getTitle() === 'Desktop Pet');
        return window.__hitTestCalls;
      }),
      (calls) => calls.some((call) => call.ignore === false),
      'pet hover did not enable mouse interaction'
    );
    await petPage.waitForTimeout(180);
    const bubbleLayout = await petPage.evaluate(() => {
      const pet = document.getElementById('pet').getBoundingClientRect();
      const info = document.getElementById('pet-info-action').getBoundingClientRect();
      const chest = document.getElementById('pet-chest-action').getBoundingClientRect();
      const panel = document.getElementById('pet-info-panel').getBoundingClientRect();
      const petCenter = { x: pet.left + (pet.width / 2), y: pet.top + (pet.height / 2) };
      const radius = (bubble) => Math.hypot(
        bubble.left + (bubble.width / 2) - petCenter.x,
        bubble.top + (bubble.height / 2) - petCenter.y
      );
      return {
        infoLeft: info.left,
        infoTop: info.top,
        infoBottom: info.bottom,
        infoGap: pet.left - info.right,
        infoRadius: radius(info),
        chestLeft: chest.left,
        chestTop: chest.top,
        chestGap: pet.left - chest.right,
        chestRadius: radius(chest),
        panelGap: info.left - panel.right
      };
    });
    assert.strictEqual(bubbleLayout.chestLeft, bubbleLayout.infoLeft, 'feature bubbles must use one fixed side');
    assert(bubbleLayout.infoGap >= 13 && bubbleLayout.chestGap >= 13, 'bubbles must not overlap the pet');
    assert(bubbleLayout.chestTop - bubbleLayout.infoBottom >= 60, 'feature bubbles need clear spacing on the arc');
    assert(Math.abs(bubbleLayout.infoRadius - bubbleLayout.chestRadius) <= 1, 'bubbles must share one circular radius');
    assert(bubbleLayout.infoTop < bubbleLayout.chestTop, 'info must remain above chest on the fixed left arc');
    assert(bubbleLayout.panelGap >= 1, 'the hidden panel transition must not overlap the bubbles');

    await petPage.locator('#pet-info-action').click();
    await petPage.waitForFunction(() => document.body.dataset.infoOpen === 'true');
    await petPage.waitForTimeout(180);
    const openPanelGap = await petPage.evaluate(() => {
      const info = document.getElementById('pet-info-action').getBoundingClientRect();
      const panel = document.getElementById('pet-info-panel').getBoundingClientRect();
      return info.left - panel.right;
    });
    assert(openPanelGap >= 7, 'the open panel must keep clear of the bubbles');
    assert.strictEqual(await petPage.locator('#pet-info-name').textContent(), 'CodeNoNo');
    assert.strictEqual(await petPage.locator('#pet-info-age').textContent(), '1 天');
    assert.strictEqual(await petPage.locator('#pet-info-status').textContent(), '摸鱼中');

    await mainPage.evaluate(() => window.workbuddy.ipc.send('pet-domain-event', 'focus.started', {}));
    await petPage.waitForFunction(() => document.getElementById('pet-info-status').textContent === '工作中');

    await petPage.screenshot({ path: screenshotPath, omitBackground: true });
    const screenshotStat = fs.statSync(screenshotPath);
    assert(screenshotStat.size > 1000, 'pet screenshot should contain rendered content');

    await petPage.locator('#pet-chest-action').click();
    await petPage.waitForFunction(() => document.body.dataset.chestOpen === 'true');
    assert.strictEqual(await petPage.locator('#pet-chest-status').textContent(), '可开启');
    await petPage.locator('#pet-chest-open').click();
    const chestSettings = await waitForValue(
      () => petPage.evaluate(() => window.workbuddy.ipc.invoke('pet-get-settings')),
      (settings) => Object.values(settings.foodInventory).reduce((sum, count) => sum + count, 0) === 1,
      'opening the chest did not add one food item'
    );
    assert(Number.isFinite(chestSettings.chestNextAvailableAt));
    const awardedFoodId = Object.keys(chestSettings.foodInventory).find((foodId) => chestSettings.foodInventory[foodId] === 1);
    assert(awardedFoodId, 'awarded food should be visible in the shared inventory');
    await petPage.waitForFunction(() => /^29:5[7-9]$/.test(document.getElementById('pet-chest-status').textContent));
    await petPage.screenshot({ path: chestScreenshotPath, omitBackground: true });
    assert(fs.statSync(chestScreenshotPath).size > 1000, 'chest screenshot should contain rendered content');

    await petPage.evaluate(() => {
      window.__feedIntents = [];
      window.workbuddy.ipc.on('pet-intent', (_event, intent) => window.__feedIntents.push(intent));
    });
    await petPage.locator(`[data-feed-food="${awardedFoodId}"]`).click();
    const fedSettings = await waitForValue(
      () => petPage.evaluate(() => window.workbuddy.ipc.invoke('pet-get-settings')),
      (settings) => settings.affectionByPet.codenono === 15 && settings.foodInventory[awardedFoodId] === 0,
      'feeding did not consume the item and increase affection'
    );
    assert.strictEqual(fedSettings.affectionByPet.raze, 0, 'other pets must keep independent affection');
    await petPage.waitForFunction(() => window.__feedIntents.some((intent) => (
      intent.state === 'jumping' && intent.source === 'user' && intent.durationMs === 2000
    )));
    await petPage.waitForFunction(() => getComputedStyle(document.getElementById('pet')).backgroundPositionY === '-832px');
    await petPage.screenshot({ path: feedingScreenshotPath, omitBackground: true });
    assert(fs.statSync(feedingScreenshotPath).size > 1000, 'feeding jump screenshot should contain rendered content');
    await petPage.waitForTimeout(2100);
    assert.notStrictEqual(
      await petPage.locator('#pet').evaluate((node) => getComputedStyle(node).backgroundPositionY),
      '-832px',
      'feeding jump must end after two seconds'
    );
    await petPage.locator('#pet-info-action').click();
    await petPage.waitForFunction(() => document.body.dataset.infoOpen === 'true');
    assert.strictEqual(await petPage.locator('#pet-info-affection').textContent(), '1（15/100）');

    await petPage.locator('#pet-info-close').click();
    await petPage.evaluate(() => {
      document.getElementById('pet').dispatchEvent(new MouseEvent('mouseleave'));
      document.getElementById('pet-actions').dispatchEvent(new MouseEvent('mouseleave'));
      document.getElementById('pet-surface').dispatchEvent(new MouseEvent('mouseleave'));
    });
    await petPage.waitForFunction(() => document.body.dataset.surfaceMode === 'collapsed');
    const collapsedBounds = await getPetBounds(electronApp);
    const finalSettings = await petPage.evaluate(() => window.workbuddy.ipc.invoke('pet-get-settings'));
    assert.deepStrictEqual(finalSettings.position, initialSettings.position, 'bubble and panel interaction must not start a pet drag');
    assert.deepStrictEqual(collapsedBounds, initialBounds, 'collapse must only hide controls');
    assert.strictEqual(await petPage.locator('body').getAttribute('data-talk-visible'), 'false');
    const hitTestCalls = await electronApp.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows().find((item) => item.getTitle() === 'Desktop Pet');
      return window.__hitTestCalls;
    });
    assert(hitTestCalls.some((call) => call.ignore === true && call.forward === true), 'hidden controls must restore desktop click-through');

    await mainPage.evaluate(() => {
      if (!document.getElementById('settingsPanel').classList.contains('show')) toggleSettings();
    });
    const petOption = mainPage.locator('.pet-icon-btn[data-pet-id="codenono"]');
    await petOption.dblclick();
    const petLabel = petOption.locator('.pet-label');
    assert.strictEqual(await petLabel.getAttribute('contenteditable'), 'true', 'double-click should enter pet rename mode');
    await petLabel.fill('Buddy');
    assert.strictEqual(await petLabel.textContent(), 'Buddy');
    await petLabel.press('Enter');
    const renameResult = await waitForValue(
      async () => ({
        settings: await petPage.evaluate(() => window.workbuddy.ipc.invoke('pet-get-settings')),
        petName: await petPage.locator('#pet-info-name').textContent()
      }),
      (value) => value.settings.names.codenono === 'Buddy' && value.petName === 'Buddy',
      'pet rename was not saved'
    );
    const renamedSettings = renameResult.settings;
    assert.strictEqual(renamedSettings.names.codenono, 'Buddy');

    const otherPetOption = mainPage.locator('.pet-icon-btn[data-pet-id="raze"]');
    await otherPetOption.dblclick();
    const otherPetLabel = otherPetOption.locator('.pet-label');
    assert.strictEqual(await otherPetLabel.getAttribute('contenteditable'), 'true');
    await otherPetLabel.fill('Mini');
    await otherPetLabel.press('Enter');
    const otherRenameSettings = await waitForValue(
      () => petPage.evaluate(() => window.workbuddy.ipc.invoke('pet-get-settings')),
      (settings) => settings.names.raze === 'Mini',
      'unselected pet rename was not saved'
    );
    assert.strictEqual(otherRenameSettings.selectedPetId, 'raze', 'double-click should preserve the existing select-and-rename behavior');
    assert.strictEqual(otherRenameSettings.affectionByPet.codenono, 15);
    assert.strictEqual(otherRenameSettings.affectionByPet.raze, 0, 'switching pets must not copy affection');

    const visibilityToggle = mainPage.locator('#petVisibilityToggle');
    assert.strictEqual(await visibilityToggle.isChecked(), true);
    await visibilityToggle.setChecked(false);
    await waitForValue(
      () => isPetWindowVisible(electronApp),
      (visible) => visible === false,
      'settings toggle did not hide the pet'
    );
    assert.strictEqual(await visibilityToggle.isChecked(), false);
    await visibilityToggle.setChecked(true);
    await waitForValue(
      () => isPetWindowVisible(electronApp),
      (visible) => visible === true,
      'settings toggle did not restore the hidden pet'
    );
    assert.strictEqual(await visibilityToggle.isChecked(), true);
    await mainPage.locator('#petGrid').locator('..').screenshot({ path: settingsScreenshotPath });
    assert(fs.statSync(settingsScreenshotPath).size > 1000, 'pet visibility setting screenshot should contain rendered content');

    console.log(`pet Electron interaction passed; screenshots=${screenshotPath},${chestScreenshotPath},${feedingScreenshotPath},${settingsScreenshotPath},${talkScreenshotPath}`);
  } finally {
    if (electronApp) await electronApp.close().catch(() => {});
    fs.rmSync(profileDir, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
