const { contextBridge, ipcRenderer } = require('electron');

const SEND_CHANNELS = new Set([
  'window-minimize', 'window-maximize', 'window-close',
  'enter-small-window-mode', 'exit-small-window-mode',
  'update-hotkey', 'update-small-window-hotkey', 'update-date-input-hotkey',
  'pause-hotkeys', 'resume-hotkeys',
  'pet-set-scale', 'pet-rename', 'pet-switch', 'pet-state', 'pet-domain-event', 'pet-task-reminder', 'pet-set-visible'
]);

const INVOKE_CHANNELS = new Set([
  'get-small-window-mode', 'get-app-version', 'get-pet-sprite-path', 'pet-get-settings', 'pet-update-settings',
  'pet-get-visible',
  'check-for-asar-version', 'check-for-asar-update', 'apply-asar-update',
  'check-for-updates', 'start-update-download', 'quit-and-install',
  'file-save-text', 'file-open-text', 'translate-baidu'
]);

const RECEIVE_CHANNELS = new Set([
  'small-window-mode-changed', 'update-status', 'pet-settings-changed', 'pet-visible-changed'
]);

function assertAllowed(channels, channel) {
  if (!channels.has(channel)) throw new Error(`IPC channel is not allowed: ${channel}`);
}

contextBridge.exposeInMainWorld('workbuddy', {
  ipc: {
    send(channel, ...args) {
      assertAllowed(SEND_CHANNELS, channel);
      ipcRenderer.send(channel, ...args);
    },
    invoke(channel, ...args) {
      assertAllowed(INVOKE_CHANNELS, channel);
      return ipcRenderer.invoke(channel, ...args);
    },
    on(channel, listener) {
      assertAllowed(RECEIVE_CHANNELS, channel);
      if (typeof listener !== 'function') throw new TypeError('IPC listener must be a function');
      const wrapped = (_event, ...args) => listener(undefined, ...args);
      ipcRenderer.on(channel, wrapped);
      return () => ipcRenderer.removeListener(channel, wrapped);
    }
  }
});
