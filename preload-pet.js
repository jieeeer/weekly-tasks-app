const { contextBridge, ipcRenderer } = require('electron');

const SEND_CHANNELS = new Set([
  'pet-move-absolute', 'pet-resize-raw', 'pet-show-context-menu', 'pet-interaction',
  'pet-surface-mode', 'pet-surface-hit-test'
]);
const SYNC_CHANNELS = new Set(['pet-drag-start']);
const INVOKE_CHANNELS = new Set([
  'get-pet-sprite-path', 'pet-get-settings', 'pet-get-activity-snapshot', 'pet-open-chest', 'pet-feed-food'
]);
const RECEIVE_CHANNELS = new Set([
  'pet-intent', 'pet-talk', 'pet-reset-scale', 'pet-apply-scale', 'pet-rename', 'pet-switch', 'pet-settings',
  'pet-surface-layout'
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
    sendSync(channel, ...args) {
      assertAllowed(SYNC_CHANNELS, channel);
      return ipcRenderer.sendSync(channel, ...args);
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
