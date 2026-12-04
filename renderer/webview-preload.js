/**
 * Webview Preload Script
 * Exposed to pages loaded inside the <webview> tags.
 * Includes cosmetic ad blocking (CSS injection) and YouTube ad skipping.
 */
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// ── Trusted internal pages get full API ───────────────────────────────────────
const isTrusted = window.location.protocol === 'file:';

if (isTrusted) {
  contextBridge.exposeInMainWorld('api', {
    search: (query) => ipcRenderer.invoke('search:query', query),
    setMode: (mode) => ipcRenderer.sendToHost('mode-changed', mode),
    getMode: () => ipcRenderer.invoke('mode:get-my-mode'),
    onModeChange: (callback) => ipcRenderer.on('mode-change', (event, mode) => callback(mode)),
    getSettings: () => ipcRenderer.invoke('settings:get'),
    saveSettings: (settings) => ipcRenderer.invoke('settings:set', settings),
    getVpnStatus: () => ipcRenderer.invoke('vpn:get-status'),
    onVpnStatus: (callback) => ipcRenderer.on('vpn:status', (event, status) => callback(status)),
  });
} else {
  contextBridge.exposeInMainWorld('api', {});
}

// ── Cosmetic Blocking ─────────────────────────────────────────────────────────

const COSMETIC_CSS = `
  /* ── Generic ad containers ── */
  .ad, .ads, .ad-slot, .ad-unit, .ad-banner, .ad-wrap, .ad-wrapper,
  .adsbygoogle, .adsense, .advertisement, .advertisements,
  .banner-ad, .display-ad, .sponsored-content, .promo, .promotions,
  [id^="ad-"], [id^="ads-"], [id*="-ad-"],
  [class*="GoogleAd"], [class*="google-ad"], [class*="dfp-"],
  iframe[src*="doubleclick"], iframe[src*="googlesyndication"],
  iframe[src*="adservice"], iframe[id*="google_ads"],
  div[id*="google_ads_iframe"], ins.adsbygoogle,
  [data-ad-client], [data-ad-slot],
  .sidebar-ad, .leaderboard, .skyscraper,
  [href*="outbrain.com"], [href*="taboola.com"],
  .OUTBRAIN, #outbrain_widget, .taboola-widget, [id*="taboola"] {
    display: none !important;
    visibility: hidden !important;
    height: 0 !important;
    overflow: hidden !important;
  }

  /* ── YouTube ad elements (2024+) ── */
  /* In-video ad overlay */
  .ytp-ad-overlay-container,
  .ytp-ad-text-overlay,
  .ytp-ad-overlay-slot,
  .ytp-ad-image-overlay,

  /* Ad player wrapper */
  #player-ads,
  .video-ads.ytp-ad-module,
  .ytp-ad-player-overlay,
  .ytp-ad-player-overlay-layout,

  /* Top-of-page banner */
  #masthead-ad,
  ytd-banner-promo-renderer,
  ytd-statement-banner-renderer,

  /* Search & homepage promoted content */
  ytd-promoted-sparkles-web-renderer,
  ytd-promoted-video-renderer,
  ytd-ad-slot-renderer,
  ytd-in-feed-ad-layout-renderer,
  ytd-search-pyv-renderer,
  ytd-display-ad-renderer,
  .ytd-display-ad-renderer,

  /* Sidebar / shelf ads */
  ytd-companion-slot-renderer,
  ytd-action-companion-ad-renderer,
  ytd-shelf-renderer[is-branded],
  ytd-rich-item-renderer:has(ytd-promoted-sparkles-web-renderer),
  ytd-rich-item-renderer:has(ytd-in-feed-ad-layout-renderer),

  /* Popup dialogs that are actually ads */
  tp-yt-paper-dialog.ytd-popup-container:not([aria-label]),

  /* Branded search results */
  ytd-shelf-renderer[is-branded-query],

  /* Carousel ads */
  .ytd-carousel-ad-renderer,
  ytd-carousel-ad-renderer {
    display: none !important;
    visibility: hidden !important;
    min-height: 0 !important;
    height: 0 !important;
    overflow: hidden !important;
  }
`;

// ── YouTube Video Ad Skipper ──────────────────────────────────────────────────

let _ytSkipInterval = null;
let _ytObserver = null;

function skipYouTubeAds() {
  try {
    // 1. Click all visible skip buttons (multiple selector variants for 2024 YouTube)
    const skipSelectors = [
      '.ytp-ad-skip-button',
      '.ytp-skip-ad-button',
      '.ytp-ad-skip-button-modern',
      '.ytp-ad-skip-button-slot button',
      '[class*="ytp-skip-ad"]',
      '.videoAdUiSkipButton',        // older YouTube
    ];
    for (const sel of skipSelectors) {
      const btn = document.querySelector(sel);
      if (btn && btn.offsetParent !== null) {
        btn.click();
        return; // stop after first successful skip
      }
    }

    // 2. Close overlay/popup ads
    const closeSelectors = [
      '.ytp-ad-overlay-close-button',
      '.ytp-ad-overlay-slot .ytp-ad-overlay-close-button',
    ];
    for (const sel of closeSelectors) {
      const btn = document.querySelector(sel);
      if (btn && btn.offsetParent !== null) btn.click();
    }

    // 3. If a video ad is playing, mute + speed up to end it ASAP
    const adShowing = document.querySelector(
      '.ad-showing, .ytp-ad-player-overlay, .ytp-ad-player-overlay-layout'
    );
    const video = document.querySelector('video');

    if (video && adShowing) {
      video.muted = true;
      // Jump to end of ad if duration is known
      if (video.duration && isFinite(video.duration) && video.duration > 0) {
        video.currentTime = video.duration - 0.1;
      } else if (video.playbackRate < 16) {
        video.playbackRate = 16;
      }
    } else if (video && video.playbackRate > 1) {
      // Restore normal playback
      video.playbackRate = 1;
      // Only un-mute if we muted it (check via a flag)
      if (video.dataset._cedtMuted === '1') {
        video.muted = false;
        delete video.dataset._cedtMuted;
      }
    }

    // 4. Hide ad info banners
    const adInfoBanners = document.querySelectorAll(
      '.ytp-ad-text, .ytp-flyout-cta, .ytp-ad-clickable, .ytp-ad-button-icon'
    );
    adInfoBanners.forEach(el => { el.style.display = 'none'; });

  } catch (e) {
    // Silently ignore any DOM errors
  }
}

function startYouTubeAdBlocker() {
  if (_ytSkipInterval) return; // already running

  // Poll every 200ms for skip buttons
  _ytSkipInterval = setInterval(skipYouTubeAds, 200);

  // Also observe DOM for new ad elements appearing
  if (!_ytObserver) {
    _ytObserver = new MutationObserver(() => {
      skipYouTubeAds();
    });
    _ytObserver.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class']
    });
  }
}

// ── Apply Cosmetic Blocking ───────────────────────────────────────────────────

function applyCosmeticBlocking(mode) {
  if (mode !== 'shield' && mode !== 'ghost') return;

  // Inject CSS cosmetic filter
  if (!document.getElementById('__cedt_cosmetic')) {
    const style = document.createElement('style');
    style.id = '__cedt_cosmetic';
    style.textContent = COSMETIC_CSS;
    (document.head || document.documentElement).appendChild(style);
  }

  // YouTube-specific ad blocker
  if (window.location.hostname.includes('youtube.com')) {
    startYouTubeAdBlocker();
  }
}

// ── Init ──────────────────────────────────────────────────────────────────────

// Ask main process what mode this tab is in
ipcRenderer.invoke('mode:get-my-mode').then(mode => {
  const apply = () => applyCosmeticBlocking(mode);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', apply);
  } else {
    apply();
  }
}).catch(() => {});

// Re-apply if shell changes the mode (e.g. user switches to Shield mid-page)
ipcRenderer.on('mode-change', (event, mode) => {
  applyCosmeticBlocking(mode);
});
