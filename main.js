'use strict';

const { app, BrowserWindow, ipcMain, session, Menu, MenuItem, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const net = require('net');

// Suppress harmless ERR_ABORTED (-3) errors from webview redirect navigations
// (e.g. youtube.com → www.youtube.com, http → https)
process.on('uncaughtException', (err) => {
  if (err && (err.code === 'ERR_ABORTED' || err.errno === -3)) return;
  console.error('[Uncaught Exception]', err);
});

// Engine imports
const linkwall = require('./engine/linkwall');
const modeController = require('./engine/modeController');
const adBlocker = require('./engine/adBlocker');
const privacyEngine = require('./engine/privacyEngine');
const searchEngine = require('./engine/searchEngine');
const contextMenu = require('./engine/contextMenu');
const shieldEngine = require('./engine/shieldEngine');

// ── Paths ────────────────────────────────────────────────────────────────────
// User data must never be written inside the packaged application. On macOS the
// app bundle is read-only; on Windows it may live under Program Files.
const DATA_DIR = app.isPackaged
  ? path.join(app.getPath('userData'), 'data')
  : path.join(__dirname, 'data');
const HISTORY_FILE = path.join(DATA_DIR, 'history.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

// Ensure data dir exists
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

// ── Security: disable Node.js integration by default ─────────────────────────
app.commandLine.appendSwitch('enable-features', 'VaapiVideoDecoder');
app.commandLine.appendSwitch('disable-web-security', 'false');

// Ensure Tor-like anonymity by preventing WebRTC IP leaks natively
app.commandLine.appendSwitch('enforce-webrtc-ip-permission-check', 'true');
app.commandLine.appendSwitch('force-webrtc-ip-handling-policy', 'disable_non_proxied_udp');

// ── History ──────────────────────────────────────────────────────────────────

function loadHistory() {
  try {
    if (fs.existsSync(HISTORY_FILE)) return JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
  } catch {}
  return [];
}
function saveHistory(entry) {
  const hist = loadHistory();
  hist.unshift({ ...entry, timestamp: Date.now() });
  const trimmed = hist.slice(0, 1000); // keep last 1000
  fs.writeFileSync(HISTORY_FILE, JSON.stringify(trimmed, null, 2));
}

// ── Settings ─────────────────────────────────────────────────────────────────

function loadPersistentSettings() {
  try {
    if (fs.existsSync(SETTINGS_FILE)) return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
  } catch {}
  return {};
}
function savePersistentSettings(settings) {
  try {
    const current = loadPersistentSettings();
    const updated = { ...current, ...settings };
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(updated, null, 2));
    return true;
  } catch { return false; }
}

ipcMain.handle('settings:get', () => loadPersistentSettings());
ipcMain.handle('settings:set', (_, settings) => savePersistentSettings(settings));

// ── Localhost detection ───────────────────────────────────────────────────────
function isLocalhost(url) {
  try {
    const u = new URL(url);
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '::1';
  } catch { return false; }
}

// ── HTTPS Upgrade ─────────────────────────────────────────────────────────────
function upgradeToHttps(url) {
  if (url.startsWith('http://') && !isLocalhost(url)) {
    return url.replace('http://', 'https://');
  }
  return url;
}

// ── Main window ───────────────────────────────────────────────────────────────
let mainWindow;

let isTorReady = false;
let torProcess = null;
let torProgress = 0;
const downloads = new Map(); // downloadId -> item meta

// ── Tor Management ────────────────────────────────────────────────────────────
let torRetryCount = 0;
const MAX_TOR_RETRIES = 5;
const TOR_SOCKS_PORT = 19050;

function getTorBinaryPath() {
  const basePath = app.isPackaged ? process.resourcesPath : app.getAppPath();
  const torRoot = path.join(basePath, 'bin', 'tor');

  if (process.platform === 'win32') return path.join(torRoot, 'tor.exe');
  if (process.platform === 'darwin') {
    // A universal macOS release contains one official Tor executable per CPU.
    return path.join(torRoot, process.arch === 'arm64' ? 'darwin-arm64' : 'darwin-x64', 'tor');
  }
  return path.join(torRoot, 'linux-x64', 'tor');
}

// Verify if a port is actually a functional SOCKS5 proxy
function verifySocks5Proxy(port) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let finalized = false;
    socket.setTimeout(1500);
    socket.on('connect', () => {
      // SOCKS5 greeting: [version, #methods, method]
      socket.write(Buffer.from([0x05, 0x01, 0x00]));
    });
    socket.on('data', (data) => {
      if (!finalized) {
        finalized = true;
        // Tor/SOCKS5 response starts with 0x05 for version
        resolve(data && data[0] === 0x05);
        socket.destroy();
      }
    });
    const finish = () => { if (!finalized) { finalized = true; resolve(false); socket.destroy(); } };
    socket.on('error', finish);
    socket.on('timeout', finish);
    socket.connect(port, '127.0.0.1');
  });
}

function isPortInUse(port) {
  return new Promise((resolve) => {
    const server = net.createServer().once('error', (err) => {
      if (err.code === 'EADDRINUSE') resolve(true);
      else resolve(false);
    }).once('listening', () => {
      server.close();
      resolve(false);
    }).listen(port);
  });
}

async function startTor() {
  if (torProcess) return;
  const torExe = getTorBinaryPath();
  const torDir = path.dirname(torExe);
  const torDataDir = path.join(app.getPath('userData'), 'tor-data');

  if (!fs.existsSync(torExe)) {
    console.log('[Tor] Binary not found at:', torExe);
    broadcastVpnStatus({ status: 'error', progress: 0, message: 'The bundled Tor binary is unavailable for this platform.' });
    return;
  }

  // Never trust an arbitrary process listening on a common Tor port. Ghost
  // traffic is routed only through the Tor process started by this application.
  const inUse = await isPortInUse(TOR_SOCKS_PORT);
  if (inUse) {
    console.warn(`[Tor] Port ${TOR_SOCKS_PORT} is already in use.`);
    broadcastVpnStatus({ status: 'error', progress: 0, message: `Tor port ${TOR_SOCKS_PORT} is in use by another app.` });
    return;
  }

  console.log('[Tor] Starting local circuit...');
  broadcastVpnStatus({ status: 'connecting', progress: 0 });
  fs.mkdirSync(torDataDir, { recursive: true });
  const args = [
    '--DataDirectory', torDataDir,
    '--SocksPort', `127.0.0.1:${TOR_SOCKS_PORT}`,
    '--ClientOnly', '1',
    '--AvoidDiskWrites', '1',
    '--CookieAuthentication', '1',
    '--Log', 'notice stdout'
  ];

  torProcess = spawn(torExe, args, {
    cwd: torDir,
    detached: false
  });

  torProcess.stdout.on('data', (data) => {
    const msg = data.toString();
    console.log('[Tor Output]', msg.trim());

    // Parse bootstrapping progress
    const progressMatch = msg.match(/Bootstrapped (\d+)%/);
    if (progressMatch) {
      const pct = parseInt(progressMatch[1]);
      torProgress = pct;
      broadcastVpnStatus({ status: 'connecting', progress: pct });
      if (pct === 100) {
        isTorReady = true;
        torRetryCount = 0;
        console.log('[Tor] Circuit established (100%)');
        broadcastVpnStatus({ status: 'ready', progress: 100 });
      }
    }
  });

  torProcess.stderr.on('data', (data) => {
    console.error('[Tor Error]', data.toString().trim());
  });

  torProcess.on('exit', (code) => {
    console.log(`[Tor] Process exited with code ${code}`);
    isTorReady = false;
    torProcess = null;
    broadcastVpnStatus('disconnected');

    if (code !== 0 && torRetryCount < MAX_TOR_RETRIES) {
      torRetryCount++;
      const delay = Math.min(1000 * Math.pow(2, torRetryCount), 30000);
      console.log(`[Tor] Retrying in ${delay / 1000}s (Attempt ${torRetryCount}/${MAX_TOR_RETRIES})`);
      setTimeout(startTor, delay);
    }
  });
}

function broadcastVpnStatus(payload) {
  // payload: { status: 'ready'|'connecting'|'disconnected'|'error', progress: 0-100, message?: string }
  const { webContents } = require('electron');
  const allWC = webContents.getAllWebContents();
  allWC.forEach(wc => {
    if (wc && !wc.isDestroyed()) {
      wc.send('vpn:status', payload);
    }
  });

  // Apply to Ghost session proxy if ready
  if (payload.status === 'ready') {
    const ghostSes = session.fromPartition('persist:ghost');
    ghostSes.setProxy({ proxyRules: globalProxy, proxyBypassRules: '<-loopback>' }).then(() => {
        console.log(`[Proxy] Applied ${globalProxy} to Isolated Ghost Session`);
        return ghostSes.closeAllConnections();
    }).catch((error) => {
      console.error('[Proxy] Could not apply Tor proxy:', error.message);
      isTorReady = false;
      broadcastVpnStatus({ status: 'error', progress: 0, message: 'Could not enable Tor routing.' });
    });
  }
}

ipcMain.handle('vpn:get-status', () => {
  return {
    status: isTorReady ? 'ready' : (torProcess ? 'connecting' : 'disconnected'),
    progress: isTorReady ? 100 : torProgress
  };
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    frame: false, // Custom title bar
    titleBarStyle: 'hidden',
    backgroundColor: '#0a0a0f',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      webviewTag: true,           // Needed for <webview>
      preload: path.join(__dirname, 'renderer', 'preload.js'),
      sandbox: false              // needed for preload IPC
    },
    icon: path.join(__dirname, 'assets', 'icon.png')
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'shell.html'));

  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.on('maximize', () => mainWindow.webContents.send('window-state', 'maximized'));
  mainWindow.on('unmaximize', () => mainWindow.webContents.send('window-state', 'normal'));
}

// ── Ad blocking via default session ──────────────────────────────────────────
ipcMain.on('context-menu:show', (event, params) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return;
  const menu = contextMenu.buildContextMenu(params, event.sender);
  menu.popup(win);
});

// ── Download Management ───────────────────────────────────────────────────────
function setupDownloadHandling(ses) {
  ses.on('will-download', (event, item, webContents) => {
    const downloadId = Date.now().toString();
    const fileName = item.getFilename();
    const url = item.getURL();
    const totalBytes = item.getTotalBytes();
    const extension = path.extname(fileName).toLowerCase();
    
    // Security Scan (Async)
    const dObj = {
      id: downloadId,
      name: fileName,
      url: url,
      state: 'progressing',
      received: 0,
      total: totalBytes,
      risk: 'low', // Default
      scan: { score: 0, status: 'safe' }, // Placeholder
      path: ''
    };
    downloads.set(downloadId, dObj);

    // Initial heuristic scan (fast)
    linkwall.scanUrl(url, true).then(actualScan => {
      dObj.scan = actualScan;
      const isRisky = ['.exe', '.msi', '.bat', '.cmd', '.ps1', '.vbs', '.js'].includes(extension);
      dObj.risk = isRisky ? 'high' : (actualScan.score > 5 ? 'medium' : 'low');
      broadcastDownloads();
    });

    broadcastDownloads();

    item.on('updated', (event, state) => {
      const d = downloads.get(downloadId);
      if (d) {
        d.received = item.getReceivedBytes();
        d.state = state;
        broadcastDownloads();
      }
    });

    item.once('done', (event, state) => {
      const d = downloads.get(downloadId);
      if (d) {
        d.state = state;
        d.path = item.getSavePath();
        broadcastDownloads();
      }
    });
  });
}

function broadcastDownloads() {
  const list = Array.from(downloads.values()).reverse();
  const windows = BrowserWindow.getAllWindows();
  windows.forEach(win => {
    if (win && !win.isDestroyed()) {
      win.webContents.send('downloads:update', list);
    }
  });
}

ipcMain.handle('downloads:get', () => Array.from(downloads.values()).reverse());
ipcMain.handle('downloads:open', (_, filePath) => {
  if (filePath && fs.existsSync(filePath)) shell.openPath(filePath);
});

function getTabIdFromWebContents(webContents) {
  if (!webContents || webContents.isDestroyed()) return null;
  try {
    const partition = webContents.session?.partition;
    if (partition && partition.startsWith('persist:tab-')) return partition.replace('persist:tab-', '');
  } catch { return null; }
  return null;
}

function setupAdBlocking() {
  // Apply to default session
  attachInterceptors(session.defaultSession);

  // Apply to all future partition sessions (Ghost mode)
  app.on('session-created', (ses) => {
    attachInterceptors(ses);
    // Also setup downloads for these sessions
    if (ses.getStoragePath().includes('tab-')) {
      setupDownloadHandling(ses);
    }
  });
}

/** 
 * Determine the effective mode for a webContents.
 * Ghost webviews use 'persist:ghost' partition (tabId is always null for them),
 * so we detect ghost mode directly from the session partition.
 */
function getModeForWebContents(webContents) {
  if (!webContents || webContents.isDestroyed()) return 'speed';
  try {
    const partition = webContents.session?.partition;
    if (partition === 'persist:ghost') return 'ghost';
    if (partition && partition.startsWith('persist:tab-')) {
      const tabId = partition.replace('persist:tab-', '');
      return modeController.getTabMode(tabId);
    }
  } catch {}
  return 'speed';
}

// Resource types that should NEVER be blocked.
// Only CSS and fonts — blocking these breaks page layout.
// Images, media, script etc. CAN be blocked (ad banners, tracking pixels, etc.)
const SAFE_RESOURCE_TYPES = new Set(['stylesheet', 'font']);

function attachInterceptors(ses) {
  // 1. Ad & Tracker Blocking — ShieldEngine pipeline
  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    if (details.webContentsId === undefined) { callback({}); return; }
    let webContents = null;
    try { webContents = require('electron').webContents.fromId(details.webContentsId); } catch {}
    if (!webContents || webContents.isDestroyed()) { callback({}); return; }

    // Never block safe resource types (CSS, fonts, images)
    if (SAFE_RESOURCE_TYPES.has(details.resourceType)) { callback({}); return; }

    const mode = getModeForWebContents(webContents);
    if (mode === 'speed') { callback({}); return; }

    const tabId = getTabIdFromWebContents(webContents);
    let mainUrl = '';
    try { mainUrl = webContents.getURL(); } catch {}

    // Route through ShieldEngine (combines adBlocker + trackers + YouTube + pings)
    const blocked = shieldEngine.shouldBlock(details.url, details.resourceType, tabId, mainUrl, mode);
    if (blocked) {
      callback({ cancel: true });
      return;
    }
    callback({});
  });

  // 2. Ghost header spoofing (strips cookies + spoofs UA for privacy)
  ses.webRequest.onBeforeSendHeaders({ urls: ['<all_urls>'] }, (details, callback) => {
    if (details.webContentsId === undefined) { callback({ requestHeaders: details.requestHeaders }); return; }
    let webContents = null;
    try { webContents = require('electron').webContents.fromId(details.webContentsId); } catch {}
    if (!webContents || webContents.isDestroyed()) { callback({ requestHeaders: details.requestHeaders }); return; }

    const mode = getModeForWebContents(webContents);

    let headers = details.requestHeaders;
    if (mode === 'ghost') {
      headers = privacyEngine.getGhostRequestHeaders(headers);
    }
    callback({ requestHeaders: headers });
  });

  // 3. Ghost cookie protection (strip Set-Cookie from responses)
  ses.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (details, callback) => {
    if (details.webContentsId === undefined) { callback({ responseHeaders: details.responseHeaders }); return; }
    let webContents = null;
    try { webContents = require('electron').webContents.fromId(details.webContentsId); } catch {}
    if (!webContents || webContents.isDestroyed()) { callback({ responseHeaders: details.responseHeaders }); return; }

    const mode = getModeForWebContents(webContents);

    let headers = details.responseHeaders;
    if (mode === 'ghost') {
      headers = privacyEngine.getGhostResponseHeaders(headers);
    }
    callback({ responseHeaders: headers });
  });
}


// ── Proxy Management ──────────────────────────────────────────────────────────
let globalProxy = `socks5://127.0.0.1:${TOR_SOCKS_PORT}`;

// Proxying is now handled via partitions, no longer global toggling.
async function applyProxyToSession(ses, mode) {
  // Ghost pages share the dedicated persist:ghost session. Do not ever apply a
  // Tor proxy to ordinary per-tab sessions, otherwise normal browsing leaks
  // state into the anonymous profile.
  if (mode !== 'ghost') return;
  await ses.setProxy({ proxyRules: globalProxy, proxyBypassRules: '<-loopback>' });
  await ses.closeAllConnections();
}

// ── IPC Handlers ──────────────────────────────────────────────────────────────

// URL scan
ipcMain.handle('linkwall:scan', async (_, url) => {
  return await linkwall.scanUrl(url);
});

// Search API
ipcMain.handle('search:query', async (_, query) => {
  return searchEngine.performSearch(query);
});

// ── Navigation Helpers ────────────────────────────────────────────────────────
function isLocalhost(url) {
  try {
    const u = new URL(url);
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '::1';
  } catch { return false; }
}

function upgradeToHttps(url) {
  if (url.startsWith('http://')) {
    return 'https://' + url.substring(7);
  }
  return url;
}

// Navigate (HTTPS upgrade + scan)
ipcMain.handle('navigate:resolve', async (_, { url, tabId }) => {
  console.log(`[Main IPC] navigate:resolve called with url: "${url}", tabId: ${tabId}`);
  let resolved = url.trim();

  // Handle special pages
  const getInternalFileUrl = (fileName, subDir = '') => {
    const fullPath = path.join(__dirname, 'renderer', subDir, fileName);
    return 'file:///' + fullPath.replace(/\\/g, '/');
  };

  if (resolved === '' || resolved === 'newtab' || resolved.startsWith('cyberedt://newtab')) {
    return { url: getInternalFileUrl('homepage.html'), scan: null, isLocalhost: false, upgraded: false };
  }

  // Add protocol if missing
  if (!/^[a-z][a-z0-9+\-.]*:\/\//i.test(resolved)) {
    // Check if it looks like a domain
    if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(resolved)) {
      resolved = 'https://' + resolved;
    } else {
      // Treat as search query
      const searchUrl = getInternalFileUrl('search.html', 'pages') + '?q=' + encodeURIComponent(resolved);
      return { url: searchUrl, scan: { score: 0, status: 'safe', friendlyMessage: 'CyberEDT Secure Search' }, isLocalhost: false, upgraded: false };
    }
  }

  const localhost = isLocalhost(resolved);
  let upgraded = false;

  if (!localhost) {
    const upgraded_url = upgradeToHttps(resolved);
    if (upgraded_url !== resolved) { resolved = upgraded_url; upgraded = true; }
  }

  const scan = await linkwall.scanUrl(resolved, true, tabId);
  
  // If dangerous or suspicious, wrap the response to point to internal block/warn pages
  if (scan.status === 'dangerous' && !resolved.includes('__cedt_bypass')) {
    const encoded = encodeURIComponent(resolved);
    const msg = encodeURIComponent(scan.friendlyMessage);
    const redirectUrl = getInternalFileUrl('block.html', 'pages') + `?url=${encoded}&score=${scan.score}&msg=${msg}`;
    return { url: redirectUrl, scan, isLocalhost: localhost, upgraded };
  } else if (scan.status === 'suspicious' && !resolved.includes('__cedt_bypass')) {
    const encoded = encodeURIComponent(resolved);
    const msg = encodeURIComponent(scan.friendlyMessage);
    const redirectUrl = getInternalFileUrl('warning.html', 'pages') + `?url=${encoded}&score=${scan.score}&msg=${msg}`;
    return { url: redirectUrl, scan, isLocalhost: localhost, upgraded };
  }

  return { url: resolved, scan, isLocalhost: localhost, upgraded };
});

// Tor connecting page URL resolver (avoids asar path issues in packaged builds)
ipcMain.handle('nav:getTorConnectingUrl', (_, rawUrl) => {
  const p = path.join(__dirname, 'renderer', 'pages', 'tor-connecting.html');
  return 'file:///' + p.replace(/\\/g, '/') + '?url=' + encodeURIComponent(rawUrl);
});

// Mode management
ipcMain.removeHandler('mode:get');
ipcMain.handle('mode:get', (_, tabId) => modeController.getTabMode(tabId));

ipcMain.removeHandler('mode:get-my-mode');
ipcMain.handle('mode:get-my-mode', (event) => {
  const tid = getTabIdFromWebContents(event.sender);
  if (tid) return modeController.getTabMode(tid);
  try {
    const partition = event.sender.session?.partition;
    if (partition === 'persist:ghost') return 'ghost';
  } catch {}
  return 'speed';
});
ipcMain.handle('mode:set', async (_, { tabId, mode }) => {
  const tid = String(tabId);
  modeController.setTabMode(tid, mode);
  try {
    const ses = session.fromPartition('persist:tab-' + tid);
    if (ses) await applyProxyToSession(ses, mode);
  } catch (err) {
    console.error(`[Main] Failed to apply proxy to session for tab ${tid}:`, err.message);
  }
  return true;
});
ipcMain.handle('proxy:set', async (_, proxyStr) => {
  globalProxy = proxyStr;
  // Re-apply to all ghost tabs (via sessions)
  const allTabs = modeController.getAllTabIds ? modeController.getAllTabIds() : [];
  for (const tid of allTabs) {
    const mode = modeController.getTabMode(tid);
    if (mode === 'ghost') {
      const ses = session.fromPartition('persist:tab-' + tid);
      if (ses) await applyProxyToSession(ses, 'ghost');
    }
  }
  return true;
});
ipcMain.handle('proxy:get', () => globalProxy);
ipcMain.handle('mode:resolve', (_, { tabId, url }) => modeController.resolveMode(tabId, url));
ipcMain.handle('mode:lock', (_, { hostname, mode }) => { modeController.lockSiteMode(hostname, mode); return true; });
ipcMain.handle('mode:unlock', (_, hostname) => { modeController.unlockSiteMode(hostname); return true; });
ipcMain.handle('mode:getSiteLock', (_, hostname) => modeController.getSiteLock(hostname));
ipcMain.handle('mode:setAuto', (_, enabled) => { modeController.setAutoMode(enabled); return true; });
ipcMain.handle('mode:getAuto', () => modeController.getAutoModeEnabled());
ipcMain.handle('mode:removeTab', (_, tabId) => { modeController.removeTab(tabId); return true; });

// Stats
ipcMain.handle('stats:getBlocked', (_, tabId) => adBlocker.getBlockCount(tabId));
ipcMain.handle('stats:getScripts', (_, tabId) => privacyEngine.getScriptBlockCount(tabId));
ipcMain.handle('stats:resetTab', (_, tabId) => {
  adBlocker.resetBlockCount(tabId);
  privacyEngine.resetScriptBlock(tabId);
  shieldEngine.resetTab(tabId);
  return true;
});

// Shield Dashboard Stats
ipcMain.handle('shield:getStats', (_, tabId) => shieldEngine.getStats(tabId));
ipcMain.handle('shield:getTotalStats', () => shieldEngine.getSessionTotals());

// History
ipcMain.handle('history:save', (_, entry) => { saveHistory(entry); return true; });
ipcMain.handle('history:load', () => loadHistory());

// Ghost Wipe
ipcMain.handle('ghost:wipe', async () => {
  try {
    const ses = session.fromPartition('persist:ghost');
    await ses.clearStorageData({
      storages: ['cookies', 'filesystem', 'indexdb', 'localstorage', 'shadercache', 'websql', 'serviceworkers', 'cachestorage']
    });
    await ses.clearCache();
    // Clear history file
    if (fs.existsSync(HISTORY_FILE)) fs.writeFileSync(HISTORY_FILE, '[]');
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
});

// Window controls (frameless window)
ipcMain.on('window:minimize', () => mainWindow && mainWindow.minimize());
ipcMain.on('window:maximize', () => {
  if (!mainWindow) return;
  mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize();
});
ipcMain.on('window:close', () => mainWindow && mainWindow.close());

// Open external links in system browser
ipcMain.on('shell:openExternal', (_, url) => shell.openExternal(url));

// ── App lifecycle ─────────────────────────────────────────────────────────────
app.whenReady().then(async () => {
  setupDownloadHandling(session.defaultSession);
  
  // Handle webviews globally
  app.on('web-contents-created', (event, contents) => {
    if (contents.getType() === 'webview') {
      // Security: Handle all new window attempts (popups)
      contents.setWindowOpenHandler(({ url }) => {
        if (mainWindow) {
          mainWindow.webContents.send('tab:new', url);
        }
        return { action: 'deny' }; // Deny native window, send to our tab system
      });
    }
  });

  setupAdBlocking();
  createWindow();

  // Apply persistent settings to engine on startup
  const startSettings = loadPersistentSettings();
  modeController.setAutoMode(!!startSettings.autoMode);

  startTor();

  // Load ad block lists in background (non-blocking)
  adBlocker.loadEasyList().catch(e => console.warn('[Main] EasyList load failed:', e.message));

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (torProcess) torProcess.kill();
  if (process.platform !== 'darwin') app.quit();
});

app.on('quit', () => {
  if (torProcess) torProcess.kill();
});
