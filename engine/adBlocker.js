/**
 * Ad & Tracker Blocker
 * Active in Shield and Ghost modes.
 * Uses a bundled domain blocklist + optionally fetches EasyList from CDN.
 */

const path = require('path');
const fs = require('fs');
const fallback = require('../data/fallback_blocklist');

let blockSet = new Set(fallback);
let blockRules = []; // regex/string rules from EasyList

// Per-tab block counters
const tabCounters = new Map();

// Cache path for downloaded list
const CACHE_FILE = path.join(__dirname, '..', 'data', 'easylist_cache.json');
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Load EasyList/EasyPrivacy from CDN and cache locally.
 * Falls back silently on error.
 */
async function loadEasyList() {
  // Check cache freshness
  if (fs.existsSync(CACHE_FILE)) {
    try {
      const cached = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
      if (Date.now() - cached.timestamp < CACHE_TTL_MS) {
        applyRules(cached.domains);
        console.log(`[AdBlocker] Loaded ${cached.domains.length} domains from cache.`);
        return;
      }
    } catch {}
  }

  // Fetch fresh
  try {
    const { default: fetch } = await import('node-fetch');
    const urls = [
      'https://easylist.to/easylist/easylist.txt',
      'https://easylist.to/easylist/easyprivacy.txt'
    ];
    const domains = new Set();
    for (const url of urls) {
      const res = await fetch(url, { timeout: 10000 });
      if (!res.ok) continue;
      const text = await res.text();
      parseEasyListDomains(text, domains);
    }
    const arr = [...domains];
    fs.writeFileSync(CACHE_FILE, JSON.stringify({ timestamp: Date.now(), domains: arr }), 'utf8');
    applyRules(arr);
    console.log(`[AdBlocker] Loaded ${arr.length} domains from EasyList.`);
  } catch (e) {
    console.warn('[AdBlocker] EasyList fetch failed, using fallback:', e.message);
  }
}

function parseEasyListDomains(text, set) {
  const lines = text.split('\n');
  for (const line of lines) {
    const trim = line.trim();
    // Domain-only rule: ||domain.com^
    const match = trim.match(/^\|\|([a-z0-9.\-]+)\^\$?/);
    if (match) {
      set.add(match[1].replace(/^www\./, ''));
    }
  }
}

function applyRules(domains) {
  for (const d of domains) blockSet.add(d);
}

/**
 * Check if a URL should be blocked given the tab's current mode.
 * @param {string} requestUrl
 * @param {string} mainFrameUrl  – the page's origin URL
 * @param {'speed'|'shield'|'ghost'} mode
 * @param {number|string} tabId
 * @returns {boolean}
 */
function shouldBlock(requestUrl, mainFrameUrl, mode, tabId) {
  if (mode === 'speed') return false; // no blocking in speed mode

  let reqHostname, mainHostname;
  try {
    reqHostname = new URL(requestUrl).hostname.replace(/^www\./, '');
    mainHostname = mainFrameUrl ? new URL(mainFrameUrl).hostname.replace(/^www\./, '') : '';
  } catch {
    return false;
  }

  // Never block same-origin
  if (reqHostname === mainHostname) return false;

  // Check blocklist
  const blocked = blockSet.has(reqHostname) || [...blockSet].some(d => reqHostname.endsWith('.' + d));

  if (blocked) {
    const count = tabCounters.get(tabId) || 0;
    tabCounters.set(tabId, count + 1);
    return true;
  }

  return false;
}

function isBlocked(hostname) {
  if (!hostname) return false;
  if (blockSet.has(hostname)) return true;
  // Check if any parent domain is blocked (subdomain matching)
  const parts = hostname.split('.');
  for (let i = 1; i < parts.length - 1; i++) {
    if (blockSet.has(parts.slice(i).join('.'))) return true;
  }
  return false;
}

function getBlockCount(tabId) {
  return tabCounters.get(tabId) || 0;
}

function resetBlockCount(tabId) {
  tabCounters.set(tabId, 0);
}

function removeTab(tabId) {
  tabCounters.delete(tabId);
}

module.exports = { loadEasyList, shouldBlock, isBlocked, getBlockCount, resetBlockCount, removeTab };
