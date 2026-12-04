/**
 * Mode Controller
 * Manages per-tab modes: speed | shield | ghost
 * Handles smart suggestions, locked modes, auto-mode logic.
 */

const fs = require('fs');
const path = require('path');

const MODES = { SPEED: 'speed', SHIELD: 'shield', GHOST: 'ghost' };
const SITE_MODES_FILE = path.join(__dirname, '..', 'data', 'site_modes.json');

// In-memory tab → mode map
const tabModes = new Map();

// Load persisted site locks from disk
function loadSiteModes() {
  try {
    if (fs.existsSync(SITE_MODES_FILE)) {
      return JSON.parse(fs.readFileSync(SITE_MODES_FILE, 'utf8'));
    }
  } catch (e) {
    console.error('[ModeCtrl] Failed to load site_modes.json:', e.message);
  }
  return {};
}

function saveSiteModes(data) {
  try {
    fs.writeFileSync(SITE_MODES_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch (e) {
    console.error('[ModeCtrl] Failed to save site_modes.json:', e.message);
  }
}

let siteModes = loadSiteModes();

// Auto-mode enabled flag (off by default)
let autoModeEnabled = false;

// ── Helpers ─────────────────────────────────────────────────────────────────

function extractHostname(url) {
  try {
    const u = new URL(url.startsWith('http') ? url : 'https://' + url);
    return u.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

const SHIELD_KEYWORDS = [
  'login','signin','sign-in','account','banking','bank','checkout','payment',
  'secure','dashboard','portal','auth','oauth','wallet','credit','debit',
  'paypal','stripe','billing','invoice','finance','transfer','verify'
];

const GHOST_KEYWORDS = [
  'track','privacy','anonymous','leak','exploit','darkweb','onion','hack',
  'vpn','proxy','tor','bypass','unlock','pirate','warez','crack'
];

/**
 * Smart suggestion based on URL content
 * @returns {'speed'|'shield'|'ghost'|null}
 */
function suggestMode(url) {
  if (!url || url.startsWith('cyberedt://')) return MODES.SPEED;
  const lower = url.toLowerCase();
  for (const kw of GHOST_KEYWORDS) {
    if (lower.includes(kw)) return MODES.GHOST;
  }
  for (const kw of SHIELD_KEYWORDS) {
    if (lower.includes(kw)) return MODES.SHIELD;
  }
  return MODES.SPEED;
}

/**
 * Auto mode: determine mode automatically when enabled
 */
function getAutoMode(url) {
  return suggestMode(url);
}

// ── Public API ───────────────────────────────────────────────────────────────

/** Get the current mode for a tab */
function getTabMode(tabId) {
  return tabModes.get(tabId) || MODES.SPEED;
}

/** Set the mode for a tab (manual switch) */
function setTabMode(tabId, mode) {
  if (!Object.values(MODES).includes(mode)) return;
  tabModes.set(tabId, mode);
}

/** Remove tab state when tab is closed */
function removeTab(tabId) {
  tabModes.delete(tabId);
}

/**
 * Resolve the effective mode for a tab navigating to a URL.
 * Priority: Locked → Auto → Suggestion → Manual
 */
function resolveMode(tabId, url) {
  const hostname = extractHostname(url);

  // 1. Locked mode
  if (hostname && siteModes[hostname]) {
    tabModes.set(tabId, siteModes[hostname]);
    return { mode: siteModes[hostname], source: 'locked' };
  }

  // 2. Auto mode
  if (autoModeEnabled) {
    const auto = getAutoMode(url);
    tabModes.set(tabId, auto);
    return { mode: auto, source: 'auto' };
  }

  // 3. Suggestion (return suggestion but don't change tab mode)
  const suggestion = suggestMode(url);
  const current = tabModes.get(tabId) || MODES.SPEED;
  const suggest = suggestion !== current ? suggestion : null;

  return { mode: current, source: 'manual', suggestion: suggest };
}

/** Lock a site to a specific mode */
function lockSiteMode(hostname, mode) {
  if (!hostname || !Object.values(MODES).includes(mode)) return;
  siteModes[hostname] = mode;
  saveSiteModes(siteModes);
}

/** Unlock a site's mode */
function unlockSiteMode(hostname) {
  if (!hostname || !siteModes[hostname]) return;
  delete siteModes[hostname];
  saveSiteModes(siteModes);
}

/** Get lock for a site */
function getSiteLock(hostname) {
  return siteModes[hostname] || null;
}

/** Toggle auto-mode */
function setAutoMode(enabled) {
  autoModeEnabled = !!enabled;
}

function getAutoModeEnabled() {
  return autoModeEnabled;
}

function getAllTabIds() {
  return Array.from(tabModes.keys());
}

module.exports = {
  MODES,
  getTabMode,
  setTabMode,
  removeTab,
  resolveMode,
  suggestMode,
  lockSiteMode,
  unlockSiteMode,
  getSiteLock,
  setAutoMode,
  getAutoModeEnabled,
  getAllTabIds
};
