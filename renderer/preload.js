/**
 * Preload Script — secure IPC bridge between renderer and main process.
 * Exposed on window.api
 */
const { contextBridge, ipcRenderer } = require('electron');
const path = require('path');

// Resolve paths for special pages (Triple slash for Windows stability)
const RENDERER_DIR = __dirname;
const BLOCK_PAGE   = 'file:///' + path.join(RENDERER_DIR, 'pages', 'block.html').replace(/\\/g, '/');
const WARN_PAGE    = 'file:///' + path.join(RENDERER_DIR, 'pages', 'warning.html').replace(/\\/g, '/');
const HOME_PAGE    = 'file:///' + path.join(RENDERER_DIR, 'homepage.html').replace(/\\/g, '/');
const SEARCH_PAGE  = 'file:///' + path.join(RENDERER_DIR, 'pages', 'search.html').replace(/\\/g, '/');
const WEBVIEW_PRELOAD = 'file:///' + path.join(RENDERER_DIR, 'webview-preload.js').replace(/\\/g, '/');

contextBridge.exposeInMainWorld('api', {
  // Navigation
  navigateResolve: (url, tabId) => ipcRenderer.invoke('navigate:resolve', { url, tabId }),
  getTorConnectingUrl: (rawUrl) => ipcRenderer.invoke('nav:getTorConnectingUrl', rawUrl),

  // LinkWall & Search
  scanUrl: (url) => ipcRenderer.invoke('linkwall:scan', url),
  search: (query) => ipcRenderer.invoke('search:query', query),

  // Mode
  getMode: (tabId) => ipcRenderer.invoke('mode:get', tabId),
  setMode: (tabId, mode) => ipcRenderer.invoke('mode:set', { tabId, mode }),
  // VPN / Tor Status
  getVpnStatus: () => ipcRenderer.invoke('vpn:get-status'),
  onVpnStatus: (callback) => ipcRenderer.on('vpn:status', (event, status) => callback(status)),
  resolveMode: (tabId, url) => ipcRenderer.invoke('mode:resolve', { tabId, url }),
  lockSite: (hostname, mode) => ipcRenderer.invoke('mode:lock', { hostname, mode }),
  unlockSite: (hostname) => ipcRenderer.invoke('mode:unlock', hostname),
  getSiteLock: (hostname) => ipcRenderer.invoke('mode:getSiteLock', hostname),
  setAutoMode: (enabled) => ipcRenderer.invoke('mode:setAuto', enabled),
  getAutoMode: () => ipcRenderer.invoke('mode:getAuto'),
  removeTabMode: (tabId) => ipcRenderer.invoke('mode:removeTab', tabId),

  // Stats
  getBlockedCount: (tabId) => ipcRenderer.invoke('stats:getBlocked', tabId),
  getScriptBlockCount: (tabId) => ipcRenderer.invoke('stats:getScripts', tabId),
  resetTabStats: (tabId) => ipcRenderer.invoke('stats:resetTab', tabId),
  getShieldStats: (tabId) => ipcRenderer.invoke('shield:getStats', tabId),
  getShieldTotalStats: () => ipcRenderer.invoke('shield:getTotalStats'),

  // Special page URLs (resolved in main process context)
  getBlockPageUrl:  () => BLOCK_PAGE,
  getWarnPageUrl:   () => WARN_PAGE,
  getHomePageUrl:   () => HOME_PAGE,
  getSearchPageUrl: () => SEARCH_PAGE,
  getWebviewPreloadUrl: () => WEBVIEW_PRELOAD,

  // History
  saveHistory: (entry) => ipcRenderer.invoke('history:save', entry),
  loadHistory: () => ipcRenderer.invoke('history:load'),

  // Ghost Wipe
  ghostWipe: () => ipcRenderer.invoke('ghost:wipe'),

  // Settings
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:set', settings),

  // Proxy

  // Downloads
  getDownloads: () => ipcRenderer.invoke('downloads:get'),
  openDownload: (path) => ipcRenderer.invoke('downloads:open', path),
  onDownloadUpdate: (callback) => ipcRenderer.on('downloads:update', (event, list) => callback(list)),

  // Window controls
  minimize: () => ipcRenderer.send('window:minimize'),
  maximize: () => ipcRenderer.send('window:maximize'),
  close: () => ipcRenderer.send('window:close'),

  // Listen for events from main
  on: (channel, fn) => {
    const allowed = ['window-state'];
    if (allowed.includes(channel)) {
      ipcRenderer.on(channel, (_, ...args) => fn(...args));
    }
  },

  // Context Menu & Native Events
  showContextMenu: (params) => ipcRenderer.send('context-menu:show', params),
  onTabNew: (callback) => ipcRenderer.on('tab:new', (event, url) => callback(url)),
  onNavBack: (callback) => ipcRenderer.on('nav:go-back', () => callback()),
  onNavForward: (callback) => ipcRenderer.on('nav:go-forward', () => callback()),
  onNavReload: (callback) => ipcRenderer.on('nav:reload', () => callback()),
  onImageCopy: (callback) => ipcRenderer.on('image:copy', (event, url) => callback(url)),
  onImageSave: (callback) => ipcRenderer.on('image:save', (event, url) => callback(url))
});
