const { app, BrowserWindow, ipcMain, screen, Tray, globalShortcut, Menu, net, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { exec, spawn } = require('child_process');
const os = require('os');
const crypto = require('crypto');
const PetCatalog = require('./pet-catalog');
const PetActivity = require('./pet-activity-monitor');
const PetTalk = require('./pet-talk');
const SubtaskReminder = require('./subtask-reminder');
const PetProgression = require('./pet-progression');
const { PetController, DOMAIN_EVENT_TYPES } = require('./pet-controller');
const PetSurfaceLayout = require('./pet-surface-layout');

function guardProcessStream(stream, streamName) {
  if (!stream || typeof stream.on !== 'function') return;
  stream.on('error', (err) => {
    if (err && err.code === 'EPIPE') return;
    try {
      const message = err && (err.stack || err.message) ? (err.stack || err.message) : String(err || 'unknown stream error');
      fs.appendFileSync(
        path.join(os.tmpdir(), 'weekly-tasks-stream-errors.log'),
        `[${new Date().toISOString()}] ${streamName}: ${message}\n`
      );
    } catch (_) {}
  });
}

guardProcessStream(process.stdout, 'stdout');
guardProcessStream(process.stderr, 'stderr');
// require('@electron/remote/main').initialize(); // 暂时禁用，兼容性问题

// ===== 配置 =====
function envOrDefault(name, fallback = '') {
  const value = process.env[name];
  return value === undefined || value === null || value === '' ? fallback : value;
}

function appendQuery(url, params) {
  const filtered = Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== '');
  if (!filtered.length) return url;
  const query = filtered
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
  return `${url}${url.includes('?') ? '&' : '?'}${query}`;
}

const GITHUB_REPO = envOrDefault('WEEKLY_TASKS_GITHUB_REPO', 'jieeeer/weekly-tasks-app');
const GITHUB_TOKEN = envOrDefault('WEEKLY_TASKS_GITHUB_TOKEN');
const GITEE_REPO = envOrDefault('WEEKLY_TASKS_GITEE_REPO', 'jieeeer/weekly-tasks-app');
const GITEE_TOKEN = envOrDefault('WEEKLY_TASKS_GITEE_TOKEN');
const GH_MIRROR = envOrDefault('WEEKLY_TASKS_GH_MIRROR');
const ASAR_ASSET_NAME = envOrDefault('WEEKLY_TASKS_ASAR_ASSET_NAME', 'app.asar');
const RELEASE_VERSION = envOrDefault('WEEKLY_TASKS_RELEASE_VERSION', (app.getVersion ? app.getVersion() : '1.4.1'));
const GITEE_ASSETS_REF = envOrDefault('WEEKLY_TASKS_GITEE_ASSETS_REF', `update-assets-v${RELEASE_VERSION}`);
const PROXY_URL = envOrDefault('WEEKLY_TASKS_PROXY_URL');
const BAIDU_TRANS_APP_ID = envOrDefault('WEEKLY_TASKS_BAIDU_TRANS_APP_ID', '20260514002613257');
const BAIDU_TRANS_KEY = envOrDefault('WEEKLY_TASKS_BAIDU_TRANS_KEY', 'm_0SQrumzy0kOnlLiQpV');
const BAIDU_TRANS_URL = 'https://fanyi-api.baidu.com/api/trans/vip/translate';
const ASAR_UPDATE_SOURCES = [
  { name: 'Gitee contents API 国内直连', api: appendQuery(`https://gitee.com/api/v5/repos/${GITEE_REPO}/contents/releases`, { access_token: GITEE_TOKEN, ref: GITEE_ASSETS_REF || undefined }), token: null, kind: 'gitee-api' },
  { name: 'GitHub 官方', api: `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, token: GITHUB_TOKEN, kind: 'github' }
];

// ===== 单实例锁 =====
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) { app.quit(); return; }

// 第二实例：聚焦已有窗口
app.on('second-instance', (_event, _cmd, _wd) => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

let mainWindow = null;
let petWindow = null;
let tray = null;
let willQuit = false;
let normalWindowBounds = null;
let smallWindowMode = false;
const SMALL_WINDOW_WIDTH = 380;
const SMALL_WINDOW_HEIGHT = 320;
let petVisible = true;
let _petDragStartX = 0, _petDragStartY = 0;
let petSettingsCache = null;
let petSettingsWriteTimer = null;
let petAnchor = null;
let petSurfaceMode = 'collapsed';
let currentPetSurfaceLayout = null;
let petSurfaceInteractive = null;
let petDomainActivityStatus = 'slacking';
let petInputActivityActive = false;
let globalInputHook = null;
let globalInputListeners = null;
let petActivityTickTimer = null;
let petInputAnimationTimer = null;
const pressedGlobalKeys = new Set();

function syncPetActivityStatus() {
  const effectiveStatus = petInputActivityActive || petDomainActivityStatus === 'working'
    ? 'working'
    : 'slacking';
  if (loadPetSettings().activityStatus !== effectiveStatus) updatePetSettings({ activityStatus: effectiveStatus });
}

const petController = new PetController((intent) => {
  if (petWindow && !petWindow.isDestroyed()) {
    petWindow.webContents.send('pet-intent', intent);
  }
}, {
  onActivityStatus(status) {
    petDomainActivityStatus = PetCatalog.normalizeActivityStatus(status);
    syncPetActivityStatus();
  }
});

const petActivityAnimationGate = new PetActivity.PetActivityAnimationGate();

function finishPetInputAnimation() {
  if (petInputAnimationTimer) clearTimeout(petInputAnimationTimer);
  petInputAnimationTimer = null;
  petActivityAnimationGate.finish();
}

function playPetInputAnimationOnce() {
  if (!petActivityAnimationGate.start()) return false;
  petController.requestState('idle', {
    source: 'system',
    payload: { reason: 'global-input-base' }
  });
  petController.requestState('running', {
    source: 'system',
    durationMs: PetActivity.PROCESSING_ANIMATION_MS,
    payload: { reason: 'global-input' }
  });
  petInputAnimationTimer = setTimeout(finishPetInputAnimation, PetActivity.PROCESSING_ANIMATION_MS);
  return true;
}

function selectManualPetState(state) {
  if (!PetCatalog.hasAnimationState(state)) return null;
  finishPetInputAnimation();
  petActivityAnimationGate.setManualState(state);
  return petController.requestState(state, {
    source: 'user',
    payload: { reason: 'manual-selection' }
  });
}

const petActivityMonitor = new PetActivity.PetActivityMonitor({
  onInteraction() {
    playPetInputAnimationOnce();
  },
  onActivityChange(active) {
    petInputActivityActive = active === true;
    syncPetActivityStatus();
  }
});

function showPetTalk(payload) {
  if (!petVisible || !petWindow || petWindow.isDestroyed()) return false;
  petWindow.webContents.send('pet-talk', payload);
  return true;
}

const petTalkScheduler = new PetTalk.PetTalkScheduler({
  onTalk(_message, payload) {
    showPetTalk(payload);
  }
});

function startGlobalInputMonitoring() {
  if (globalInputHook) return;
  try {
    const hookModule = require('uiohook-napi');
    const hook = hookModule && hookModule.uIOhook;
    if (!hook || typeof hook.start !== 'function') throw new Error('uIOhook export is unavailable');
    const onKeyDown = (event) => {
      const keycode = Number(event && event.keycode);
      if (Number.isFinite(keycode)) {
        if (pressedGlobalKeys.has(keycode)) return;
        pressedGlobalKeys.add(keycode);
      }
      petActivityMonitor.recordInput('keyboard');
    };
    const onKeyUp = (event) => {
      const keycode = Number(event && event.keycode);
      if (Number.isFinite(keycode)) pressedGlobalKeys.delete(keycode);
    };
    const onMouseDown = () => petActivityMonitor.recordInput('mouse');
    hook.on('keydown', onKeyDown);
    hook.on('keyup', onKeyUp);
    hook.on('mousedown', onMouseDown);
    globalInputListeners = { onKeyDown, onKeyUp, onMouseDown };
    globalInputHook = hook;
    petDomainActivityStatus = 'slacking';
    petInputActivityActive = false;
    syncPetActivityStatus();
    hook.start();
    petActivityTickTimer = setInterval(() => petActivityMonitor.tick(), 1000);
    console.log(`[PetActivity] 全局输入监测已启动，5 分钟阈值=${PetActivity.DEFAULT_ACTIVITY_THRESHOLD}`);
  } catch (err) {
    globalInputHook = null;
    globalInputListeners = null;
    console.warn('[PetActivity] 全局输入监测启动失败:', err.message);
  }
}

function stopGlobalInputMonitoring() {
  if (petActivityTickTimer) clearInterval(petActivityTickTimer);
  petActivityTickTimer = null;
  finishPetInputAnimation();
  pressedGlobalKeys.clear();
  if (globalInputHook) {
    try {
      if (globalInputListeners && typeof globalInputHook.removeListener === 'function') {
        globalInputHook.removeListener('keydown', globalInputListeners.onKeyDown);
        globalInputHook.removeListener('keyup', globalInputListeners.onKeyUp);
        globalInputHook.removeListener('mousedown', globalInputListeners.onMouseDown);
      }
      if (typeof globalInputHook.stop === 'function') globalInputHook.stop();
    } catch (_) {}
  }
  globalInputHook = null;
  globalInputListeners = null;
}

function getDefaultPetSettings() {
  return {
    version: 3,
    selectedPetId: 'codenono',
    names: {},
    scale: 1,
    position: null,
    companionStartedAt: new Date().toISOString(),
    activityStatus: 'slacking',
    affectionByPet: PetProgression.normalizeAffectionByPet({}, PetCatalog.PETS.map((pet) => pet.id)),
    foodInventory: PetProgression.normalizeFoodInventory({}),
    chestNextAvailableAt: null,
    migratedFromLocalStorage: false
  };
}

function normalizePetSettings(value) {
  const source = value && typeof value === 'object' ? value : {};
  const defaults = getDefaultPetSettings();
  const selectedPetId = PetCatalog.has(source.selectedPetId) ? source.selectedPetId : defaults.selectedPetId;
  const names = {};
  if (source.names && typeof source.names === 'object' && !Array.isArray(source.names)) {
    PetCatalog.PETS.forEach((pet) => {
      const name = String(source.names[pet.id] || '').trim().replace(/\s+/g, ' ').slice(0, 8);
      if (name) names[pet.id] = name;
    });
  }
  const rawScale = Number(source.scale);
  const scale = Number.isFinite(rawScale) ? Math.min(2, Math.max(0.5, rawScale)) : defaults.scale;
  let position = null;
  if (source.position && Number.isFinite(Number(source.position.x)) && Number.isFinite(Number(source.position.y))) {
    position = { x: Math.round(Number(source.position.x)), y: Math.round(Number(source.position.y)) };
  }
  const rawCompanionStartedAt = new Date(source.companionStartedAt).getTime();
  const companionStartedAt = Number.isFinite(rawCompanionStartedAt) && rawCompanionStartedAt <= Date.now()
    ? new Date(rawCompanionStartedAt).toISOString()
    : defaults.companionStartedAt;
  return {
    version: 3,
    selectedPetId,
    names,
    scale,
    position,
    companionStartedAt,
    activityStatus: PetCatalog.normalizeActivityStatus(source.activityStatus),
    affectionByPet: PetProgression.normalizeAffectionByPet(
      source.affectionByPet,
      PetCatalog.PETS.map((pet) => pet.id)
    ),
    foodInventory: PetProgression.normalizeFoodInventory(source.foodInventory),
    chestNextAvailableAt: PetProgression.normalizeNextAvailableAt(source.chestNextAvailableAt),
    migratedFromLocalStorage: source.migratedFromLocalStorage === true
  };
}

function getPetSettingsPath() {
  return path.join(app.getPath('userData'), 'pet-settings.json');
}

function loadPetSettings() {
  if (petSettingsCache) return petSettingsCache;
  try {
    const storedSettings = JSON.parse(fs.readFileSync(getPetSettingsPath(), 'utf8'));
    petSettingsCache = normalizePetSettings(storedSettings);
    if (storedSettings.version !== petSettingsCache.version || !storedSettings.companionStartedAt || !storedSettings.activityStatus) {
      schedulePetSettingsWrite();
    }
  } catch (_) {
    petSettingsCache = getDefaultPetSettings();
    schedulePetSettingsWrite();
  }
  return petSettingsCache;
}

function flushPetSettings() {
  if (petSettingsWriteTimer) clearTimeout(petSettingsWriteTimer);
  petSettingsWriteTimer = null;
  if (!petSettingsCache || !app.isReady()) return;
  try {
    fs.writeFileSync(getPetSettingsPath(), JSON.stringify(petSettingsCache, null, 2), 'utf8');
  } catch (err) {
    console.log('[Pet] 保存设置失败:', err.message);
  }
}

function schedulePetSettingsWrite() {
  if (petSettingsWriteTimer) clearTimeout(petSettingsWriteTimer);
  petSettingsWriteTimer = setTimeout(flushPetSettings, 250);
}

function clonePetSettings() {
  return JSON.parse(JSON.stringify(loadPetSettings()));
}

function broadcastPetSettings() {
  const settings = clonePetSettings();
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('pet-settings-changed', settings);
  if (petWindow && !petWindow.isDestroyed()) petWindow.webContents.send('pet-settings', settings);
}

function updatePetSettings(patch, broadcast = true) {
  const current = loadPetSettings();
  const input = patch && typeof patch === 'object' ? patch : {};
  const merged = Object.assign({}, current, input, {
    names: Object.assign({}, current.names, input.names && typeof input.names === 'object' ? input.names : {}),
    affectionByPet: Object.assign(
      {},
      current.affectionByPet,
      input.affectionByPet && typeof input.affectionByPet === 'object' ? input.affectionByPet : {}
    ),
    foodInventory: Object.assign(
      {},
      current.foodInventory,
      input.foodInventory && typeof input.foodInventory === 'object' ? input.foodInventory : {}
    )
  });
  petSettingsCache = normalizePetSettings(merged);
  schedulePetSettingsWrite();
  if (broadcast) broadcastPetSettings();
  return clonePetSettings();
}

function getPetSurfaceWorkArea(anchor, petSize) {
  const point = {
    x: Math.round(anchor.x + (petSize.width / 2)),
    y: Math.round(anchor.y + (petSize.height / 2))
  };
  return screen.getDisplayNearestPoint(point).workArea;
}

function resolvePetSurfaceLayout(mode) {
  const settings = loadPetSettings();
  const petSize = PetSurfaceLayout.getPetSize(settings.scale);
  if (!petAnchor) {
    const primaryWorkArea = screen.getPrimaryDisplay().workArea;
    petAnchor = settings.position || {
      x: primaryWorkArea.x + primaryWorkArea.width - petSize.width - 28,
      y: primaryWorkArea.y + primaryWorkArea.height - petSize.height - 52
    };
  }
  const workArea = getPetSurfaceWorkArea(petAnchor, petSize);
  const geometry = PetSurfaceLayout.computePetSurfaceLayout({
    mode: 'expanded',
    anchor: petAnchor,
    petSize,
    workArea
  });
  petAnchor = { x: geometry.anchor.x, y: geometry.anchor.y };
  return Object.freeze(Object.assign({}, geometry, {
    mode: mode === 'expanded' ? 'expanded' : 'collapsed'
  }));
}

function applyPetSurfaceMode(mode) {
  petSurfaceMode = mode === 'expanded' ? 'expanded' : 'collapsed';
  currentPetSurfaceLayout = resolvePetSurfaceLayout(petSurfaceMode);
  if (petWindow && !petWindow.isDestroyed()) {
    const currentBounds = petWindow.getBounds();
    const nextBounds = currentPetSurfaceLayout.window;
    if (currentBounds.x !== nextBounds.x || currentBounds.y !== nextBounds.y
      || currentBounds.width !== nextBounds.width || currentBounds.height !== nextBounds.height) {
      petWindow.setBounds(nextBounds, false);
    }
    petWindow.webContents.send('pet-surface-layout', currentPetSurfaceLayout);
  }
  return currentPetSurfaceLayout;
}

function setPetSurfaceInteractive(interactive) {
  const nextInteractive = interactive === true;
  if (!petWindow || petWindow.isDestroyed() || petSurfaceInteractive === nextInteractive) return;
  petSurfaceInteractive = nextInteractive;
  if (nextInteractive) petWindow.setIgnoreMouseEvents(false);
  else petWindow.setIgnoreMouseEvents(true, { forward: true });
}

function movePetAnchor(targetX, targetY, persist) {
  const requestedX = Math.round(Number(targetX));
  const requestedY = Math.round(Number(targetY));
  if (!Number.isFinite(requestedX) || !Number.isFinite(requestedY)) return null;
  petAnchor = { x: requestedX, y: requestedY };
  const layout = applyPetSurfaceMode(petSurfaceMode);
  if (persist) updatePetSettings({ position: { x: layout.anchor.x, y: layout.anchor.y } }, false);
  return layout;
}

// ===== asar 热更新状态 =====
let _pendingAsarPath = null;
let _pendingVersion = null;

// ===== 工具函数 =====

function clearPendingAsarUpdate(reason) {
  if (reason) console.log(`[Update] 清空待更新状态: ${reason}`);
  _pendingAsarPath = null;
  _pendingVersion = null;
}

function compareVersions(v1, v2) {
  const p1 = (v1 || '').replace(/^v/, '').split('.').map(Number);
  const p2 = (v2 || '').replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const a = p1[i] || 0, b = p2[i] || 0;
    if (a > b) return 1;
    if (a < b) return -1;
  }
  return 0;
}

function getHeaderValue(headers, name) {
  if (!headers) return '';
  const direct = headers[name] ?? headers[name.toLowerCase()] ?? headers[name.toUpperCase()];
  if (Array.isArray(direct)) return String(direct[0] || '');
  if (direct !== undefined && direct !== null) return String(direct);
  const target = String(name).toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === target) {
      const value = headers[key];
      return Array.isArray(value) ? String(value[0] || '') : String(value || '');
    }
  }
  return '';
}

function shouldRejectForContentLength(headers, receivedBytes) {
  const expectedBytes = Number(getHeaderValue(headers, 'content-length') || 0);
  const encoding = getHeaderValue(headers, 'content-encoding').toLowerCase();
  if (!expectedBytes || encoding) return false;
  return receivedBytes < expectedBytes;
}

// 用 electron net 模块请求（支持系统代理）
// token 可选，不传则不加 Authorization 头
function netGet(url, token) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finishResolve = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const finishReject = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const req = net.request({ url, method: 'GET' });
    req.setHeader('User-Agent', 'weekly-tasks-app');
    if (token) {
      req.setHeader('Authorization', `token ${token}`);
    }
    // GitHub API 需要 Accept 头，Gitee 不需要
    if (url.includes('github.com')) {
      req.setHeader('Accept', 'application/vnd.github.v3+json');
    }
    req.on('response', (resp) => {
      const chunks = [];
      let receivedBytes = 0;
      const expectedBytes = Number(getHeaderValue(resp.headers, 'content-length') || 0);

      resp.on('data', (c) => {
        receivedBytes += c.length;
        chunks.push(c);
      });
      resp.on('aborted', () => {
        finishReject(new Error(`网络响应中断：已接收 ${receivedBytes}/${expectedBytes || '?'} 字节`));
      });
      resp.on('error', (e) => {
        finishReject(new Error(`网络响应错误：${e.message}`));
      });
      resp.on('end', () => {
        if (settled) return;
        if (shouldRejectForContentLength(resp.headers, receivedBytes)) {
          return finishReject(new Error(`网络响应不完整：已接收 ${receivedBytes}/${expectedBytes} 字节`));
        }
        const raw = Buffer.concat(chunks).toString('utf8');
        if (resp.statusCode >= 300 && resp.statusCode < 400 && resp.headers.location) {
          return netGet(resp.headers.location, token).then(finishResolve).catch(finishReject);
        }
        try { finishResolve({ statusCode: resp.statusCode, data: JSON.parse(raw), rawBytes: receivedBytes }); }
        catch { finishResolve({ statusCode: resp.statusCode, data: raw, rawBytes: receivedBytes }); }
      });
    });
    req.on('abort', () => finishReject(new Error('网络请求被中止')));
    req.on('error', finishReject);
    req.end();
  });
}

async function translateWithBaidu(payload) {
  const request = payload && typeof payload === 'object' ? payload : {};
  const text = String(request.text || '').trim();
  const allowedLanguages = new Set(['auto', 'zh', 'en', 'kor', 'jp', 'ru']);
  const from = allowedLanguages.has(request.from) ? request.from : 'auto';
  const to = allowedLanguages.has(request.to) && request.to !== 'auto' ? request.to : 'zh';
  if (!text) throw new Error('翻译文本不能为空');
  if (text.length > 5000) throw new Error('单次翻译文本不能超过 5000 个字符');
  if (!BAIDU_TRANS_APP_ID || !BAIDU_TRANS_KEY) throw new Error('百度翻译凭据未配置');

  const salt = Date.now().toString();
  const sign = crypto
    .createHash('md5')
    .update(BAIDU_TRANS_APP_ID + text + salt + BAIDU_TRANS_KEY, 'utf8')
    .digest('hex');
  const url = appendQuery(BAIDU_TRANS_URL, {
    q: text,
    from,
    to,
    appid: BAIDU_TRANS_APP_ID,
    salt,
    sign
  });
  const response = await netGet(url);
  if (!response || response.statusCode !== 200 || !response.data || typeof response.data !== 'object') {
    throw new Error(`翻译服务响应异常 (${response && response.statusCode ? response.statusCode : 'unknown'})`);
  }
  if (response.data.error_code) {
    throw new Error('翻译失败: ' + (response.data.error_msg || `错误码 ${response.data.error_code}`));
  }
  const result = (response.data.trans_result || []).map((item) => item && item.dst).filter(Boolean).join('\n');
  if (!result) throw new Error('翻译结果为空');
  return result;
}

// 下载文件到本地（优先用 curl.exe + 代理，失败则 PowerShell 备用）
function netDownload(url, destPath) {
  return new Promise((resolve, reject) => {
    const curlPath = 'C:\\Program Files\\Git\\mingw64\\bin\\curl.exe';
    const useCurl = fs.existsSync(curlPath);
    // 构造 curl 代理参数
    const proxyArgs = [];
    if (PROXY_URL) {
      proxyArgs.push('--proxy', PROXY_URL);
    }
    // 也设置环境变量（防止 --proxy 不生效）
    const env = Object.assign({}, process.env);
    if (PROXY_URL) {
      env.http_proxy = PROXY_URL;
      env.https_proxy = PROXY_URL;
      env.HTTP_PROXY = PROXY_URL;
      env.HTTPS_PROXY = PROXY_URL;
    }
    if (useCurl) {
      console.log(`[Update] 使用 curl.exe 下载: ${url}`);
      const args = ['-L', '-k', '-f', '--max-time', '60', '-o', destPath, url].concat(proxyArgs);
      const proc = spawn(curlPath, args, { env });
      proc.on('close', (code) => {
        if (code === 0) {
          console.log(`[Update] curl 下载成功: ${destPath}`);
          resolve();
        } else {
          console.log(`[Update] curl 失败 code=${code}，尝试 PowerShell...`);
          netDownloadPowerShell(url, destPath).then(resolve).catch(reject);
        }
      });
      proc.on('error', (e) => {
        console.log(`[Update] curl 启动失败: ${e.message}，尝试 PowerShell...`);
        netDownloadPowerShell(url, destPath).then(resolve).catch(reject);
      });
    } else {
      netDownloadPowerShell(url, destPath).then(resolve).catch(reject);
    }
  });
}

// PowerShell Invoke-WebRequest 下载（走系统 IE 代理，国内必备）
function netDownloadPowerShell(url, destPath) {
  return new Promise((resolve, reject) => {
    const ps = `Invoke-WebRequest -Uri '${url.replace(/'/g, "''")}' -OutFile '${destPath.replace(/'/g, "''")}' -TimeoutSec 120 -UseBasicParsing`;
    console.log('[Update] 使用 PowerShell 下载...');
    const proc = spawn('powershell', ['-NoProfile', '-Command', ps], { windowsHide: true });
    proc.on('close', (code) => {
      if (code === 0 && fs.existsSync(destPath)) {
        console.log('[Update] PowerShell 下载成功');
        resolve();
      } else {
        reject(new Error('PowerShell 下载失败，退出码=' + code));
      }
    });
    proc.on('error', reject);
  });
}

function getGiteeContentApiUrl(version, fileName) {
  const ref = getGiteeAssetRef(version);
  const filePath = `releases/v${version}/${fileName}`;
  return appendQuery(`https://gitee.com/api/v5/repos/${GITEE_REPO}/contents/${encodeURIComponent(filePath)}`, {
    access_token: GITEE_TOKEN,
    ref
  });
}

function getGiteeAssetRef(version) {
  return GITEE_ASSETS_REF || `update-assets-v${version}`;
}

// net.request 备用下载（原来的逻辑）
function netDownloadFallback(url, destPath) {
  return new Promise((resolve, reject) => {
    const req = net.request({ url, method: 'GET' });
    req.setHeader('User-Agent', 'weekly-tasks-app');
    req.on('response', (resp) => {
      if (resp.statusCode >= 300 && resp.statusCode < 400 && resp.headers.location) {
        return resolve(netDownloadFallback(resp.headers.location, destPath));
      }
      const file = fs.createWriteStream(destPath);
      resp.pipe(file);
      file.on('close', resolve);
      resp.on('error', (e) => { file.destroy(); reject(e); });
    });
    req.on('error', reject);
    req.end();
  });
}

function getReleaseVersion(source, data) {
  if (!data || typeof data !== 'object') return '';
  const raw = data.tag_name || data.name || '';
  return String(raw || '').replace(/^v/, '');
}

function parseReleaseNotes(value) {
  const raw = Array.isArray(value)
    ? value.map(item => {
        if (typeof item === 'string') return item;
        if (!item || typeof item !== 'object') return '';
        return item.note || item.notes || item.body || item.text || '';
      }).join('\n')
    : String(value || '');

  const publicStartMarker = '<!-- workbuddy:public-notes:start -->';
  const publicEndMarker = '<!-- workbuddy:public-notes:end -->';
  const publicStart = raw.indexOf(publicStartMarker);
  const publicEnd = raw.indexOf(publicEndMarker, publicStart + publicStartMarker.length);
  const visibleRaw = publicStart >= 0 && publicEnd > publicStart
    ? raw.slice(publicStart + publicStartMarker.length, publicEnd)
    : raw;

  return visibleRaw
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !/^#{1,6}\s+/.test(line) && !/^[-=_]{3,}$/.test(line) && !/^<!--.*-->$/.test(line))
    .map(line => line
      .replace(/^[-*+]\s+/, '')
      .replace(/^\d+[.)]\s+/, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_`]/g, '')
      .trim())
    .filter(Boolean)
    .slice(0, 8);
}

function parseGiteeReleaseDirectory(data) {
  if (!Array.isArray(data)) return null;
  const versions = data
    .map(item => item && item.name)
    .filter(name => /^v\d+\.\d+\.\d+$/.test(String(name || '')))
    .map(name => String(name).replace(/^v/, ''));
  if (!versions.length) return null;
  versions.sort((a, b) => compareVersions(b, a));
  const version = versions[0];
  return {
    source: 'Gitee contents API 国内直连',
    kind: 'gitee-api',
    version,
    assetUrl: getGiteeContentApiUrl(version, ASAR_ASSET_NAME)
  };
}

function getAsarAssetUrl(source, data, version) {
  if (source.kind === 'gitee-api') {
    return getGiteeContentApiUrl(version, ASAR_ASSET_NAME);
  }
  const assets = Array.isArray(data && data.assets) ? data.assets : [];
  const asarAsset = assets.find(asset => asset && asset.name === ASAR_ASSET_NAME);
  if (asarAsset) {
    return asarAsset.browser_download_url || asarAsset.url || '';
  }
  return `https://github.com/${GITHUB_REPO}/releases/download/v${version}/${ASAR_ASSET_NAME}`;
}

async function resolveAsarRelease() {
  const results = await Promise.all(ASAR_UPDATE_SOURCES.map(async (source) => {
    try {
      const r = await netGet(source.api, source.token);
      if (!r || r.statusCode !== 200) throw new Error(`${source.name} API ${r?.statusCode}`);
      if (source.kind === 'gitee-api') {
        const release = parseGiteeReleaseDirectory(r.data);
        if (!release) throw new Error(`${source.name} 未找到 releases/vx.y.z 目录`);
        console.log(`[Update] ${source.name} latest: v${release.version}`);
        return release;
      }
      const version = getReleaseVersion(source, r.data);
      if (!version) throw new Error(`${source.name} 版本号为空`);
      const assetUrl = getAsarAssetUrl(source, r.data, version);
      if (!assetUrl) throw new Error(`${source.name} 未找到 ${ASAR_ASSET_NAME}`);
      console.log(`[Update] ${source.name} latest: v${version}`);
      return {
        source: source.name,
        kind: source.kind,
        version,
        assetUrl,
        releaseNotes: parseReleaseNotes(r.data.body || r.data.releaseNotes)
      };
    } catch (e) {
      console.log(`[Update] ${source.name} 查询失败: ${e.message}`);
      return { source: source.name, error: e.message };
    }
  }));

  const available = results.filter(item => item.version && item.assetUrl);
  if (!available.length) {
    throw new Error('无法获取最新版本：' + results.map(item => `${item.source}: ${item.error || '无可用资源'}`).join('; '));
  }

  available.sort((a, b) => {
    const cmp = compareVersions(b.version, a.version);
    if (cmp !== 0) return cmp;
    const priority = { 'gitee-api': 0, 'github': 1 };
    return (priority[a.kind] ?? 99) - (priority[b.kind] ?? 99);
  });

  const latestVersion = available[0].version;
  const candidates = available.filter(item => compareVersions(item.version, latestVersion) === 0);
  const notesCandidate = candidates.find(item => Array.isArray(item.releaseNotes) && item.releaseNotes.length);
  const latest = {
    ...candidates[0],
    candidates,
    releaseNotes: notesCandidate ? notesCandidate.releaseNotes : []
  };
  console.log(`[Update] Final latest: v${latest.version} from ${latest.source}`);
  return latest;
}

// ===== asar 热更新：仅检查版本（不下载，用于启动自动检查）=====
async function checkAsarVersion() {
  const release = await resolveAsarRelease();
  const currentVer = app.getVersion();
  if (compareVersions(release.version, currentVer) <= 0) {
    return { status: 'not-available', version: currentVer };
  }
  return {
    status: 'available',
    version: release.version,
    source: release.source,
    releaseNotes: release.releaseNotes || []
  };
}

async function downloadFromGiteeContentApi(url, destPath) {
  const r = await netGet(url);
  if (!r || r.statusCode !== 200 || !r.data || typeof r.data !== 'object') {
    throw new Error(`Gitee contents API ${r?.statusCode || '无响应'}`);
  }
  if (r.data.encoding !== 'base64' || !r.data.content) {
    throw new Error('Gitee contents API 未返回 base64 文件内容');
  }
  const content = String(r.data.content).replace(/\s/g, '');
  const expectedSize = Number(r.data.size || 0);
  const decoded = Buffer.from(content, 'base64');
  const decodedSize = decoded.length;
  if (expectedSize > 0 && decodedSize !== expectedSize) {
    throw new Error(`Gitee contents API 文件不完整：解码后 ${decodedSize}/${expectedSize} 字节`);
  }
  if (decodedSize < 1024) {
    throw new Error(`Gitee contents API 文件过小：${decodedSize} 字节`);
  }
  fs.writeFileSync(destPath, decoded);
  const stats = fs.statSync(destPath);
  if (stats.size !== decodedSize) {
    throw new Error(`写入 app.asar 不完整：${stats.size}/${decodedSize} 字节`);
  }
}

function buildAsarDownloadCandidates(release, githubMirror) {
  const releases = release.candidates && release.candidates.length ? release.candidates : [release];
  const urls = [];
  for (const candidate of releases) {
    if (candidate.kind === 'gitee-api') {
      urls.push({ name: candidate.source, url: candidate.assetUrl, apiContent: true });
    } else if (candidate.kind === 'github') {
      if (githubMirror) {
        urls.push({ name: 'GitHub mirror', url: `${githubMirror}${candidate.assetUrl}` });
      }
      urls.push({ name: candidate.source, url: candidate.assetUrl });
    }
  }
  return urls;
}

function cleanupFiles(...files) {
  for (const file of files) {
    try {
      if (file && fs.existsSync(file)) fs.unlinkSync(file);
    } catch (_) {}
  }
}

async function downloadFromAsarSources(release, destPath) {
  const urls = buildAsarDownloadCandidates(release, GH_MIRROR);
  const errors = [];
  for (const item of urls) {
    try {
      console.log(`[Update] 尝试 ${item.name}: ${item.url}`);
      if (item.apiContent) await downloadFromGiteeContentApi(item.url, destPath);
      else await netDownload(item.url, destPath);
      console.log(`[Update] ${item.name} 下载成功`);
      return item;
    } catch (e) {
      errors.push(`${item.name}: ${e.message}`);
      try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch (_) {}
      console.log(`[Update] ${item.name} 下载失败: ${e.message}`);
    }
  }
  throw new Error('下载 app.asar 失败：' + errors.join('; '));
}

// ===== asar 热更新：检查 + 下载 =====
async function checkAsarUpdate() {
  let tmpFile = '';
  let tmpAsar = '';
  try {
    // 1. 先检查版本和对应下载资源，避免检测源与下载源版本不一致
    const release = await resolveAsarRelease();
    const latestVer = release.version;
    const currentVer = app.getVersion();
    if (compareVersions(latestVer, currentVer) <= 0) {
      clearPendingAsarUpdate('当前已是最新版本');
      return { status: 'not-available', version: currentVer };
    }

    // 2. 下载 app.asar（Gitee contents API 优先；GitHub 默认直连，可通过 WEEKLY_TASKS_GH_MIRROR 配置镜像）
    // 用 userData 目录而非系统 temp，避免被 Windows 临时文件清理删掉
    const tmpDir = path.join(app.getPath('userData'), 'updater');
    fs.mkdirSync(tmpDir, { recursive: true });
    const uniqueId = Date.now();
    tmpFile  = path.join(tmpDir, `app-${uniqueId}.asar.tmp`);
    tmpAsar = path.join(tmpDir, `app-${uniqueId}.asar`);

    // 如果已有相同版本的待更新文件，直接返回
    if (_pendingAsarPath && fs.existsSync(_pendingAsarPath) && _pendingVersion === latestVer) {
      console.log(`[Update] 已有待更新文件 v${latestVer}，跳过重复下载`);
      return {
        status: 'downloaded',
        version: latestVer,
        source: 'cached',
        releaseNotes: release.releaseNotes || []
      };
    }
    if (_pendingAsarPath && !fs.existsSync(_pendingAsarPath)) {
      clearPendingAsarUpdate('旧待更新文件已不存在');
    }

    const downloadedSource = await downloadFromAsarSources(release, tmpFile);

    // 下载完成后校验文件
    if (!fs.existsSync(tmpFile)) {
      throw new Error('下载失败：临时文件未创建（网络可能不可达）');
    }
    const stats = fs.statSync(tmpFile);
    if (stats.size < 1024) {
      cleanupFiles(tmpFile);
      throw new Error(`下载失败：文件过小（${stats.size} 字节），可能返回了错误页面`);
    }

    cleanupFiles(tmpAsar);
    fs.renameSync(tmpFile, tmpAsar);

    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(tmpAsar, 'package.json'), 'utf8'));
      const asarVer = String(pkg.version || '').replace(/^v/, '');
      if (asarVer !== latestVer) {
        throw new Error(`版本不匹配：下载到 v${asarVer || '未知'}，目标 v${latestVer}`);
      }
    } catch (e) {
      cleanupFiles(tmpFile, tmpAsar);
      throw new Error('下载的 asar 文件校验失败：' + e.message);
    }
    console.log(`[Update] 下载完成，文件大小: ${stats.size} 字节`);

    _pendingAsarPath = tmpAsar;
    _pendingVersion = latestVer;
    return {
      status: 'downloaded',
      version: latestVer,
      source: downloadedSource.name,
      releaseNotes: release.releaseNotes || []
    };
  } catch (e) {
    clearPendingAsarUpdate('下载失败：' + e.message);
    cleanupFiles(tmpFile, tmpAsar);
    throw e;
  }
}

// ===== asar 热更新：应用 =====
function applyAsarUpdate() {
  const updateLog = path.join(app.getPath('userData'), 'update.log');
  const ts = () => new Date().toISOString();
  try { fs.appendFileSync(updateLog, `[${ts()}] applyAsarUpdate: start, _pendingAsarPath=${_pendingAsarPath}\n`); } catch(e) {}
  if (!_pendingAsarPath) {
    try { fs.appendFileSync(updateLog, `[${ts()}] applyAsarUpdate: ERROR no pending asar\n`); } catch(e) {}
    return { success: false, error: '没有待更新的 asar 文件（请先检查更新并下载）' };
  }
  if (!fs.existsSync(_pendingAsarPath)) {
    const missingPath = _pendingAsarPath;
    clearPendingAsarUpdate('apply 时待更新文件不存在');
    try { fs.appendFileSync(updateLog, `[${ts()}] applyAsarUpdate: ERROR missing pending asar ${missingPath}\n`); } catch(e) {}
    return { success: false, error: '待更新文件已丢失，请重新下载更新：' + missingPath };
  }
  // 校验 asar 文件完整性（用 fs 直接读 asar 内文件，无需 asar npm 包）
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(_pendingAsarPath, 'package.json'), 'utf8'));
    const asarVer = String(pkg.version || '').replace(/^v/, '');
    if (_pendingVersion && asarVer !== _pendingVersion) {
      throw new Error(`版本不匹配：asar=v${asarVer || '未知'}，待更新=v${_pendingVersion}`);
    }
  } catch (e) {
    clearPendingAsarUpdate('apply 前 asar 校验失败');
    return { success: false, error: '下载的 asar 文件已损坏，请重新下载更新：' + e.message };
  }
  const resourcesPath = process.resourcesPath;
  const currentAsar = path.join(resourcesPath, 'app.asar');
  const appExe = process.execPath;
  const scriptDir = path.join(os.tmpdir(), 'weekly-tasks-updater');
  const psPath = path.join(scriptDir, 'apply-update.ps1');
  const logPath = path.join(scriptDir, 'update-log.txt');

  // 写 PowerShell 脚本（日志函数用 Add-Content，更可靠）
  const ps = [
    `function L($m) { Add-Content -Path '${logPath}' -Value $m -Encoding UTF8 }`,
    `L "=== Update started $(Get-Date) ==="`,
    `$exeName = '${path.basename(appExe).replace(/'/g, "''")}'`,
    `$appExe  = '${appExe.replace(/'/g, "''")}'`,
    `$current = '${currentAsar.replace(/'/g, "''")}'`,
    `$pending = '${_pendingAsarPath.replace(/'/g, "''")}'`,
    `$backup  = "$current.bak"`,
    `L "exeName=$exeName"`,
    `L "appExe=$appExe"`,
    `L "current=$current"`,
    `L "pending=$pending"`,
    `L "Waiting for app to exit..."`,
    `do { Start-Sleep -Seconds 1 } while (Get-Process -Name $exeName -ErrorAction SilentlyContinue)`,
    `L "App exited, replacing asar..."`,
    `if (Test-Path $backup) { Remove-Item $backup -Force -ErrorAction SilentlyContinue; L "Removed old backup" }`,
    `if (Test-Path $current) { Move-Item $current $backup -Force -ErrorAction SilentlyContinue; L "Moved current to backup" }`,
    `if (Test-Path $pending) { Move-Item $pending $current -Force; L "Moved pending to current" } else { L "ERROR: pending file not found!"; exit 1 }`,
    `L "Starting app: $appExe"`,
    `$psi = New-Object System.Diagnostics.ProcessStartInfo`,
    `$psi.FileName = $appExe`,
    `$psi.UseShellExecute = $true`,
    `[System.Diagnostics.Process]::Start($psi) | Out-Null`,
    `L "App started successfully"`,
    `Start-Sleep -Seconds 3`,
  ].join('\r\n');

  fs.mkdirSync(scriptDir, { recursive: true });
  // 写 UTF-8 BOM，否则 PowerShell 5.1 会把中文路径读成乱码
  const BOM = '\uFEFF';
  fs.writeFileSync(psPath, BOM + ps, 'utf8');

  // 用 .vbs 脚本隐藏启动 PowerShell，不弹黑窗口
  const vbsPath = path.join(scriptDir, 'apply-update.vbs');
  const vbsScript = [
    'Set WshShell = CreateObject("WScript.Shell")',
    `WshShell.Run "powershell -ExecutionPolicy Bypass -File ""${psPath}""", 0, False`,
    'Set WshShell = Nothing',
  ].join('\r\n');
  fs.writeFileSync(vbsPath, vbsScript, 'utf8');
  exec(`wscript "${vbsPath}"`, { detached: true, stdio: 'ignore' });
  willQuit = true;
  clearPendingAsarUpdate('已启动替换脚本');
  app.quit();
}

// ===== autoUpdater（完整安装包方式，备用）=====
let autoUpdater = null;

function setupAutoUpdater() {
  try {
    const { autoUpdater: au } = require('electron-updater');
    autoUpdater = au;
    try {
      const log = require('electron-log');
      autoUpdater.logger = log;
      autoUpdater.logger.transports.file.level = 'info';
    } catch (e) { console.log('[AutoUpdate] 无法加载 electron-log:', e.message); }
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;

    autoUpdater.on('checking-for-update', () => {
      if (mainWindow) mainWindow.webContents.send('update-status', { status: 'checking' });
      sendPetState('waiting');
    });
    autoUpdater.on('update-available', (info) => {
      if (mainWindow) {
        mainWindow.webContents.send('update-status', {
          status: 'available',
          version: info.version,
          releaseNotes: parseReleaseNotes(info.releaseNotes)
        });
      }
      sendPetState('running');
    });
    autoUpdater.on('update-not-available', () => {
      if (mainWindow) mainWindow.webContents.send('update-status', { status: 'not-available' });
      sendPetState('idle');
    });
    autoUpdater.on('download-progress', (p) => {
      if (mainWindow) mainWindow.webContents.send('update-status', { status: 'downloading', percent: Math.round(p.percent || 0) });
      sendPetState('running');
    });
    autoUpdater.on('update-downloaded', () => {
      if (mainWindow) mainWindow.webContents.send('update-status', { status: 'downloaded' });
      sendPetState('waving');
    });
    autoUpdater.on('error', (err) => {
      if (mainWindow) mainWindow.webContents.send('update-status', { status: 'error', error: err.message || String(err) });
      sendPetState('failed');
    });
    console.log('[AutoUpdate] 初始化完成');
  } catch (err) {
    console.error('[AutoUpdate] 初始化失败:', err);
  }
}

function createPetWindow() {
  if (petWindow) return;
  petSurfaceMode = 'collapsed';
  const initialLayout = resolvePetSurfaceLayout(petSurfaceMode);
  currentPetSurfaceLayout = initialLayout;
  petWindow = new BrowserWindow({
    width: initialLayout.window.width,
    height: initialLayout.window.height,
    x: initialLayout.window.x,
    y: initialLayout.window.y,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload-pet.js'),
      nodeIntegration: false,
      contextIsolation: true
    }
  });
  petSurfaceInteractive = null;
  setPetSurfaceInteractive(false);
  petWindow.loadFile(path.join(__dirname, 'pet.html'));
  petWindow.webContents.once('did-finish-load', () => {
    petWindow.webContents.send('pet-settings', clonePetSettings());
    petWindow.webContents.send('pet-intent', petController.getSnapshot());
    petWindow.webContents.send('pet-surface-layout', currentPetSurfaceLayout);
    if (petVisible) petWindow.showInactive();
  });
  // 关闭时仅隐藏（退出时真正关闭）
  petWindow.on('close', (e) => {
    if (!willQuit) { e.preventDefault(); setPetVisibility(false); }
  });
  petWindow.on('hide', () => {
    setPetSurfaceInteractive(false);
    if (!willQuit && petSurfaceMode !== 'collapsed') applyPetSurfaceMode('collapsed');
  });
  console.log('[Pet] 宠物窗口已创建');
}

// ===== 窗口创建 =====
function createWindow() {
  const { width: sw, height: sh } = screen.getPrimaryDisplay().workAreaSize;
  mainWindow = new BrowserWindow({
    width: 1000, height: 700,
    x: Math.round((sw - 1000) / 2), y: Math.round((sh - 700) / 2),
    frame: false, transparent: false, backgroundColor: '#292c3d',
    hasShadow: true, icon: path.join(__dirname, 'app-icon.ico'),
    show: false, roundedCorners: true, skipTaskbar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload-main.js'),
      nodeIntegration: false,
      contextIsolation: true
    }
  });
  mainWindow.loadFile(path.join(__dirname, 'weekly-tasks.html'));
  mainWindow.webContents.once('did-finish-load', () => setTimeout(() => mainWindow.show(), 80));
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });
  mainWindow.on('close', (e) => { if (!willQuit) { e.preventDefault(); mainWindow.hide(); } });
}

function createTray() {
  tray = new Tray(path.join(__dirname, 'app-icon.ico'));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '显示窗口', click: showWindow },
    { label: petVisible ? '隐藏宠物' : '显示宠物', click: () => {
      setPetVisibility(!petVisible);
    } },
    { type: 'separator' },
    { label: '检查更新', click: async () => {
      showWindow();
      try {
        const result = await checkAsarVersion();
        if (mainWindow) {
          if (result.status === 'available') {
            mainWindow.webContents.send('update-status', {
              status: 'asar-version-available',
              version: result.version,
              releaseNotes: result.releaseNotes || []
            });
          } else if (result.status === 'not-available') {
            mainWindow.webContents.send('update-status', { status: 'not-available', version: result.version });
          }
        }
      } catch (e) {
        if (mainWindow) mainWindow.webContents.send('update-status', { status: 'error', error: e.message || String(e) });
      }
    } },
    { type: 'separator' },
    { label: '退出', click: () => { willQuit = true; app.quit(); } }
  ]));
  tray.setToolTip('周计划待办');
  tray.on('click', showWindow);
}

function broadcastPetVisibility() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('pet-visible-changed', petVisible);
  }
}

function refreshTrayForPetVisibility() {
  if (!tray || tray.isDestroyed()) return;
  tray.destroy();
  tray = null;
  createTray();
}

function setPetVisibility(visible) {
  petVisible = visible === true;
  if (petVisible) {
    if (petWindow && !petWindow.isDestroyed()) petWindow.showInactive();
    else createPetWindow();
  } else if (petWindow && !petWindow.isDestroyed()) {
    petWindow.hide();
  }
  refreshTrayForPetVisibility();
  broadcastPetVisibility();
  return petVisible;
}

function showWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.focus();
}

function centerWindow(width, height) {
  if (!mainWindow) return;
  const { width: sw, height: sh } = screen.getPrimaryDisplay().workAreaSize;
  mainWindow.setBounds({
    width,
    height,
    x: Math.round((sw - width) / 2),
    y: Math.round((sh - height) / 2)
  }, true);
}

function enterSmallWindowMode() {
  if (!mainWindow) return;
  if (!smallWindowMode) normalWindowBounds = mainWindow.getBounds();
  smallWindowMode = true;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  mainWindow.setMinimumSize(380, 320);
  centerWindow(SMALL_WINDOW_WIDTH, SMALL_WINDOW_HEIGHT);
  mainWindow.webContents.send('small-window-mode-changed', true);
}

function exitSmallWindowMode() {
  if (!mainWindow) return;
  smallWindowMode = false;
  mainWindow.setMinimumSize(800, 520);
  if (normalWindowBounds) mainWindow.setBounds(normalWindowBounds, true);
  else centerWindow(1000, 700);
  mainWindow.webContents.send('small-window-mode-changed', false);
}

// ===== 全局快捷键 =====
let hotkeyState = 'idle', hotkeyTimer = null, sameKeyLastTime = 0;
let smallHotkeyState = 'idle', smallHotkeyTimer = null, smallSameKeyLastTime = 0;
let currentHotkey1 = '`', currentHotkey2 = '`';
let currentSmallHotkey1 = '`', currentSmallHotkey2 = '1';
const DOUBLE_PRESS_MS = 400;
const DEFAULT_DATE_INPUT_SHORTCUT = 'F9';
let currentDateInputShortcut = DEFAULT_DATE_INPUT_SHORTCUT;

function normalizeDateInputShortcut(keyName) {
  const key = String(keyName || '').toUpperCase();
  return /^F(?:[1-9]|1[0-2])$/.test(key) ? key : DEFAULT_DATE_INPUT_SHORTCUT;
}

function formatCompactLocalDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

function typeCurrentDateIntoForegroundWindow() {
  if (process.platform !== 'win32') return;
  const dateText = formatCompactLocalDate();
  const script = [
    'Add-Type -AssemblyName System.Windows.Forms',
    'Start-Sleep -Milliseconds 80',
    `[System.Windows.Forms.SendKeys]::SendWait('${dateText}')`
  ].join('; ');
  const proc = spawn('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-WindowStyle', 'Hidden',
    '-Command', script
  ], { windowsHide: true, stdio: 'ignore' });
  proc.on('error', (e) => console.warn(`[QuickDate] 输入失败: ${e.message}`));
  proc.unref();
}

function handleKeyPress(keyName) {
  handleSmallWindowHotkeyPress(keyName);
  const now = Date.now();
  if (currentHotkey1 === currentHotkey2 && keyName === currentHotkey1) {
    if (now - sameKeyLastTime <= DOUBLE_PRESS_MS) { sameKeyLastTime = 0; clearTimeout(hotkeyTimer); hotkeyState = 'idle'; toggleWindow(); }
    else { sameKeyLastTime = now; }
    return;
  }
  switch (hotkeyState) {
    case 'idle':
      if (keyName === currentHotkey1) {
        hotkeyState = 'waiting_for_key2';
        registerSingleKey(currentHotkey2);
        clearTimeout(hotkeyTimer);
        hotkeyTimer = setTimeout(() => { hotkeyState = 'idle'; registerGlobalShortcuts(); }, DOUBLE_PRESS_MS);
      }
      break;
    case 'waiting_for_key2':
      clearTimeout(hotkeyTimer);
      if (keyName === currentHotkey2) { hotkeyState = 'idle'; registerGlobalShortcuts(); toggleWindow(); }
      else { hotkeyState = 'idle'; registerGlobalShortcuts(); }
      break;
  }
}

function toggleWindow() {
  if (!mainWindow) return;
  if (mainWindow.isVisible() && !mainWindow.isMinimized()) { mainWindow.hide(); }
  else { showWindow(); }
}

function handleSmallWindowHotkeyPress(keyName) {
  const now = Date.now();
  if (currentSmallHotkey1 === currentSmallHotkey2 && keyName === currentSmallHotkey1) {
    if (now - smallSameKeyLastTime <= DOUBLE_PRESS_MS) {
      smallSameKeyLastTime = 0;
      clearTimeout(smallHotkeyTimer);
      smallHotkeyState = 'idle';
      toggleSmallWindowModeByHotkey();
    } else {
      smallSameKeyLastTime = now;
    }
    return;
  }
  switch (smallHotkeyState) {
    case 'idle':
      if (keyName === currentSmallHotkey1) {
        smallHotkeyState = 'waiting_for_key2';
        registerSingleKey(currentSmallHotkey2);
        clearTimeout(smallHotkeyTimer);
        smallHotkeyTimer = setTimeout(() => { smallHotkeyState = 'idle'; registerGlobalShortcuts(); }, DOUBLE_PRESS_MS);
      }
      break;
    case 'waiting_for_key2':
      clearTimeout(smallHotkeyTimer);
      if (keyName === currentSmallHotkey2) toggleSmallWindowModeByHotkey();
      smallHotkeyState = 'idle';
      registerGlobalShortcuts();
      break;
  }
}

function toggleSmallWindowModeByHotkey() {
  if (!mainWindow || !mainWindow.isVisible() || mainWindow.isMinimized()) return;
  if (smallWindowMode) exitSmallWindowMode();
  else enterSmallWindowMode();
}

function normalizeGlobalShortcutKey(keyName) {
  const key = String(keyName || '');
  if (/^[0-9]$/.test(key)) return key;
  return key;
}

function registerSingleKey(keyName) {
  if (String(keyName).toUpperCase() === currentDateInputShortcut) return false;
  const accelerator = normalizeGlobalShortcutKey(keyName);
  try { return globalShortcut.register(accelerator, () => handleKeyPress(keyName)); }
  catch (e) { console.log(`[Tray] 键 "${keyName}" 注册失败: ${e.message}`); return false; }
}

function registerGlobalShortcuts() {
  unregisterAllHotkeys();
  const keys = new Set([currentHotkey1, currentSmallHotkey1].filter(Boolean));
  if (currentHotkey1 === currentHotkey2) keys.add(currentHotkey2);
  if (currentSmallHotkey1 === currentSmallHotkey2) keys.add(currentSmallHotkey2);
  for (const key of keys) {
    if (String(key).toUpperCase() === currentDateInputShortcut) keys.delete(key);
  }
  let ok = false;
  try {
    ok = globalShortcut.register(currentDateInputShortcut, typeCurrentDateIntoForegroundWindow);
  } catch (e) {
    console.warn(`[QuickDate] ${currentDateInputShortcut} 注册失败: ${e.message}`);
  }
  keys.forEach(key => { if (!registerSingleKey(key)) ok = false; });
  if (ok) console.log(`[Tray] 快捷键已注册: 日期 ${currentDateInputShortcut}，唤起 ${currentHotkey1}+${currentHotkey2}，小窗切换 ${currentSmallHotkey1}+${currentSmallHotkey2}`);
  else console.warn(`[Tray] 部分快捷键注册失败`);
}

function unregisterAllHotkeys() {
  try { globalShortcut.unregisterAll(); } catch (e) {}
  hotkeyState = 'idle'; clearTimeout(hotkeyTimer); sameKeyLastTime = 0;
  smallHotkeyState = 'idle'; clearTimeout(smallHotkeyTimer); smallSameKeyLastTime = 0;
}

// ===== IPC =====
ipcMain.on('window-minimize', () => { if (mainWindow) mainWindow.minimize(); });

// 宠物 IPC
ipcMain.on('pet-hide', () => {
  setPetVisibility(false);
});
ipcMain.on('pet-show', () => {
  setPetVisibility(true);
});
ipcMain.on('pet-toggle', () => {
  setPetVisibility(!petVisible);
});
ipcMain.on('pet-set-visible', (_event, visible) => setPetVisibility(visible === true));
// 宠物拖拽：记录拖拽起点（同步返回窗口位置给渲染进程）
ipcMain.on('pet-drag-start', (event) => {
  if (!petWindow || petWindow.isDestroyed()) { event.returnValue = [0, 0]; return; }
  const anchor = currentPetSurfaceLayout ? currentPetSurfaceLayout.anchor : resolvePetSurfaceLayout(petSurfaceMode).anchor;
  _petDragStartX = anchor.x;
  _petDragStartY = anchor.y;
  // ★ 同步返回窗口位置，渲染进程 sendSync 立即拿到
  event.returnValue = [anchor.x, anchor.y];
});
// 宠物拖拽：绝对坐标定位（带屏幕边界约束）
ipcMain.on('pet-move-absolute', (_event, targetX, targetY) => {
  if (!petWindow || petWindow.isDestroyed()) return;
  movePetAnchor(targetX, targetY, true);
});
// 宠物缩放（调整窗口大小，保持中心点不变）—— 已废弃，改用 pet-resize-raw
ipcMain.on('pet-resize', (_event, w, h) => {
  if (!petWindow || petWindow.isDestroyed()) return;
  const width = Math.round(Number(w));
  if (!Number.isFinite(width)) return;
  updatePetSettings({ scale: width / PetSurfaceLayout.PET_BASE_WIDTH }, false);
  applyPetSurfaceMode(petSurfaceMode);
});
// 宠物缩放（直接调整窗口大小，保持左上角对齐，不做位置偏移）
ipcMain.on('pet-resize-raw', (_event, w, h) => {
  if (!petWindow || petWindow.isDestroyed()) return;
  const width = Math.round(Number(w));
  const height = Math.round(Number(h));
  if (!Number.isFinite(width) || !Number.isFinite(height)) return;
  if (width < 96 || width > 384 || height < 104 || height > 416) return;
  const previousScale = loadPetSettings().scale;
  const nextScale = Math.round((width / PetSurfaceLayout.PET_BASE_WIDTH) * 10) / 10;
  updatePetSettings({ scale: nextScale }, false);
  applyPetSurfaceMode(petSurfaceMode);
  if (previousScale !== nextScale && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('pet-settings-changed', clonePetSettings());
  }
});
// 宠物原生右键菜单（★ 不传坐标，直接在当前鼠标位置弹出）
ipcMain.on('pet-show-context-menu', () => {
  if (!petWindow || petWindow.isDestroyed()) return;
  // ★ 彻底放弃坐标计算：右键时鼠标就在宠物上，popup() 默认在光标位置弹出
  const ctxMenu = Menu.buildFromTemplate([
    { label: '隐藏宠物', click: () => {
      setPetVisibility(false);
    }},
    { type: 'separator' },
    { label: 'idle - 待机', click: () => selectManualPetState('idle') },
    { label: 'running - 处理中', click: () => selectManualPetState('running') },
    { label: 'waiting - 等待', click: () => selectManualPetState('waiting') },
    { label: 'waving - 招手', click: () => selectManualPetState('waving') },
    { label: 'failed - 失败', click: () => selectManualPetState('failed') },
    { label: 'review - 审阅', click: () => selectManualPetState('review') },
    { label: 'jumping - 跳跃', click: () => selectManualPetState('jumping') },
    { type: 'separator' },
    { label: '重置大小 (100%)', click: () => {
      if (petWindow && !petWindow.isDestroyed()) {
        updatePetSettings({ scale: 1 });
        applyPetSurfaceMode(petSurfaceMode);
        petWindow.webContents.send('pet-reset-scale');
      }
    }}
  ]);
  ctxMenu.popup(); // 不传坐标 → 在当前鼠标光标位置弹出（右键时光标就在宠物上）
});
// 向宠物窗口广播状态
function sendPetState(state, options) {
  return petController.requestState(state, Object.assign({ source: 'system' }, options || {}));
}

ipcMain.on('pet-state', (_event, state) => {
  sendPetState(String(state || ''), { source: 'system' });
});

ipcMain.on('pet-domain-event', (_event, type, payload) => {
  if (DOMAIN_EVENT_TYPES.indexOf(type) === -1) return;
  petController.handleDomainEvent(type, payload);
});

ipcMain.on('pet-interaction', (_event, type) => {
  petController.handleInteraction(String(type || ''));
});
ipcMain.on('pet-surface-mode', (event, mode) => {
  if (!petWindow || petWindow.isDestroyed() || event.sender !== petWindow.webContents) return;
  applyPetSurfaceMode(mode);
});
ipcMain.on('pet-surface-hit-test', (event, interactive) => {
  if (!petWindow || petWindow.isDestroyed() || event.sender !== petWindow.webContents) return;
  setPetSurfaceInteractive(interactive);
});
// 宠物缩放设置（从设置面板滑块，直接调整大小不做位置偏移）
ipcMain.on('pet-set-scale', (_event, scale) => {
  if (!petWindow || petWindow.isDestroyed()) return;
  const normalizedScale = Math.min(2, Math.max(0.5, Number(scale) || 1));
  updatePetSettings({ scale: normalizedScale });
  applyPetSurfaceMode(petSurfaceMode);
  petWindow.webContents.send('pet-apply-scale', normalizedScale);
});
// 宠物重命名：从设置面板转发到宠物窗口
ipcMain.on('pet-rename', (_event, value) => {
  const payload = value && typeof value === 'object' ? value : { newName: value };
  const settings = loadPetSettings();
  const petId = PetCatalog.has(payload.petId) ? payload.petId : settings.selectedPetId;
  const newName = String(payload.newName || '').trim().replace(/\s+/g, ' ').slice(0, 8);
  if (!newName) return;
  updatePetSettings({ names: { [petId]: newName } });
  if (petWindow && !petWindow.isDestroyed()) {
    if (petId === loadPetSettings().selectedPetId) petWindow.webContents.send('pet-rename', newName);
  }
});
// 宠物切换：从设置面板转发到宠物窗口
ipcMain.on('pet-switch', (_event, petId) => {
  if (!PetCatalog.has(petId)) return;
  if (loadPetSettings().selectedPetId === petId) return;
  updatePetSettings({ selectedPetId: petId });
  if (petWindow && !petWindow.isDestroyed()) {
    petWindow.webContents.send('pet-switch', petId);
  }
});
ipcMain.on('window-maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize(); else mainWindow.maximize();
});
ipcMain.on('window-close', () => { if (mainWindow) mainWindow.hide(); });
ipcMain.on('enter-small-window-mode', () => enterSmallWindowMode());
ipcMain.on('exit-small-window-mode', () => exitSmallWindowMode());
ipcMain.handle('get-small-window-mode', () => smallWindowMode);
ipcMain.on('update-hotkey', (_e, k1, k2) => { currentHotkey1 = String(k1 || '`'); currentHotkey2 = String(k2 || '`'); registerGlobalShortcuts(); });
ipcMain.on('update-small-window-hotkey', (_e, k1, k2) => { currentSmallHotkey1 = String(k1 || '`'); currentSmallHotkey2 = String(k2 || '1'); registerGlobalShortcuts(); });
ipcMain.on('update-date-input-hotkey', (_e, key) => { currentDateInputShortcut = normalizeDateInputShortcut(key); registerGlobalShortcuts(); });
ipcMain.on('pause-hotkeys', () => { globalShortcut.unregisterAll(); console.log('[Tray] 全局快捷键已暂停'); });
ipcMain.on('resume-hotkeys', () => { registerGlobalShortcuts(); console.log('[Tray] 全局快捷键已恢复'); });

ipcMain.handle('get-app-version', () => app.getVersion());

ipcMain.handle('pet-get-settings', () => clonePetSettings());

ipcMain.handle('pet-get-activity-snapshot', (event) => {
  if (!petWindow || petWindow.isDestroyed() || event.sender !== petWindow.webContents) {
    return { monitoring: false };
  }
  return Object.assign({ monitoring: !!globalInputHook }, petActivityMonitor.getSnapshot());
});

ipcMain.on('pet-task-reminder', (event, payload) => {
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) return;
  const data = payload && typeof payload === 'object' ? payload : {};
  const items = Array.isArray(data.items)
    ? data.items.slice(0, 10).map((item) => ({ text: String(item && item.text || '').trim().slice(0, 80) }))
    : [];
  const totalCount = Math.min(99, Math.max(items.length, Math.floor(Number(data.totalCount) || 0)));
  showPetTalk({
    message: SubtaskReminder.formatReminderMessage(items, totalCount),
    durationMs: PetTalk.TALK_DISPLAY_MS,
    triggeredAt: Date.now(),
    reason: 'subtask-due'
  });
});

ipcMain.handle('pet-open-chest', (event) => {
  if (!petWindow || petWindow.isDestroyed() || event.sender !== petWindow.webContents) {
    return { ok: false, reason: 'unauthorized' };
  }
  const result = PetProgression.openChest(loadPetSettings(), { now: Date.now() });
  if (!result.ok) {
    return Object.assign({}, result, { settings: clonePetSettings() });
  }
  const settings = updatePetSettings({
    foodInventory: result.foodInventory,
    chestNextAvailableAt: result.chestNextAvailableAt
  });
  return Object.assign({}, result, { settings });
});

ipcMain.handle('pet-feed-food', (event, foodId) => {
  if (!petWindow || petWindow.isDestroyed() || event.sender !== petWindow.webContents) {
    return { ok: false, reason: 'unauthorized' };
  }
  const current = loadPetSettings();
  const result = PetProgression.feedFood(current, current.selectedPetId, foodId);
  if (!result.ok) {
    return Object.assign({}, result, { settings: clonePetSettings() });
  }
  const settings = updatePetSettings({
    foodInventory: result.foodInventory,
    affectionByPet: result.affectionByPet
  });
  petController.handleInteraction('feed');
  return Object.assign({}, result, { settings });
});

ipcMain.handle('pet-get-visible', () => petVisible);

ipcMain.handle('pet-update-settings', (_event, patch) => updatePetSettings(patch));

ipcMain.handle('file-save-text', async (_event, payload) => {
  const request = payload && typeof payload === 'object' ? payload : {};
  const text = String(request.text || '');
  if (text.length > 10 * 1024 * 1024) throw new Error('文件内容超过 10 MB 限制');
  const result = await dialog.showSaveDialog({
    title: '另存为',
    defaultPath: String(request.defaultPath || '未命名.txt'),
    filters: [
      { name: '文本文件', extensions: ['txt'] },
      { name: '所有文件', extensions: ['*'] }
    ]
  });
  if (result.canceled || !result.filePath) return { canceled: true };
  await fs.promises.writeFile(result.filePath, text, 'utf8');
  return { canceled: false, filePath: result.filePath };
});

ipcMain.handle('file-open-text', async () => {
  const result = await dialog.showOpenDialog({
    title: '打开文本文件',
    filters: [
      { name: '文本文件', extensions: ['txt', 'md', 'log'] },
      { name: '所有文件', extensions: ['*'] }
    ],
    properties: ['openFile']
  });
  if (result.canceled || !result.filePaths.length) return { canceled: true };
  const filePath = result.filePaths[0];
  const stat = await fs.promises.stat(filePath);
  if (stat.size > 10 * 1024 * 1024) throw new Error('文件超过 10 MB 限制');
  return { canceled: false, filePath, text: await fs.promises.readFile(filePath, 'utf8') };
});

ipcMain.handle('translate-baidu', (_event, payload) => translateWithBaidu(payload));

// asar 热更新 IPC
// 仅检查版本（快速，不下载）
ipcMain.handle('check-for-asar-version', async () => {
  try {
    sendPetState('waiting');
    const result = await checkAsarVersion();
    if (result.status === 'available') sendPetState('running');
    else sendPetState('idle');
    return result;
  }
  catch (err) { sendPetState('failed'); return { status: 'error', error: err.message || String(err) }; }
});
ipcMain.handle('check-for-asar-update', async () => {
  try {
    sendPetState('running');
    const result = await checkAsarUpdate();
    if (result.status === 'downloaded') sendPetState('waving');
    else if (result.status === 'not-available') sendPetState('idle');
    return result;
  }
  catch (err) { sendPetState('failed'); return { status: 'error', error: err.message || String(err) }; }
});
ipcMain.handle('apply-asar-update', () => {
  try {
    sendPetState('jumping');
    return applyAsarUpdate();
  } catch (err) {
    sendPetState('failed');
    return { success: false, error: err.message || String(err) };
  }
});

// 备用：完整安装包更新 IPC
ipcMain.handle('check-for-updates', async () => {
  if (!autoUpdater) return { success: false, error: '更新模块未初始化' };
  try { await autoUpdater.checkForUpdates(); return { success: true }; }
  catch (err) { return { success: false, error: err.message || String(err) }; }
});
ipcMain.handle('start-update-download', async () => {
  if (!autoUpdater) return { success: false, error: '更新模块未初始化' };
  try { autoUpdater.downloadUpdate(); return { success: true }; }
  catch (err) { return { success: false, error: err.message || String(err) }; }
});
ipcMain.handle('quit-and-install', () => {
  if (autoUpdater) autoUpdater.quitAndInstall(true, true);
  return { success: true };
});

// ===== 宠物精灵图按需下载 =====
const PET_SPRITE_MAP = Object.freeze(PetCatalog.PETS.reduce((result, pet) => {
  if (pet.id !== 'codenono') result[pet.id] = pet.sprite;
  return result;
}, {}));

function getPetSpriteCacheDir() {
  const dir = path.join(app.getPath('userData'), 'pet-sprites');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getPetSpriteCachePath(petId) {
  const fileName = PET_SPRITE_MAP[petId];
  if (!fileName) return null;
  return path.join(getPetSpriteCacheDir(), fileName);
}

ipcMain.handle('get-pet-sprite-path', async (_event, petId) => {
  if (petId === 'codenono') return null; // codenono 用 asar 内的 spritesheet.webp
  const cachePath = getPetSpriteCachePath(petId);
  if (!cachePath) return null;
  // 已缓存直接返回
  if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 1024) {
    return cachePath;
  }
  // 从 Gitee Contents API 下载
  const fileName = PET_SPRITE_MAP[petId];
  const giteeUrl = appendQuery(`https://gitee.com/api/v5/repos/${GITEE_REPO}/contents/releases/v${RELEASE_VERSION}/sprites/${encodeURIComponent(fileName)}`, {
    access_token: GITEE_TOKEN,
    ref: GITEE_ASSETS_REF
  });
  try {
    console.log(`[PetSprite] 下载 ${fileName} from Gitee...`);
    const r = await netGet(giteeUrl);
    if (!r || r.statusCode !== 200 || !r.data || typeof r.data !== 'object') {
      throw new Error(`Gitee API ${r?.statusCode || '无响应'}`);
    }
    if (r.data.encoding !== 'base64' || !r.data.content) {
      throw new Error('Gitee API 未返回 base64 文件内容');
    }
    const content = String(r.data.content).replace(/\s/g, '');
    const expectedSize = Number(r.data.size || 0);
    const decoded = Buffer.from(content, 'base64');
    if (expectedSize > 0 && decoded.length !== expectedSize) {
      throw new Error(`文件不完整：${decoded.length}/${expectedSize} 字节`);
    }
    if (decoded.length < 1024) {
      throw new Error(`文件过小：${decoded.length} 字节`);
    }
    fs.writeFileSync(cachePath, decoded);
    console.log(`[PetSprite] ${fileName} 下载完成 (${decoded.length} bytes)`);
    return cachePath;
  } catch (e) {
    console.log(`[PetSprite] 下载 ${fileName} 失败: ${e.message}`);
    return null;
  }
});

// ===== App Lifecycle =====
app.whenReady().then(() => {
  // 启动版本日志
  const logPath = path.join(app.getPath('userData'), 'update.log');
  const version = app.getVersion();
  const asarPath = path.join(process.resourcesPath, 'app.asar');
  let asarVer = 'unknown';
  try {
    const pkgBuffer = fs.readFileSync(path.join(asarPath, 'package.json'));
    asarVer = JSON.parse(pkgBuffer.toString()).version;
  } catch (e) {}
  const logMsg = `[${new Date().toISOString()}] App started: running=v${version}, asar=v${asarVer}, resourcesPath=${process.resourcesPath}\n`;
  try { fs.appendFileSync(logPath, logMsg); } catch (e) {}
  console.log(`[Update] 启动版本: running=v${version}, asar=v${asarVer}`);
  createWindow();
  createPetWindow();
  createTray();
  registerGlobalShortcuts();
  startGlobalInputMonitoring();
  petTalkScheduler.start();
  setupAutoUpdater();
  // 5秒后静默检查 asar 版本（仅检查，不下载）
  setTimeout(async () => {
    try {
      const result = await checkAsarVersion();
      if (result.status === 'available' && mainWindow) {
        mainWindow.webContents.send('update-status', {
          status: 'asar-version-available',
          version: result.version,
          releaseNotes: result.releaseNotes || []
        });
      }
    } catch (e) { console.log('[AutoUpdate] 静默检查失败:', e.message); }
  }, 5000);
  // 启动自检：比较 asar 内版本号与运行版本号
  setTimeout(() => {
    try {
      const currentAsar = path.join(process.resourcesPath, 'app.asar');
      const pkgBuffer = fs.readFileSync(path.join(currentAsar, 'package.json'));
      const pkg = JSON.parse(pkgBuffer.toString());
      const asarVer = pkg.version;
      const runningVer = app.getVersion();
      console.log('[Update] 自检: asar=' + asarVer + ', running=' + runningVer);
      if (compareVersions(asarVer, runningVer) > 0) {
        console.log('[Update] 自检警告: asar 版本比运行版本新，热更新可能失败');
        if (mainWindow) {
          mainWindow.webContents.send('update-status', { status: 'asar-mismatch', asarVersion: asarVer, runningVersion: runningVer });
        }
      }
    } catch (e) {
      console.log('[Update] 自检失败:', e.message);
    }
  }, 3000);
});
app.on('window-all-closed', () => {});
app.on('activate', () => { if (mainWindow) showWindow(); else createWindow(); });
app.on('before-quit', () => {
  willQuit = true;
  petTalkScheduler.stop();
  stopGlobalInputMonitoring();
  flushPetSettings();
});
app.on('will-quit', () => { try { globalShortcut.unregisterAll(); } catch (e) {} });
