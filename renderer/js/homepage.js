/**
 * CyberEDT Browser — Homepage JavaScript
 * Refactored for stability and Ghost Mode anonymity features.
 */
'use strict';

// ── Constants & Configuration ────────────────────────────────────────────────
const MODE_ICONS = { speed: '⚡', shield: '🛡', ghost: '🕵' };
const MODE_LABELS = { speed: 'Speed Mode', shield: 'Shield Mode', ghost: 'Ghost Mode' };
const SHORTCUTS_KEY = 'cyberedt_shortcuts';
const SETTINGS_KEY = 'cyberedt_hp_settings';
const WALL_KEY = 'cyberedt_wallpaper';

const defaultShortcuts = [
  { url: 'https://google.com', label: 'Google', icon: '🔍', color: 'rgba(66,133,244,0.15)' },
  { url: 'https://youtube.com', label: 'YouTube', icon: '▶', color: 'rgba(255,0,0,0.12)' },
  { url: 'https://github.com', label: 'GitHub', icon: '⌨', color: 'rgba(255,255,255,0.08)' },
  { url: 'https://reddit.com', label: 'Reddit', icon: '💬', color: 'rgba(255,69,0,0.12)' },
  { url: 'https://wikipedia.org', label: 'Wikipedia', icon: '📖', color: 'rgba(255,255,255,0.07)' },
  { url: 'https://stackoverflow.com', label: 'Stack<br>Overflow', icon: '🛠', color: 'rgba(244,130,37,0.12)' },
  { url: 'https://twitter.com', label: 'X / Twitter', icon: '𝕏', color: 'rgba(29,161,242,0.12)' },
  { url: 'http://localhost:3000', label: 'Localhost', icon: '⚙', color: 'rgba(34,197,94,0.12)' }
];

const ghostShortcuts = [
  { url: 'https://duckduckgo.com', label: 'DuckDuckGo', icon: '🦆', color: 'rgba(222,88,51,0.15)' },
  { url: 'https://proton.me', label: 'ProtonMail', icon: '📧', color: 'rgba(109,114,233,0.15)' },
  { url: 'https://torproject.org', label: 'Tor Project', icon: '🧅', color: 'rgba(125,70,152,0.15)' },
  { url: 'https://privacyguides.org', label: 'Privacy Guides', icon: '🛡', color: 'rgba(56,189,248,0.15)' },
  { url: 'https://tuta.com', label: 'Tuta', icon: '🔐', color: 'rgba(255,255,255,0.1)' },
  { url: 'https://archive.org', label: 'Wayback', icon: '🏛', color: 'rgba(255,255,255,0.08)' },
  { url: 'https://signal.org', label: 'Signal', icon: '💬', color: 'rgba(58,131,247,0.15)' },
  { url: 'https://cyberedt.navigation.local/?url=https://check.torproject.org', label: 'Circuit Test', icon: '🕵', color: 'rgba(168,85,247,0.15)' }
];

// ── State ────────────────────────────────────────────────────────────────────
let currentMode = 'speed'; // Always start in Speed — shell owns the authoritative mode
let shortcuts = [];
let hpSettings = { showSearch: true, showShortcuts: true, torDefault: true, customProxy: '' };

// ── Elements ─────────────────────────────────────────────────────────────────
const clockTime = document.getElementById('greeting-time');
const clockMsg = document.getElementById('greeting-msg');
const searchInput = document.getElementById('search-input');
const searchBtn = document.getElementById('search-btn');
const searchContainer = document.getElementById('search-container');
const shortcutsGrid = document.getElementById('shortcuts-grid');
const modeBadge = document.getElementById('mode-badge');

const wallpaperLayer = document.getElementById('wallpaper-layer');
const wallpaperImg   = document.getElementById('wallpaper-img');
const wallpaperVideo = document.getElementById('wallpaper-video');
const wallpaperIframe= document.getElementById('wallpaper-iframe');
const bgAnimated     = document.getElementById('bg-animated');

const custBtn = document.getElementById('customize-btn');
const custPanel = document.getElementById('customize-panel');
const custClose = document.getElementById('customize-close');

const toggleSearch = document.getElementById('toggle-search');
const toggleShortcuts = document.getElementById('toggle-shortcuts');
const proxyInput = document.getElementById('proxy-input');
const btnApplyProxy = document.getElementById('btn-apply-proxy');
const toggleTorDefault = document.getElementById('toggle-tor-default');

const wallpaperModal = document.getElementById('wallpaper-modal');
const shortcutModal  = document.getElementById('shortcut-modal');
const vpnStatusDot   = document.getElementById('vpn-status-dot');
const vpnStatusText  = document.getElementById('vpn-status-text');

// ── Clock ─────────────────────────────────────────────────────────────────────
function updateClock() {
  const now = new Date();
  const h = String(now.getHours()).padStart(2, '0');
  const m = String(now.getMinutes()).padStart(2, '0');
  if (clockTime) clockTime.textContent = `${h}:${m}`;

  const hour = now.getHours();
  let msg = 'Good night';
  if (hour >= 5 && hour < 12) msg = 'Good morning';
  else if (hour >= 12 && hour < 17) msg = 'Good afternoon';
  else if (hour >= 17 && hour < 21) msg = 'Good evening';
  if (clockMsg) clockMsg.textContent = msg;
}

// ── Particles ─────────────────────────────────────────────────────────────────
function createParticles() {
  const container = document.getElementById('particles-bg');
  if (!container) return;
  container.innerHTML = '';
  for (let i = 0; i < 20; i++) {
    const p = document.createElement('div');
    p.className = 'p-dot';
    const size = 2 + Math.random() * 4;
    p.style.cssText = `
      width:${size}px; height:${size}px;
      left:${Math.random()*100}%;
      bottom:-10px;
      animation-delay:${Math.random()*8}s;
      animation-duration:${6+Math.random()*10}s;
    `;
    container.appendChild(p);
  }
}

// ── Mode Switcher ─────────────────────────────────────────────────────────────
function applyMode(mode, fromShell = false) {
  if (currentMode === mode && fromShell) return; // redundant
  
  currentMode = mode;
  // Do NOT persist mode to localStorage — shell.js owns the authoritative mode state
  document.body.className = 'mode-' + mode;
  if (modeBadge) modeBadge.innerHTML = `${MODE_ICONS[mode]} ${MODE_LABELS[mode]}`;

  document.querySelectorAll('.hp-mode-btn').forEach(btn => {
    btn.classList.remove('active-speed', 'active-shield', 'active-ghost');
    if (btn.dataset.mode === mode) btn.classList.add('active-' + mode);
  });
  loadShortcuts();

  // Homepage mode buttons send an IPC message that shell.js intercepts via 'ipc-message'.
  // Do NOT call window.api.setMode() directly here — homepage runs inside a <webview>
  // which has its own context and does not have the tabId needed for setMode.
  if (!fromShell) {
    // Signal the shell via ipcRenderer so it can call setMode with the correct tabId
    try {
      const { ipcRenderer } = require('electron');
      ipcRenderer.sendToHost('mode-changed', mode);
    } catch (e) {
      // Fallback for non-webview context
    }
  }
}

// ── Search ────────────────────────────────────────────────────────────────────
function doSearch() {
  if (!searchInput) return;
  const val = searchInput.value.trim();
  if (!val) return;
  window.location.href = 'http://cedt.navigation.local/?url=' + encodeURIComponent(val);
}

// ── Shortcuts ─────────────────────────────────────────────────────────────────
function loadShortcuts() {
  const modeKey = SHORTCUTS_KEY + '_' + (currentMode === 'ghost' ? 'ghost' : 'speed');
  try {
    const saved = localStorage.getItem(modeKey);
    shortcuts = saved ? JSON.parse(saved) : [...(currentMode === 'ghost' ? ghostShortcuts : defaultShortcuts)];
  } catch {
    shortcuts = [...(currentMode === 'ghost' ? ghostShortcuts : defaultShortcuts)];
  }
  renderShortcuts();
}

function saveShortcuts() {
  const modeKey = SHORTCUTS_KEY + '_' + (currentMode === 'ghost' ? 'ghost' : 'speed');
  localStorage.setItem(modeKey, JSON.stringify(shortcuts));
  renderShortcuts();
}

function getIconForUrl(url) {
  if (url.includes('google')) return { i: '🔍', c: 'rgba(66,133,244,0.15)' };
  if (url.includes('youtube')) return { i: '▶', c: 'rgba(255,0,0,0.12)' };
  if (url.includes('github')) return { i: '⌨', c: 'rgba(255,255,255,0.08)' };
  if (url.includes('twitter') || url.includes('x.com')) return { i: '𝕏', c: 'rgba(29,161,242,0.12)' };
  if (url.includes('reddit')) return { i: '💬', c: 'rgba(255,69,0,0.12)' };
  if (url.includes('wikipedia')) return { i: '📖', c: 'rgba(255,255,255,0.07)' };
  if (url.includes('stackoverflow')) return { i: '🛠', c: 'rgba(244,130,37,0.12)' };
  return { i: '🌐', c: 'rgba(255,255,255,0.1)' };
}

function renderShortcuts() {
  if (!shortcutsGrid) return;
  shortcutsGrid.innerHTML = '';
  shortcuts.forEach((sc, idx) => {
    const el = document.createElement('div');
    el.className = 'shortcut';
    el.style.animationDelay = (idx * 0.05) + 's';
    el.innerHTML = `
      <div class="shortcut-delete" title="Remove" data-idx="${idx}">✕</div>
      <div class="shortcut-icon" style="background:${sc.color}">${sc.icon}</div>
      <span class="shortcut-label">${sc.label}</span>
    `;
    el.addEventListener('click', (e) => {
      if (e.target.classList.contains('shortcut-delete')) {
        e.stopPropagation();
        shortcuts.splice(idx, 1);
        saveShortcuts();
        return;
      }
      window.location.href = 'http://cedt.navigation.local/?url=' + encodeURIComponent(sc.url);
    });
    shortcutsGrid.appendChild(el);
  });

  const addBtn = document.createElement('div');
  addBtn.className = 'shortcut shortcut-add';
  addBtn.innerHTML = `<div class="shortcut-icon">+</div><span class="shortcut-label">Add Shortcut</span>`;
  addBtn.addEventListener('click', () => {
    if (shortcutModal) {
      shortcutModal.classList.add('visible');
      document.getElementById('shortcut-label-input').value = '';
      document.getElementById('shortcut-url-input').value = '';
      document.getElementById('shortcut-label-input').focus();
    }
  });
  shortcutsGrid.appendChild(addBtn);
}

// ── Wallpaper System ──────────────────────────────────────────────────────────
function applyWallpaper(type, src) {
  if (!wallpaperLayer) return;
  wallpaperLayer.className = '';
  if (wallpaperImg) wallpaperImg.src = '';
  if (wallpaperVideo) wallpaperVideo.src = '';
  if (wallpaperIframe) wallpaperIframe.src = '';
  if (bgAnimated) bgAnimated.style.display = type ? 'none' : '';

  if (type === 'image' && wallpaperImg) {
    wallpaperImg.src = src;
    wallpaperLayer.classList.add('has-media');
  } else if (type === 'video' && wallpaperVideo) {
    wallpaperVideo.src = src;
    wallpaperLayer.classList.add('has-video');
  } else if (type === 'url' && wallpaperIframe) {
    wallpaperIframe.src = src;
    wallpaperLayer.classList.add('has-url');
  }
  if (type && src && window.api && window.api.saveSettings) {
    window.api.saveSettings({ wallpaper: { type, src } });
  } else if (!type && window.api && window.api.saveSettings) {
    window.api.saveSettings({ wallpaper: null });
  }
}

async function loadSavedWallpaper() {
  try {
    if (window.api && window.api.getSettings) {
      const settings = await window.api.getSettings();
      const saved = settings.wallpaper;
      if (saved) applyWallpaper(saved.type, saved.src);
    } else {
      // Fallback to local storage if API not ready
      const saved = JSON.parse(localStorage.getItem(WALL_KEY) || 'null');
      if (saved) applyWallpaper(saved.type, saved.src);
    }
  } catch {}
}

// ── Settings & UI ─────────────────────────────────────────────────────────────
async function loadSettings() {
  try {
    const saved = localStorage.getItem(SETTINGS_KEY);
    if (saved) hpSettings = { ...hpSettings, ...JSON.parse(saved) };
    if (window.api && window.api.getProxy) {
      const p = await window.api.getProxy();
      if (!hpSettings.customProxy) hpSettings.customProxy = p;
    }
    if (window.api && window.api.getVpnStatus) {
      updateVpnStatus(await window.api.getVpnStatus());
    }
  } catch {}

  if (toggleSearch) toggleSearch.checked = hpSettings.showSearch;
  if (toggleShortcuts) toggleShortcuts.checked = hpSettings.showShortcuts;
  if (toggleTorDefault) toggleTorDefault.checked = hpSettings.torDefault;
  if (proxyInput) {
    proxyInput.value = hpSettings.customProxy || 'socks5://127.0.0.1:9050';
    proxyInput.disabled = hpSettings.torDefault;
  }
  updateUI();
}

function updateUI() {
  if (searchContainer) searchContainer.style.display = hpSettings.showSearch ? 'flex' : 'none';
  if (shortcutsGrid)   shortcutsGrid.style.display   = hpSettings.showShortcuts ? 'flex' : 'none';
}

function bindEvents() {
  // Customize Panel
  if (custBtn && custPanel) {
    custBtn.addEventListener('click', () => custPanel.classList.add('visible'));
  }
  if (custClose && custPanel) {
    custClose.addEventListener('click', () => custPanel.classList.remove('visible'));
  }

  // Toggles
  if (toggleSearch) {
    toggleSearch.addEventListener('change', (e) => {
      hpSettings.showSearch = e.target.checked;
      updateUI();
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(hpSettings));
    });
  }
  if (toggleShortcuts) {
    toggleShortcuts.addEventListener('change', (e) => {
      hpSettings.showShortcuts = e.target.checked;
      updateUI();
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(hpSettings));
    });
  }

  // Mode Buttons
  document.querySelectorAll('.hp-mode-btn').forEach(btn => {
    btn.addEventListener('click', () => applyMode(btn.dataset.mode));
  });

  // Proxy apply
  if (btnApplyProxy && proxyInput) {
    btnApplyProxy.addEventListener('click', async () => {
      const val = proxyInput.value.trim() || 'socks5://127.0.0.1:9050';
      const originalText = btnApplyProxy.textContent;
      btnApplyProxy.textContent = 'Updating...';
      btnApplyProxy.disabled = true;

      hpSettings.customProxy = val; // Keep this line to update settings
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(hpSettings)); // Keep this line to save settings

      if (window.api && window.api.setProxy) {
        await window.api.setProxy(val);
      }

      setTimeout(() => {
        btnApplyProxy.textContent = 'Updated!';
        btnApplyProxy.style.background = '#22c55e';
        setTimeout(() => {
          btnApplyProxy.textContent = originalText;
          btnApplyProxy.style.background = '';
          btnApplyProxy.disabled = false;
        }, 1500);
      }, 500);
    });
  }
  if (toggleTorDefault && proxyInput) {
    toggleTorDefault.addEventListener('change', async (e) => {
      hpSettings.torDefault = e.target.checked;
      if (hpSettings.torDefault) {
        proxyInput.value = 'socks5://127.0.0.1:9050';
        proxyInput.disabled = true;
        if (window.api && window.api.setProxy) await window.api.setProxy('socks5://127.0.0.1:9050');
      } else {
        proxyInput.disabled = false;
      }
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(hpSettings));
    });
  }

  // Search
  if (searchInput) {
    searchInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });
    setTimeout(() => searchInput.focus(), 200);
  }
  if (searchBtn) searchBtn.addEventListener('click', doSearch);

  // Modals
  if (shortcutModal) {
    document.getElementById('shortcut-cancel').addEventListener('click', () => shortcutModal.classList.remove('visible'));
    document.getElementById('shortcut-save').addEventListener('click', () => {
      const label = document.getElementById('shortcut-label-input').value.trim();
      let url = document.getElementById('shortcut-url-input').value.trim();
      if (label && url) {
        if (!url.includes('://')) url = 'https://' + url;
        const icon = getIconForUrl(url);
        shortcuts.push({ label, url, icon: icon.i, color: icon.c });
        saveShortcuts();
        shortcutModal.classList.remove('visible');
      }
    });
  }

  // Wallpapers
  document.getElementById('btn-wall-image').addEventListener('click', () => {
    const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/*';
    input.onchange = () => applyWallpaper('image', URL.createObjectURL(input.files[0]));
    input.click();
  });

  // VPN Status
  if (window.api && window.api.onVpnStatus) {
    window.api.onVpnStatus((status) => updateVpnStatus(status));
  }

  document.getElementById('btn-wall-video').addEventListener('click', () => {
    const input = document.createElement('input'); input.type = 'file'; input.accept = 'video/*';
    input.onchange = () => applyWallpaper('video', URL.createObjectURL(input.files[0]));
    input.click();
  });
  document.getElementById('btn-wall-url').addEventListener('click', () => {
    wallpaperModal.classList.add('visible');
    document.getElementById('modal-wallpaper-input').focus();
  });
  document.getElementById('btn-wall-clear').addEventListener('click', () => applyWallpaper(null, null));

  if (wallpaperModal) {
    document.getElementById('modal-cancel').addEventListener('click', () => wallpaperModal.classList.remove('visible'));
    document.getElementById('modal-apply').addEventListener('click', () => {
      const val = document.getElementById('modal-wallpaper-input').value.trim();
      if (val) {
        const type = val.match(/\.(mp4|webm|ogg)$/i) ? 'video' : val.match(/\.(png|jpg|jpeg|gif|webp)$/i) ? 'image' : 'url';
        applyWallpaper(type, val);
      }
      wallpaperModal.classList.remove('visible');
    });
  }

  // Close panel on outside click
  document.addEventListener('mousedown', (e) => {
    if (custPanel && custPanel.classList.contains('visible') && !custPanel.contains(e.target) && !custBtn.contains(e.target)) {
      if ((!wallpaperModal || !wallpaperModal.classList.contains('visible')) && 
          (!shortcutModal || !shortcutModal.classList.contains('visible'))) {
        custPanel.classList.remove('visible');
      }
    }
  });

  // Mode synchronization from shell
  if (window.api && window.api.onModeChange) {
    window.api.onModeChange((mode) => applyMode(mode, true));
  }
}

// ── Initialize ───────────────────────────────────────────────────────────────
function init() {
  updateClock();
  setInterval(updateClock, 30000);
  createParticles();

  // Register mode-change listener EARLY so we don't miss events from shell
  try {
    const { ipcRenderer } = require('electron');
    ipcRenderer.on('mode-change', (event, mode) => {
      if (mode && mode !== currentMode) applyMode(mode, true);
    });
  } catch (e) {}

  // Ask shell for the actual current tab mode via IPC (homepage lives in a webview)
  try {
    const { ipcRenderer } = require('electron');
    ipcRenderer.invoke('mode:get-my-mode').then(mode => {
      if (mode && mode !== currentMode) applyMode(mode, true);
    }).catch(() => {});
  } catch (e) {}

  applyMode(currentMode);
  loadSavedWallpaper();
  loadSettings();
  bindEvents();
}

function updateVpnStatus(status) {
  if (!vpnStatusDot || !vpnStatusText) return;
  if (status === 'ready') {
    vpnStatusDot.style.background = '#22c55e'; // Green
    vpnStatusText.textContent = 'Local VPN: Ready (Tor Independent)';
  } else if (status === 'connecting') {
    vpnStatusDot.style.background = '#eab308'; // Yellow
    vpnStatusText.textContent = 'Local VPN: Connecting...';
  } else {
    vpnStatusDot.style.background = '#666'; // Grey
    vpnStatusText.textContent = 'Local VPN: Offline (Using System Proxy)';
  }
}

function isLocalUrl(url) {
  try {
    const u = new URL(url.includes('://') ? url : 'http://' + url);
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  } catch { return false; }
}

window.addEventListener('DOMContentLoaded', init);
