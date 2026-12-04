/**
 * ShieldEngine — CyberEDT Brave Core
 * Central blocking pipeline for Shield & Ghost modes.
 *
 * Layers:
 *   1. Domain hash-set (ad + tracker lists from adBlocker)
 *   2. Resource-type blocking (ping, beacon, csp_report)
 *   3. YouTube ad endpoint blocking
 *   4. DoubleClick / Google ad network blocking
 */

'use strict';

const adBlocker = require('./adBlocker');

// ── Hardcoded high-signal tracker/ad patterns ─────────────────────────────────
const TRACKER_PATTERNS = [
  'doubleclick.net', 'googlesyndication.com', 'googletagmanager.com',
  'googletagservices.com', 'google-analytics.com', 'analytics.google.com',
  'facebook.com/tr', 'connect.facebook.net', 'scorecardresearch.com',
  'quantserve.com', 'outbrain.com', 'taboola.com', 'criteo.com',
  'adsystem.com', 'adservice.google', 'pagead2.googlesyndication',
  'tpc.googlesyndication', 'amazon-adsystem.com', 'adsafeprotected.com',
  'moatads.com', 'hotjar.com', 'fullstory.com', 'mouseflow.com',
  'mixpanel.com', 'segment.com', 'hubspot.com/analytics',
  'bat.bing.com', 'ads.twitter.com', 'static.ads-twitter.com',
  'tiktok.com/i18n/pixel', 'analytics.tiktok.com',
];

const YOUTUBE_AD_PATTERNS = [
  // Ad tracking / impression endpoints (safe to block — don't affect video playback)
  'youtube.com/api/stats/ads',
  'youtube.com/pagead/',
  'youtube.com/ptracking',
  'youtube.com/adframe/',
  'youtube.com/get_midroll_info',
  // Google ad networks
  'googleads.g.doubleclick.net',
  'static.doubleclick.net',
  'ad.doubleclick.net',
  'securepubads.g.doubleclick.net',
  // IMPORTANT: do NOT add 'googlevideo.com/videoplayback' — it blocks real videos too
];

// Blocked resource types regardless of domain
const BLOCKED_TYPES = new Set(['ping', 'beacon', 'csp_report']);

// ── Per-tab stats ─────────────────────────────────────────────────────────────
const tabStats = new Map(); // tabId → { adsBlocked, trackersBlocked, threatsBlocked, dataSaved }

// Session-lifetime totals (reset on restart, can be persisted externally)
let sessionTotals = { adsBlocked: 0, trackersBlocked: 0, threatsBlocked: 0, dataSaved: 0 };

function getTabStats(tabId) {
  if (!tabStats.has(tabId)) {
    tabStats.set(tabId, { adsBlocked: 0, trackersBlocked: 0, threatsBlocked: 0, dataSaved: 0 });
  }
  return tabStats.get(tabId);
}

function recordBlock(tabId, type, estimatedBytes = 2048) {
  const s = getTabStats(tabId);
  if (type === 'ad') {
    s.adsBlocked++;
    sessionTotals.adsBlocked++;
  } else {
    s.trackersBlocked++;
    sessionTotals.trackersBlocked++;
  }
  s.dataSaved += estimatedBytes;
  sessionTotals.dataSaved += estimatedBytes;
}

function recordThreat(tabId) {
  const s = getTabStats(tabId);
  s.threatsBlocked++;
  sessionTotals.threatsBlocked++;
}

// ── Matching helpers ──────────────────────────────────────────────────────────

function extractHostname(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function matchesAdList(hostname) {
  // adBlocker exposes its blockSet — use it for O(1) lookup
  return adBlocker.isBlocked(hostname);
}

function matchesTrackerPattern(url) {
  const lower = url.toLowerCase();
  return TRACKER_PATTERNS.some(p => lower.includes(p));
}

function matchesYouTubeAdPattern(url) {
  const lower = url.toLowerCase();
  return YOUTUBE_AD_PATTERNS.some(p => lower.includes(p));
}

// ── Main decision ─────────────────────────────────────────────────────────────

/**
 * @param {string} url           – full request URL
 * @param {string} resourceType  – Electron resource type string
 * @param {string} tabId         – current tab identifier
 * @param {string} mainUrl       – the main frame URL (for same-origin exemption)
 * @param {'shield'|'ghost'} mode
 * @returns {boolean} true = block
 */
function shouldBlock(url, resourceType, tabId, mainUrl, mode) {
  if (!url) return false;
  if (mode === 'speed') return false;

  // 1. Resource type blocking (ping, beacon)
  if (BLOCKED_TYPES.has(resourceType)) {
    recordBlock(tabId, 'tracker', 512);
    return true;
  }

  const hostname = extractHostname(url);
  if (!hostname) return false;

  // 2. Same-origin exemption
  const mainHostname = mainUrl ? extractHostname(mainUrl) : '';
  if (mainHostname && hostname === mainHostname) return false;

  // 3. Ad list (EasyList domains)
  if (matchesAdList(hostname)) {
    recordBlock(tabId, 'ad');
    return true;
  }

  // 4. Tracker pattern matching
  if (matchesTrackerPattern(url)) {
    recordBlock(tabId, 'tracker');
    return true;
  }

  // 5. YouTube ad patterns
  if (matchesYouTubeAdPattern(url)) {
    recordBlock(tabId, 'ad', 512);
    return true;
  }

  return false;
}

// ── Public API ────────────────────────────────────────────────────────────────

function getStats(tabId) {
  return { ...getTabStats(tabId) };
}

function getSessionTotals() {
  return { ...sessionTotals };
}

function resetTab(tabId) {
  tabStats.set(tabId, { adsBlocked: 0, trackersBlocked: 0, threatsBlocked: 0, dataSaved: 0 });
}

function removeTab(tabId) {
  tabStats.delete(tabId);
}

function formatBytes(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

module.exports = { shouldBlock, getStats, getSessionTotals, recordThreat, resetTab, removeTab, formatBytes };
