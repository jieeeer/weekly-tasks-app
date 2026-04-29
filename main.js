const { app, BrowserWindow, ipcMain, screen, Tray, globalShortcut, Menu } = require('electron');
const path = require('path');
require('@electron/remote/main').initialize();

let mainWindow;
let tray = null;
let willQuit = false;

// 双击唤起计时逻辑
let lastKey1Time = 0;
let lastKey2Time = 0;
const DOUBLE_PRESS_MS = 400; // 两次按键间隔阈值（毫秒）

// 当前快捷键配置
let currentHotkey1 = '`';
let currentHotkey2 = '`';

function createWindow() {
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width: sw, height: sh } = primaryDisplay.workAreaSize;

  mainWindow = new BrowserWindow({
    width: 1000,
    height: 700,
    x: Math.round((sw - 1000) / 2),
    y: Math.round((sh - 700) / 2),
    frame: false,
    transparent: false,
    backgroundColor: '#292c3d',
    hasShadow: true,
    icon: path.join(__dirname, 'app-icon.ico'),
    show: false,
    roundedCorners: true,
    skipTaskbar: false,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  });

  require('@electron/remote/main').enable(mainWindow.webContents);

  mainWindow.loadFile(path.join(__dirname, 'weekly-tasks.html'));

  // 窗口就绪后再显示，避免白屏闪烁
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // 点击关闭按钮时隐藏到托盘，不退出
  mainWindow.on('close', (e) => {
    if (!willQuit) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  // 开发模式下打开 DevTools（打包后可删除）
  // mainWindow.webContents.openDevTools();
}

// ===== 系统托盘 =====
function createTray() {
  const iconPath = path.join(__dirname, 'app-icon.ico');
  tray = new Tray(iconPath);

  const contextMenu = Menu.buildFromTemplate([
    { label: '显示窗口', click: () => showWindow() },
    { type: 'separator' },
    { label: '退出', click: () => { willQuit = true; app.quit(); } }
  ]);

  tray.setToolTip('周计划待办');
  tray.setContextMenu(contextMenu);

  tray.on('click', () => {
    showWindow();
  });
}

// 显示/聚焦窗口
function showWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.focus();
  // 如果窗口在屏幕外，移回中心
  const primaryDisplay = screen.getPrimaryDisplay();
  const bounds = mainWindow.getBounds();
  const area = primaryDisplay.workAreaSize;
  if (bounds.x > area.width || bounds.y > area.height || bounds.x + bounds.width < 0 || bounds.y + bounds.height < 0) {
    mainWindow.center();
  }
}

// ===== 全局快捷键：双键组合唤起 =====
// 状态机：等待键1 → 按下键1后等待键2 → 超时重置
// 同键模式：检测同一键的快速连按
let hotkeyState = 'idle'; // idle | waiting_for_key2
let hotkeyTimer = null;
let sameKeyLastTime = 0; // 同键模式的上次按键时间

function handleKeyPress(keyName) {
  const now = Date.now();

  // 同键模式（两个键相同）
  if (currentHotkey1 === currentHotkey2 && keyName === currentHotkey1) {
    if (now - sameKeyLastTime <= DOUBLE_PRESS_MS) {
      // 双击触发
      sameKeyLastTime = 0;
      clearTimeout(hotkeyTimer);
      hotkeyState = 'idle';
      toggleWindow();
    } else {
      // 第一次按，等第二次
      sameKeyLastTime = now;
    }
    return;
  }

  // 双键模式
  switch (hotkeyState) {
    case 'idle':
      if (keyName === currentHotkey1) {
        hotkeyState = 'waiting_for_key2';
        clearTimeout(hotkeyTimer);
        hotkeyTimer = setTimeout(() => { hotkeyState = 'idle'; }, DOUBLE_PRESS_MS);
        return;
      }
      break;

    case 'waiting_for_key2':
      clearTimeout(hotkeyTimer);
      if (keyName === currentHotkey2) {
        hotkeyState = 'idle';
        toggleWindow();
      } else {
        hotkeyState = 'idle';
      }
      break;
  }
}

// 切换窗口显隐
function toggleWindow() {
  if (!mainWindow) return;
  if (mainWindow.isVisible() && !mainWindow.isMinimized()) {
    mainWindow.hide();
  } else {
    showWindow();
  }
}

// 注册单个全局按键监听
function registerSingleKey(keyName) {
  try {
    return globalShortcut.register(keyName, () => handleKeyPress(keyName));
  } catch(e) {
    console.log(`[Tray] 键 "${keyName}" 注册失败: ${e.message}`);
    return false;
  }
}

// 注册当前配置的两个快捷键
function registerGlobalShortcuts() {
  // 先注销所有旧的
  unregisterAllHotkeys();

  if (currentHotkey1 === currentHotkey2) {
    // 同一键模式：只注册一个，用计数器检测双击
    const r = registerSingleKey(currentHotkey1);
    if (r) {
      console.log(`[Tray] 快捷键已注册: ${currentHotkey1} ×2 (同键双击唤起)`);
    } else {
      console.warn(`[Tray] 快捷键 "${currentHotkey1}" 注册失败`);
    }
  } else {
    // 双键模式：分别注册
    const r1 = registerSingleKey(currentHotkey1);
    const r2 = registerSingleKey(currentHotkey2);
    if (r1 && r2) {
      console.log(`[Tray] 快捷键已注册: ${currentHotkey1} + ${currentHotkey2} (双击唤起)`);
    } else {
      console.warn(`[Tray] 部分快捷键注册失败 (键1:${r1?'✓':'✗'} / 键2:${r2?'✓':'✗'})`);
    }
  }
}

// 注销所有快捷键（保留给 update-hotkey 用）
function unregisterAllHotkeys() {
  if (currentHotkey1) globalShortcut.unregister(currentHotkey1);
  if (currentHotkey2 && currentHotkey2 !== currentHotkey1) {
    globalShortcut.unregister(currentHotkey2);
  }
  hotkeyState = 'idle';
  clearTimeout(hotkeyTimer);
  sameKeyLastTime = 0;
}

// ===== IPC handlers =====

ipcMain.on('window-minimize', () => {
  if (mainWindow) mainWindow.minimize();
});

ipcMain.on('window-maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow.maximize();
  }
});

// 关闭按钮 → 最小化到托盘
ipcMain.on('window-close', () => {
  if (mainWindow) mainWindow.hide();
});

// 渲染进程通知快捷键配置变更
ipcMain.on('update-hotkey', (_event, key1, key2) => {
  console.log(`[Tray] 收到快捷键更新: ${currentHotkey1},${currentHotkey2} → ${key1},${key2}`);
  currentHotkey1 = String(key1 || '`');
  currentHotkey2 = String(key2 || '`');
  registerGlobalShortcuts();
});

// 渲染进程请求暂停全局快捷键（录制时避免冲突）
ipcMain.on('pause-hotkeys', () => {
  globalShortcut.unregisterAll();
  console.log('[Tray] 全局快捷键已暂停（正在录制）');
});

// 渲染进程请求恢复全局快捷键
ipcMain.on('resume-hotkeys', () => {
  registerGlobalShortcuts();
  console.log('[Tray] 全局快捷键已恢复');
});

// ===== App Lifecycle =====

app.whenReady().then(() => {
  createWindow();
  createTray();
  registerGlobalShortcuts();
});

app.on('window-all-closed', () => {
  // 不自动退出，由托盘菜单的"退出"控制
});

app.on('activate', () => {
  if (mainWindow) {
    showWindow();
  } else {
    createWindow();
  }
});

app.on('before-quit', () => {
  willQuit = true;
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});
