/**
 * CyberEDT Browser - Shell JavaScript
 * Main UI controller: tabs, navigation, modes, security, panels
 */
'use strict';

// -- State --
const tabs = [];
let activeTabId = null;
let tabCounter = 0;
let statsUpdateTimer = null;

// Special page URLs resolved securely from Main process
let BLOCK_PAGE_URL = '';
let WARN_PAGE_URL = '';
let HOME_PAGE_URL = '';
let SEARCH_PAGE_URL = '';
let WEBVIEW_PRELOAD_URL = '';

// Settings state
const settings = {
  autoMode: false,
  httpsEnforce: true,
  linkwall: true,
  securityStrip: true,
  tabSleep: true,
  defaultMode: 'speed'
};

// -- DOM refs --
const tabStrip = document.getElementById('tab-strip');
const newTabBtn = document.getElementById('btn-new-tab');
const webviewContainer = document.getElementById('webview-container');
const addressInput = document.getElementById('address-input');
const securityIcon = document.getElementById('security-icon');
const localhostBadge = document.getElementById('localhost-badge');
const securityStrip = document.getElementById('security-strip');
const stripText = document.getElementById('strip-text');
const loadingBar = document.getElementById('loading-bar');
const modeToast = document.getElementById('mode-toast');
const suggestionBanner = document.getElementById('suggestion-banner');
const sgnText = document.getElementById('sgn-text');
const sgnApply = document.getElementById('sgn-apply');
const sgnDismiss = document.getElementById('sgn-dismiss');
const blockedBadge = document.getElementById('blocked-badge');
const dlBadge = document.getElementById('dl-badge');
const downloadsList = document.getElementById('downloads-list');

// -- Utility --
function generateTabId() { return ++tabCounter; }
function getTab(id) { return tabs.find(t => t.id === id); }
function getActiveTab() { return getTab(activeTabId); }

function extractHostname(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

function timeAgo(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  return Math.floor(s / 86400) + 'd ago';
}

// -- Loading bar --
let loadingInterval = null;
function startLoading() {
  loadingBar.style.width = '0%';
  loadingBar.classList.add('loading');
  let p = 0;
  clearInterval(loadingInterval);
  loadingInterval = setInterval(() => {
    p = Math.min(p + Math.random() * 15, 85);
    loadingBar.style.width = p + '%';
  }, 200);
}
function endLoading() {
  clearInterval(loadingInterval);
  loadingBar.style.width = '100%';
  setTimeout(() => {
    loadingBar.classList.remove('loading');
    loadingBar.style.width = '0%';
  }, 400);
}

// -- Mode helpers --
const MODE_ICONS = { speed: '\u26A1', shield: '\uD83D\uDEE1', ghost: '\uD83D\uDD75' };
const MODE_NAMES = { speed: 'Speed', shield: 'Shield', ghost: 'Ghost' };

// ── Shared Shield/Ghost Injection Content ──────────────────────────────────────
const SHIELD_CSS = `
  /* Generic ad containers */
  .ad,.ads,.ad-slot,.ad-unit,.adsbygoogle,.adsense,.advertisement,
  .banner-ad,.display-ad,.sponsored-content,.promo,[data-ad-client],[data-ad-slot],
  [id^="ad-"],[id*="-ad-"],[class*="GoogleAd"],[class*="dfp-"],
  iframe[src*="doubleclick"],iframe[src*="googlesyndication"],
  div[id*="google_ads_iframe"],ins.adsbygoogle,
  [href*="outbrain.com"],[href*="taboola.com"],
  #outbrain_widget,.taboola-widget,[id*="taboola"],
  .OUTBRAIN { display:none!important; }

  /* YouTube video player ads */
  .ytp-ad-overlay-container,.ytp-ad-text-overlay,.ytp-ad-overlay-slot,
  .ytp-ad-image-overlay,.ytp-ad-player-overlay,.ytp-ad-player-overlay-layout,
  #player-ads,.video-ads.ytp-ad-module,

  /* YouTube sponsored/promoted content in feeds */
  ytd-ad-slot-renderer,ytd-promoted-video-renderer,
  ytd-promoted-sparkles-web-renderer,ytd-in-feed-ad-layout-renderer,
  ytd-search-pyv-renderer,ytd-display-ad-renderer,.ytd-display-ad-renderer,
  ytd-companion-slot-renderer,ytd-action-companion-ad-renderer,
  ytd-rich-item-renderer:has(ytd-ad-slot-renderer),
  ytd-rich-item-renderer:has(ytd-promoted-sparkles-web-renderer),
  ytd-rich-item-renderer:has(ytd-in-feed-ad-layout-renderer),
  ytd-rich-item-renderer:has(.badge-style-type-ad),
  ytd-item-section-renderer:has(ytd-ad-slot-renderer),
  ytd-item-section-renderer:has(ytd-promoted-sparkles-web-renderer),
  ytd-compact-video-renderer:has(.badge-style-type-ad),
  ytd-video-renderer:has(.badge-style-type-ad),
  #ad-badge,.badge-style-type-ad,.ytd-ad-slot-renderer,

  /* YouTube banners */
  #masthead-ad,ytd-banner-promo-renderer,ytd-statement-banner-renderer,
  ytd-shelf-renderer[is-branded-query],

  /* Ad text overlays on video */
  .ytp-ad-text,.ytp-flyout-cta,.ytp-ad-clickable { display:none!important; }
`;

const YT_ADBLOCK_JS = `
  (function() {
    if (window.__cedtYTBlocker) return;
    window.__cedtYTBlocker = true;

    function skipAds() {
      try {
        // 1. Click skip button
        var skipBtns = ['.ytp-ad-skip-button','.ytp-skip-ad-button','.ytp-ad-skip-button-modern','[class*="ytp-skip-ad"]','.videoAdUiSkipButton'];
        for (var i=0; i<skipBtns.length; i++){
          var btn = document.querySelector(skipBtns[i]);
          if(btn && btn.offsetParent !== null) { btn.click(); return; }
        }

        // 2. Close overlay ads
        var overlayClose = document.querySelector('.ytp-ad-overlay-close-button');
        if(overlayClose && overlayClose.offsetParent !== null) { overlayClose.click(); }

        // 3. Remove Sponsored feed items entirely
        var badges = document.querySelectorAll('.badge-style-type-ad, ytd-ad-slot-renderer, [id^="ad-badge"], ytd-promoted-sparkles-web-renderer');
        for (var j=0; j<badges.length; j++) {
          var container = badges[j].closest('ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-item-section-renderer');
          if(container) container.remove();
          else badges[j].remove();
        }

        // 4. Speed-run or jump-to-end if ad is playing
        var video = document.querySelector('video');
        var player = document.getElementById('movie_player');
        var isAdPlaying = document.querySelector('.ad-showing') || (player && player.classList.contains('ad-showing'));
        
        if (video) {
          if (isAdPlaying) {
            video.muted = true;
            if(video.duration && isFinite(video.duration) && video.duration - video.currentTime > 0.5){
              video.currentTime = video.duration - 0.1;
            } else if (video.playbackRate < 16) {
              video.playbackRate = 16;
            }
          } else if (video.playbackRate >= 16) {
            video.playbackRate = 1; // restore if we speedran an ad
          }
        }

        // 5. Hide common ad containers
        ['ytd-ad-slot-renderer','ytd-promoted-video-renderer','ytd-in-feed-ad-layout-renderer','ytd-promoted-sparkles-web-renderer','ytd-banner-promo-renderer','#masthead-ad'].forEach(function(sel){
          document.querySelectorAll(sel).forEach(function(el){ el.remove(); });
        });
      } catch(e) {}
    }

    // Poll aggressively (200ms)
    setInterval(skipAds, 200);

    // Also catch DOM insertions
    new MutationObserver(skipAds).observe(document.documentElement, {childList: true, subtree: true});
  })();
`;

function showModeToast(mode) {
  modeToast.innerHTML = MODE_ICONS[mode] + ' <strong>' + MODE_NAMES[mode] + ' Mode</strong> activated';
  modeToast.classList.add('visible');
  setTimeout(() => modeToast.classList.remove('visible'), 2500);
}

function applyModeToBody(mode) {
  document.body.classList.remove('mode-speed', 'mode-shield', 'mode-ghost');
  document.body.classList.add('mode-' + mode);
}

function updateModeButtons(mode) {
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.className = 'mode-btn';
    if (btn.dataset.mode === mode) btn.classList.add('active-' + mode);
  });
}

// -- Mode Sync --
async function setTabMode(tabId, mode, fromWebview = false) {
  const tab = getTab(tabId);
  if (!tab) return;

  const oldMode = tab.mode;
  const isGhostTransition = (oldMode === 'ghost' && mode !== 'ghost') || (oldMode !== 'ghost' && mode === 'ghost');

  // Update local state and UI immediately (optimistic)
  tab.mode = mode;
  if (tabId === activeTabId) {
    updateModeButtons(mode);
    applyModeToBody(mode);
    if (!fromWebview) showModeToast(mode);
  }
  renderTabStrip();

  // If transitioning to/from Ghost mode, we must recreate the webview to change partitions
  if (isGhostTransition && tab.webview) {
    console.log(`[Shell] Recreating webview for tab ${tabId} due to Ghost partition switch.`);
    recreateWebview(tab);
  }

  // Sync to webview (standard messages)
  if (!fromWebview && tab.webview) {
    if (isGhostTransition) {
      tab.webview.addEventListener('dom-ready', () => {
        tab.webview.send('mode-change', mode);
      }, { once: true });
    } else {
      tab.webview.send('mode-change', mode);
    }
  }

  // Notify main process in background
  try {
    await window.api.setMode(tabId, mode);
  } catch (err) {
    console.error('[Shell] Failed to sync mode to main:', err);
  }
}

function recreateWebview(tab) {
  const oldWv = tab.webview;
  const currentUrl = oldWv.getURL();
  const parent = oldWv.parentNode;

  // Create replacement
  const newWv = createWebview(tab);
  newWv.classList.add('active'); // It's currently active if we are switching it

  // Navigate to current location
  newWv.src = currentUrl;

  // Cleanup old
  if (parent && oldWv) parent.removeChild(oldWv);
  tab.webview = newWv;

  if (tab.id === activeTabId) {
    switchToTab(tab.id); // Ensure focus and UI sync
  }
}

// -- Tab DOM --
function renderTabStrip() {
  tabStrip.querySelectorAll('.tab').forEach(el => el.remove());
  tabs.forEach(tab => {
    const el = document.createElement('div');
    el.className = 'tab' + (tab.id === activeTabId ? ' active' : '');
    el.dataset.tabId = tab.id;
    const faviconEl = tab.favicon
      ? '<img class="tab-favicon" src="' + tab.favicon + '" onerror="this.style.display=\'none\'" />'
      : '<span class="tab-favicon-placeholder">\uD83C\uDF10</span>';
    el.innerHTML = faviconEl +
      '<span class="tab-mode-icon">' + MODE_ICONS[tab.mode] + '</span>' +
      '<span class="tab-title">' + (tab.sleeping ? '\uD83D\uDCA4 ' : '') + escapeHtml(tab.title || 'New Tab') + '</span>' +
      '<span class="tab-close" data-close-tab="' + tab.id + '" title="Close tab">\u2715</span>';
    el.addEventListener('click', (e) => {
      if (e.target.dataset.closeTab) return;
      switchToTab(tab.id);
    });
    tabStrip.insertBefore(el, newTabBtn);
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// -- Webview creation --
function createWebview(tab) {
  const wv = document.createElement('webview');
  wv.className = 'tab-webview';
  wv.setAttribute('allowpopups', 'true');
  wv.setAttribute('webpreferences', 'contextIsolation=yes, nodeIntegration=no, javascript=yes');

  if (WEBVIEW_PRELOAD_URL) wv.setAttribute('preload', WEBVIEW_PRELOAD_URL);

  if (tab.mode === 'shield') {
    wv.setAttribute('useragent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
  }

  // GHOST ISOLATION: Use dedicated partition for Tor
  if (tab.mode === 'ghost') {
    wv.setAttribute('partition', 'persist:ghost');
  } else {
    wv.setAttribute('partition', 'persist:tab-' + tab.id);
  }
  webviewContainer.appendChild(wv);

  wv.addEventListener('did-start-loading', () => {
    if (tab.id === activeTabId) startLoading();
  });
  wv.addEventListener('did-stop-loading', () => {
    if (tab.id === activeTabId) endLoading();
  });
  wv.addEventListener('did-finish-load', () => {
    const url = wv.getURL();
    tab.url = url;
    if (tab.id === activeTabId) {
      updateAddressBar(url);
      scheduleStatsUpdate();
    }
    window.api.saveHistory({ url, title: tab.title || url });
  });
  wv.addEventListener('page-title-updated', (e) => {
    tab.title = e.title;
    renderTabStrip();
    if (tab.id === activeTabId) document.title = e.title + ' \u2014 CyberEDT';
  });
  wv.addEventListener('page-favicon-updated', (e) => {
    if (e.favicons && e.favicons.length > 0) {
      tab.favicon = e.favicons[0];
      renderTabStrip();
    }
  });
  wv.addEventListener('did-navigate', async (e) => {
    const url = e.url;
    tab.url = url;
    if (tab.id === activeTabId) {
      updateAddressBar(url);
      updateNavButtons();
      await onNavigation(tab, url);
    }
  });
  wv.addEventListener('did-navigate-in-page', (e) => {
    tab.url = e.url;
    if (tab.id === activeTabId) updateAddressBar(e.url);
  });
  wv.addEventListener('new-window', (e) => {
    e.preventDefault();
    createTab(e.url);
  });
  wv.addEventListener('did-fail-load', (e) => {
    if (e.errorCode === -3) return;
    if (tab.id === activeTabId) endLoading();
  });
  wv.addEventListener('context-menu', (e) => {
    console.log('[Shell] Webview Right-Click:', e.params);
    window.api.showContextMenu(e.params);
  });
  wv.addEventListener('dom-ready', () => {
    const mode = tab.mode;

    // ── Ghost fingerprint blocking ─────────────────────────────────────────
    if (mode === 'ghost') {
      wv.executeJavaScript(
        '(function(){try{' +
        'Object.defineProperty(window,"localStorage",{get:()=>null,configurable:true});' +
        'Object.defineProperty(window,"sessionStorage",{get:()=>null,configurable:true});' +
        'Object.defineProperty(navigator,"hardwareConcurrency",{get:()=>2,configurable:true});' +
        'Object.defineProperty(navigator,"platform",{get:()=>"Win32",configurable:true});' +
        '}catch(e){}})();'
      );
    }

    // ── Shield/Ghost: Cosmetic ad blocking CSS ─────────────────────────────
    if (mode === 'shield' || mode === 'ghost') {
      wv.insertCSS(`
        /* Generic ad containers */
        .ad,.ads,.ad-slot,.ad-unit,.adsbygoogle,.adsense,.advertisement,
        .banner-ad,.display-ad,.sponsored-content,.promo,[data-ad-client],[data-ad-slot],
        [id^="ad-"],[id*="-ad-"],[class*="GoogleAd"],[class*="dfp-"],
        iframe[src*="doubleclick"],iframe[src*="googlesyndication"],
        div[id*="google_ads_iframe"],ins.adsbygoogle,
        [href*="outbrain.com"],[href*="taboola.com"],
        #outbrain_widget,.taboola-widget,[id*="taboola"],
        .OUTBRAIN { display:none!important; }

        /* YouTube video player ads */
        .ytp-ad-overlay-container,.ytp-ad-text-overlay,.ytp-ad-overlay-slot,
        .ytp-ad-image-overlay,.ytp-ad-player-overlay,.ytp-ad-player-overlay-layout,
        #player-ads,.video-ads.ytp-ad-module,

        /* YouTube sponsored/promoted content in feeds */
        ytd-ad-slot-renderer,ytd-promoted-video-renderer,
        ytd-promoted-sparkles-web-renderer,ytd-in-feed-ad-layout-renderer,
        ytd-search-pyv-renderer,ytd-display-ad-renderer,.ytd-display-ad-renderer,
        ytd-companion-slot-renderer,ytd-action-companion-ad-renderer,
        ytd-rich-item-renderer:has(ytd-ad-slot-renderer),
        ytd-rich-item-renderer:has(ytd-promoted-sparkles-web-renderer),
        ytd-rich-item-renderer:has(ytd-in-feed-ad-layout-renderer),

        /* YouTube banners */
        #masthead-ad,ytd-banner-promo-renderer,ytd-statement-banner-renderer,
        ytd-shelf-renderer[is-branded-query],

        /* Ad text overlays on video */
        .ytp-ad-text,.ytp-flyout-cta,.ytp-ad-clickable { display:none!important; }
      `).catch(() => { });

      // ── YouTube video ad skipper (runs in page's real JS context) ────────
      const currentUrl = wv.getURL ? wv.getURL() : '';
      if (currentUrl.includes('youtube.com') || currentUrl.includes('youtu.be')) {
        wv.executeJavaScript(`
          (function() {
            if (window.__cedtYTBlocker) return;
            window.__cedtYTBlocker = true;

            function skipAds() {
              try {
                // 1. Click skip button (all known selector variants)
                var skipBtns = [
                  '.ytp-ad-skip-button',
                  '.ytp-skip-ad-button',
                  '.ytp-ad-skip-button-modern',
                  '[class*="ytp-skip-ad"]',
                  '.videoAdUiSkipButton'
                ];
                for (var i = 0; i < skipBtns.length; i++) {
                  var btn = document.querySelector(skipBtns[i]);
                  if (btn && btn.offsetParent !== null) { btn.click(); return; }
                }

                // 2. Close overlay ads
                var overlayClose = document.querySelector('.ytp-ad-overlay-close-button');
                if (overlayClose && overlayClose.offsetParent !== null) { overlayClose.click(); }

                // 3. Speed-run or jump-to-end if ad is playing
                var adPlaying = document.querySelector('.ad-showing');
                var video = document.querySelector('video');
                if (video && adPlaying) {
                  video.muted = true;
                  if (video.duration && isFinite(video.duration) && video.duration - video.currentTime > 0.5) {
                    video.currentTime = video.duration - 0.1;
                  } else if (video.playbackRate < 16) {
                    video.playbackRate = 16;
                  }
                } else if (video && video.playbackRate > 1) {
                  video.playbackRate = 1;
                }

                // 4. Remove ad elements from DOM entirely
                var adSelectors = [
                  'ytd-ad-slot-renderer',
                  'ytd-promoted-video-renderer',
                  'ytd-in-feed-ad-layout-renderer',
                  'ytd-promoted-sparkles-web-renderer',
                  'ytd-banner-promo-renderer',
                  '#masthead-ad'
                ];
                adSelectors.forEach(function(sel) {
                  document.querySelectorAll(sel).forEach(function(el) {
                    el.remove();
                  });
                });
              } catch(e) {}
            }

            // Poll every 200ms
            setInterval(skipAds, 200);

            // Also react to DOM mutations (YouTube is a SPA — new ads appear dynamically)
            var obs = new MutationObserver(skipAds);
            obs.observe(document.documentElement, { childList: true, subtree: true });
          })();
        `).catch(() => { });
      }
    }
  });


  // Intercept pseudo-navigation from homepage.html
  wv.addEventListener('did-start-navigation', async (e) => {
    if (e.url.startsWith('http://cedt.navigation.local/?url=')) {
      const targetUrl = decodeURIComponent(e.url.split('?url=')[1]);
      try { wv.stop(); } catch { }
      // We must check if activeTabId is correct for this wv, but navigateActive uses it.
      if (tab.id === activeTabId) {
        await navigateActive(targetUrl);
      } else {
        await navigateTab(tab.id, targetUrl);
      }
    }
  });

  // Mode change from homepage/webview
  wv.addEventListener('ipc-message', (e) => {
    if (e.channel === 'mode-changed') {
      const mode = e.args[0];
      setTabMode(tab.id, mode, true);
    }
  });

  // Re-inject YouTube ad skipper on SPA navigation (YouTube navigates without dom-ready)
  function reInjectYTBlocker(url) {
    const mode = tab.mode;
    if ((mode !== 'shield' && mode !== 'ghost')) return;
    if (!url || (!url.includes('youtube.com') && !url.includes('youtu.be'))) return;
    wv.executeJavaScript(`
      (function() {
        if (window.__cedtYTBlocker) return;
        window.__cedtYTBlocker = true;
        function skipAds() {
          try {
            var skipBtns = ['.ytp-ad-skip-button','.ytp-skip-ad-button','.ytp-ad-skip-button-modern','[class*="ytp-skip-ad"]','.videoAdUiSkipButton'];
            for (var i=0;i<skipBtns.length;i++){var btn=document.querySelector(skipBtns[i]);if(btn&&btn.offsetParent!==null){btn.click();return;}}
            var overlayClose=document.querySelector('.ytp-ad-overlay-close-button');
            if(overlayClose&&overlayClose.offsetParent!==null){overlayClose.click();}
            var adPlaying=document.querySelector('.ad-showing');
            var video=document.querySelector('video');
            if(video&&adPlaying){video.muted=true;if(video.duration&&isFinite(video.duration)&&video.duration-video.currentTime>0.5){video.currentTime=video.duration-0.1;}else if(video.playbackRate<16){video.playbackRate=16;}}
            else if(video&&video.playbackRate>1){video.playbackRate=1;}
            ['ytd-ad-slot-renderer','ytd-promoted-video-renderer','ytd-in-feed-ad-layout-renderer','ytd-promoted-sparkles-web-renderer','ytd-banner-promo-renderer','#masthead-ad'].forEach(function(sel){document.querySelectorAll(sel).forEach(function(el){el.remove();});});
          } catch(e) {}
        }
        setInterval(skipAds, 200);
        new MutationObserver(skipAds).observe(document.documentElement,{childList:true,subtree:true});
      })();
    `).catch(() => { });
  }

  wv.addEventListener('did-navigate', (e) => reInjectYTBlocker(e.url));
  wv.addEventListener('did-navigate-in-page', (e) => reInjectYTBlocker(e.url));

  tab.webview = wv;
  return wv;
}


// -- Navigation callback --
async function onNavigation(tab, url) {
  if (!url || url === 'about:blank' || url.startsWith('file://')) {
    clearSecurityStrip();
    suggestionBanner.classList.remove('visible');
    // Ensure the UI buttons still reflect the tab's persistent mode
    if (tab.id === activeTabId) {
      updateModeButtons(tab.mode);
      applyModeToBody(tab.mode);
    }
    return;
  }
  if (tab.sleeping) wakeTab(tab.id);

  // Resolve mode — only override the current tab mode if the source is
  // a site lock or auto-mode. Never auto-switch on manual/suggestion source.
  const modeResult = await window.api.resolveMode(tab.id, url);
  if (
    (modeResult.source === 'locked' || modeResult.source === 'auto') &&
    modeResult.mode !== tab.mode
  ) {
    tab.mode = modeResult.mode;
    await window.api.setMode(tab.id, modeResult.mode);
    if (tab.id === activeTabId) {
      updateModeButtons(tab.mode);
      applyModeToBody(tab.mode);
    }
    showModeToast(tab.mode);
  }

  // Suggestion
  if (modeResult.suggestion && tab.id === activeTabId) {
    showSuggestion(modeResult.suggestion, url);
  } else {
    suggestionBanner.classList.remove('visible');
  }

  if (tab.id === activeTabId) {
    updateSecurityIcon('scanning');
  }

  // LinkWall+ scan (Async with Google Safe Browsing)
  if (settings.linkwall) {
    const scan = await window.api.scanUrl(url);
    tab.riskScore = scan.score;
    tab.riskStatus = scan.status;

    if (tab.id === activeTabId) {
      updateSecurityIcon(scan.status);
      if (settings.securityStrip && scan.status !== 'safe') {
        showSecurityStrip(scan.status, scan.friendlyMessage);
      } else {
        clearSecurityStrip();
      }
    }

    if (scan.status === 'dangerous' && !url.includes('__cedt_bypass')) {
      const encoded = encodeURIComponent(url);
      const msg = encodeURIComponent(scan.friendlyMessage);
      const blockUrl = BLOCK_PAGE_URL + '?url=' + encoded + '&score=' + scan.score + '&msg=' + msg;
      if (tab.webview) tab.webview.src = blockUrl;
      return;
    }
  }

  await window.api.resetTabStats(tab.id);
  updateBlockedBadge();
  localhostBadge.classList.toggle('visible', isLocalUrl(url));
}

function isLocalUrl(url) {
  try {
    const u = new URL(url);
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '::1';
  } catch { return false; }
}

// -- Create / Switch / Close Tabs --
async function createTab(url, mode) {
  url = url || 'cyberedt://newtab';
  mode = mode || settings.defaultMode || 'speed';
  const id = generateTabId();
  const tab = { id, url: '', title: 'New Tab', mode, webview: null, favicon: null, sleeping: false, riskScore: 0, riskStatus: 'safe' };
  tabs.push(tab);

  // Sync mode to main (important for Ghost Proxy enforcement)
  await window.api.setMode(id, mode);

  const wv = createWebview(tab);
  tab.webview = wv;
  switchToTab(id);
  if (!url || url === 'cyberedt://newtab') {
    loadHomepage(id);
  } else {
    await navigateTab(id, url);
  }
  return id;
}

function switchToTab(id) {
  activeTabId = id;
  webviewContainer.querySelectorAll('.tab-webview').forEach(wv => wv.classList.remove('active'));
  const tab = getTab(id);
  if (tab && tab.webview) tab.webview.classList.add('active');
  renderTabStrip();
  if (tab) {
    updateAddressBar(tab.url);
    updateModeButtons(tab.mode);
    applyModeToBody(tab.mode);
    localhostBadge.classList.toggle('visible', isLocalUrl(tab.url));
    clearSecurityStrip();
    updateNavButtons();
    scheduleStatsUpdate();
  }
}

function closeTab(id) {
  const idx = tabs.findIndex(t => t.id === id);
  if (idx === -1) return;
  const tab = tabs[idx];
  window.api.removeTabMode(id);
  if (tab.webview) tab.webview.remove();
  tabs.splice(idx, 1);
  if (tabs.length === 0) { createTab(); return; }
  if (activeTabId === id) {
    const nextIdx = Math.min(idx, tabs.length - 1);
    switchToTab(tabs[nextIdx].id);
  } else {
    renderTabStrip();
  }
}

function duplicateTab(id) {
  const tab = getTab(id);
  if (tab) createTab(tab.url, tab.mode);
}

// -- Homepage --
function loadHomepage(tabId) {
  const tab = getTab(tabId);
  if (!tab) return;
  tab.url = HOME_PAGE_URL;
  tab.title = 'New Tab';
  tab.webview.src = HOME_PAGE_URL;
  updateAddressBar('');
  renderTabStrip();
}

// -- Navigation --
async function navigateTab(tabId, rawUrl) {
  const tab = getTab(tabId);
  if (!tab || !tab.webview) return;
  if (tabId === activeTabId) {
    updateSecurityIcon('scanning');
    startLoading();
  }

  // Ghost Mode Readiness Check
  const currentMode = tab.mode || settings.defaultMode;
  if (currentMode === 'ghost' && !rawUrl.startsWith('cyberedt://')) {
    const vpn = await window.api.getVpnStatus();
    if (vpn.status !== 'ready') {
      const connectUrl = await window.api.getTorConnectingUrl(rawUrl);
      tab.webview.src = connectUrl;
      if (tabId === activeTabId) endLoading();
      return;
    }
  }

  const result = await window.api.navigateResolve(rawUrl, tabId);

  if (result.url === 'cyberedt://newtab') {
    loadHomepage(tabId);
    if (tabId === activeTabId) endLoading();
    return;
  }

  // Store scan results for Shield Dashboard
  if (result.scan) {
    tab.riskScore = result.scan.score || 0;
    tab.riskStatus = result.scan.status || 'safe';
  } else {
    tab.riskScore = 0;
    tab.riskStatus = 'safe';
  }

  // Use the URL from resolve (could be a block/warn/search page)
  tab.webview.src = result.url;
  
  if (tabId === activeTabId) {
    let displayUrl = result.url;
    if (displayUrl.startsWith(SEARCH_PAGE_URL)) {
      try { displayUrl = new URL(displayUrl).searchParams.get('q') || ''; } catch {}
    }
    updateAddressBar(displayUrl);
    updateSecurityIcon(tab.riskStatus);
    endLoading();
  }
}

async function navigateActive(rawUrl) {
  if (!activeTabId) return;
  await navigateTab(activeTabId, rawUrl);
}

function updateAddressBar(url) {
  if (!url || url.startsWith('file:///')) {
    // If it's the search page, extract the query
    if (SEARCH_PAGE_URL && url.startsWith(SEARCH_PAGE_URL)) {
      try {
        const u = new URL(url);
        addressInput.value = u.searchParams.get('q') || '';
        return;
      } catch { }
    }
    // If it's any other internal file, or empty, clear the bar
    addressInput.value = '';
  } else {
    addressInput.value = url;
  }
  updateNavButtons();
}

function updateNavButtons() {
  const tab = getActiveTab();
  const btnBack = document.getElementById('btn-back');
  const btnForward = document.getElementById('btn-forward');
  if (!tab || !tab.webview) {
    btnBack.disabled = true;
    btnForward.disabled = true;
    return;
  }
  try {
    btnBack.disabled = !tab.webview.canGoBack();
    btnForward.disabled = !tab.webview.canGoForward();
  } catch { }
}

// -- Security UI --
function updateSecurityIcon(status) {
  const icons = {
    safe: '\uD83D\uDD12',
    suspicious: '\u26A0\uFE0F',
    dangerous: '\uD83D\uDEAB',
    scanning: '\uD83D\uDD0E' // Magnifying glass for scan state
  };
  securityIcon.textContent = icons[status] || '\uD83D\uDD12';
  securityIcon.className = 'security-icon ' + status;
}

function showSecurityStrip(status, message) {
  securityStrip.className = 'security-strip visible ' + status;
  securityStrip.classList.add('visible');
  stripText.textContent = message;
}

function clearSecurityStrip() {
  securityStrip.classList.remove('visible');
}

// -- Suggestion Banner --
let pendingSuggestionMode = null;

function showSuggestion(suggestedMode, url) {
  pendingSuggestionMode = suggestedMode;
  const modeMap = { shield: '\uD83D\uDEE1 Shield', ghost: '\uD83D\uDD75 Ghost', speed: '\u26A1 Speed' };
  sgnText.textContent = (modeMap[suggestedMode] || suggestedMode) + ' mode is recommended for this site.';
  suggestionBanner.classList.add('visible');
}

sgnApply.addEventListener('click', async () => {
  if (!pendingSuggestionMode || !activeTabId) return;
  const tab = getActiveTab();
  if (!tab) return;
  tab.mode = pendingSuggestionMode;
  await window.api.setMode(activeTabId, pendingSuggestionMode);
  updateModeButtons(pendingSuggestionMode);
  applyModeToBody(pendingSuggestionMode);
  showModeToast(pendingSuggestionMode);
  suggestionBanner.classList.remove('visible');
});
sgnDismiss.addEventListener('click', () => suggestionBanner.classList.remove('visible'));

// -- Stats --
function scheduleStatsUpdate() {
  clearInterval(statsUpdateTimer);
  statsUpdateTimer = setInterval(updateBlockedBadge, 2000);
}

async function updateBlockedBadge() {
  if (!activeTabId) return;
  const count = await window.api.getBlockedCount(activeTabId);
  if (count > 0) {
    blockedBadge.style.display = 'block';
    blockedBadge.textContent = count > 99 ? '99+' : count;
  } else {
    blockedBadge.style.display = 'none';
  }
}

async function refreshStatsPanel() {
  if (!activeTabId) return;
  const tab = getActiveTab();
  const mode = tab ? tab.mode : 'speed';

  // Fetch all stats in parallel
  const [ads, scripts, shieldStats, sessionTotals] = await Promise.all([
    window.api.getBlockedCount(activeTabId),
    window.api.getScriptBlockCount(activeTabId),
    window.api.getShieldStats ? window.api.getShieldStats(activeTabId) : { adsBlocked: 0, trackersBlocked: 0, dataSaved: 0 },
    window.api.getShieldTotalStats ? window.api.getShieldTotalStats() : { adsBlocked: 0, trackersBlocked: 0, dataSaved: 0 }
  ]);

  // This Tab
  const el = (id) => document.getElementById(id);
  if (el('stat-ads')) el('stat-ads').textContent = shieldStats.adsBlocked || ads;
  if (el('stat-trackers')) el('stat-trackers').textContent = shieldStats.trackersBlocked || 0;
  if (el('stat-threats')) el('stat-threats').textContent = shieldStats.threatsBlocked || 0;
  if (el('stat-scripts')) el('stat-scripts').textContent = scripts;
  if (el('stat-data-saved')) el('stat-data-saved').textContent = formatBytes(shieldStats.dataSaved || 0);

  // Threat level
  const riskPct = tab ? (tab.riskScore || 0) : 0;
  if (el('stat-status')) el('stat-status').textContent = tab ? (tab.riskStatus || 'safe') : '–';
  if (el('stat-risk-fill')) el('stat-risk-fill').style.width = riskPct + '%';

  // Session totals
  if (el('total-ads')) el('total-ads').textContent = sessionTotals.adsBlocked;
  if (el('total-trackers')) el('total-trackers').textContent = sessionTotals.trackersBlocked;
  if (el('total-threats')) el('total-threats').textContent = sessionTotals.threatsBlocked;
  if (el('total-data')) el('total-data').textContent = formatBytes(sessionTotals.dataSaved);

  // Protection ring
  const protections = getActiveProtections(mode);
  const pct = Math.round((protections.filter(p => p.on).length / protections.length) * 100);
  updateShieldRing(pct);
  if (el('shield-pct')) el('shield-pct').textContent = pct + '%';
  renderActiveProtections(protections);

  // Site lock
  const hostname = tab ? extractHostname(tab.url) : '';
  if (el('lock-site-label')) el('lock-site-label').textContent = hostname || 'No site loaded';
  const lock = hostname ? await window.api.getSiteLock(hostname) : null;
  if (el('lock-site-sub')) el('lock-site-sub').textContent = lock ? 'Locked to ' + MODE_NAMES[lock] + ' mode' : 'No lock set';
  if (el('lock-mode-select')) el('lock-mode-select').value = lock || '';
}

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return (bytes || 0) + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

function getActiveProtections(mode) {
  return [
    { label: 'Ad Blocker', on: mode !== 'speed', icon: '🚫' },
    { label: 'Tracker Blocking', on: mode !== 'speed', icon: '👁' },
    { label: 'Ping / Beacon Block', on: mode !== 'speed', icon: '📡' },
    { label: 'YouTube Ad Skip', on: mode !== 'speed', icon: '▶' },
    { label: 'Cosmetic Filtering', on: mode !== 'speed', icon: '🎭' },
    { label: 'HTTPS Enforcement', on: settings.httpsEnforce, icon: '🔒' },
    { label: 'LinkWall+ Scanning', on: settings.linkwall, icon: '🔍' },
    { label: 'Ghost Privacy Layer', on: mode === 'ghost', icon: '🕵' },
    { label: 'Tor Routing', on: mode === 'ghost', icon: '🧅' },
  ];
}

function renderActiveProtections(protections) {
  const list = document.getElementById('shield-active-list');
  if (!list) return;
  list.innerHTML = protections.map(p => `
    <div class="shield-prot-item ${p.on ? 'prot-on' : 'prot-off'}">
      <span class="prot-icon">${p.icon}</span>
      <span class="prot-label">${p.label}</span>
      <span class="prot-badge">${p.on ? '✓ ON' : 'OFF'}</span>
    </div>
  `).join('');
}

function updateShieldRing(pct) {
  const circle = document.getElementById('shield-ring-fill');
  if (!circle) return;
  const r = 50;
  const circumference = 2 * Math.PI * r;
  const offset = circumference - (pct / 100) * circumference;
  circle.style.strokeDasharray = circumference;
  circle.style.strokeDashoffset = offset;
  // Color: red→orange→green based on pct
  const hue = Math.round(pct * 1.2); // 0→red, 100→green
  circle.style.stroke = `hsl(${hue}, 90%, 55%)`;
}


// -- Tab Sleep --
const SLEEP_TIMEOUT_MS = 5 * 60 * 1000;
const sleepTimers = new Map();

function scheduleSleep(tabId) {
  if (!settings.tabSleep) return;
  clearTimeout(sleepTimers.get(tabId));
  const timer = setTimeout(() => sleepTab(tabId), SLEEP_TIMEOUT_MS);
  sleepTimers.set(tabId, timer);
}

function sleepTab(id) {
  const tab = getTab(id);
  if (!tab || id === activeTabId) return;
  tab.sleeping = true;
  if (tab.webview) {
    try { tab.webview.executeJavaScript('document.dispatchEvent(new Event("visibilitychange"))'); } catch { }
  }
  renderTabStrip();
}

function wakeTab(id) {
  const tab = getTab(id);
  if (!tab || !tab.sleeping) return;
  tab.sleeping = false;
  scheduleSleep(id);
  renderTabStrip();
}

// -- Ghost Wipe --
async function performGhostWipe() {
  const overlay = document.getElementById('wipe-overlay');
  const wipeText = document.getElementById('wipe-text');
  const wipeSub = document.getElementById('wipe-sub');
  const particles = document.getElementById('wipe-particles');

  particles.innerHTML = '';
  const colors = ['#c084fc', '#a855f7', '#7c3aed', '#6d28d9', '#fff'];
  for (let i = 0; i < 60; i++) {
    const p = document.createElement('div');
    p.className = 'particle';
    const size = 4 + Math.random() * 10;
    p.style.cssText =
      'width:' + size + 'px;height:' + size + 'px;' +
      'background:' + colors[Math.floor(Math.random() * colors.length)] + ';' +
      'left:' + Math.random() * 100 + '%;' +
      'top:' + Math.random() * 80 + '%;' +
      'animation-delay:' + Math.random() * 0.8 + 's;' +
      'animation-duration:' + (1.2 + Math.random()) + 's;';
    particles.appendChild(p);
  }

  overlay.classList.add('active');
  overlay.style.transition = 'opacity 0.5s';
  overlay.style.opacity = '0';
  setTimeout(() => { overlay.style.opacity = '1'; }, 10);

  wipeText.textContent = 'Wiping all data\u2026';
  wipeSub.textContent = '';

  const steps = ['Clearing cookies\u2026', 'Clearing cache\u2026', 'Removing history\u2026', 'Wiping storage\u2026', 'Erasing sessions\u2026'];
  for (let i = 0; i < steps.length; i++) {
    await new Promise(r => setTimeout(r, 350));
    wipeSub.textContent = steps[i];
  }

  const result = await window.api.ghostWipe();
  await new Promise(r => setTimeout(r, 400));

  wipeText.textContent = result.success ? 'You are now invisible.' : 'Partial wipe completed.';
  wipeSub.textContent = result.success ? '\uD83D\uDD75\uFE0F All traces removed.' : 'Some items could not be cleared.';

  await new Promise(r => setTimeout(r, 2500));
  overlay.style.opacity = '0';
  await new Promise(r => setTimeout(r, 500));
  overlay.classList.remove('active');
  overlay.style.opacity = '1';
  closePanel('stats-overlay');
}

// -- Panel helpers --
function openPanel(id) { document.getElementById(id).classList.add('visible'); }
function closePanel(id) { document.getElementById(id).classList.remove('visible'); }
function togglePanel(id) { document.getElementById(id).classList.toggle('visible'); }

function closePanelOnOverlayClick(panelId) {
  document.getElementById(panelId).addEventListener('click', (e) => {
    if (e.target === document.getElementById(panelId)) closePanel(panelId);
  });
}

// -- History --
async function renderHistory() {
  const list = document.getElementById('history-list');
  list.innerHTML = '';
  const hist = await window.api.loadHistory();
  if (!hist.length) {
    list.innerHTML = '<div style="color:var(--text-dim);font-size:13px;text-align:center;padding:20px">No history yet</div>';
    return;
  }
  hist.slice(0, 50).forEach(entry => {
    const item = document.createElement('div');
    item.className = 'hist-item';
    item.innerHTML =
      '<span class="hist-favicon">\uD83C\uDF10</span>' +
      '<div class="hist-info">' +
      '<div class="hist-title">' + escapeHtml(entry.title || entry.url) + '</div>' +
      '<div class="hist-url">' + escapeHtml(entry.url) + '</div>' +
      '</div>' +
      '<span class="hist-time">' + timeAgo(entry.timestamp) + '</span>';
    item.addEventListener('click', () => {
      navigateActive(entry.url);
      closePanel('history-overlay');
    });
    list.appendChild(item);
  });
}

// -- Settings sync --
function syncSettingsToggles() {
  const t = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('on', val);
  };
  t('toggle-automode', settings.autoMode);
  t('toggle-https', settings.httpsEnforce);
  t('toggle-linkwall', settings.linkwall);
  t('toggle-secstrip', settings.securityStrip);
  t('toggle-tabsleep', settings.tabSleep);
}

function bindToggle(id, key, callback) {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener('click', () => {
    settings[key] = !settings[key];
    el.classList.toggle('on', settings[key]);
    if (window.api && window.api.saveSettings) {
      window.api.saveSettings({ [key]: settings[key] });
    }
    if (callback) callback(settings[key]);
  });
}

// -- Event Binding --
function bindAllEvents() {
  // Window controls
  document.getElementById('btn-close').addEventListener('click', () => window.api.close());
  document.getElementById('btn-min').addEventListener('click', () => window.api.minimize());
  document.getElementById('btn-max').addEventListener('click', () => window.api.maximize());

  // New tab
  newTabBtn.addEventListener('click', () => createTab());
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.key === 't') { e.preventDefault(); createTab(); }
    if (e.ctrlKey && e.key === 'w') { e.preventDefault(); if (activeTabId) closeTab(activeTabId); }
    if (e.ctrlKey && e.key === 'l') { e.preventDefault(); addressInput.select(); }
    if (e.key === 'F5') { const t = getActiveTab(); if (t && t.webview) t.webview.reload(); }
    if (e.altKey && e.key === 'ArrowLeft') { const t = getActiveTab(); if (t && t.webview && t.webview.canGoBack()) t.webview.goBack(); }
    if (e.altKey && e.key === 'ArrowRight') { const t = getActiveTab(); if (t && t.webview && t.webview.canGoForward()) t.webview.goForward(); }
  });

  // Tab strip events
  tabStrip.addEventListener('click', (e) => {
    const closeBtn = e.target.closest('[data-close-tab]');
    if (closeBtn) closeTab(parseInt(closeBtn.dataset.closeTab));
  });
  tabStrip.addEventListener('dblclick', (e) => {
    const tabEl = e.target.closest('.tab');
    if (tabEl) duplicateTab(parseInt(tabEl.dataset.tabId));
  });

  // Address bar
  addressInput.addEventListener('keydown', async (e) => {
    if (e.key === 'Enter') {
      const val = addressInput.value.trim();
      if (val) await navigateActive(val);
    }
    if (e.key === 'Escape') addressInput.blur();
  });
  addressInput.addEventListener('focus', () => addressInput.select());

  // Nav buttons
  document.getElementById('btn-back').addEventListener('click', () => {
    const t = getActiveTab();
    if (t && t.webview && t.webview.canGoBack()) t.webview.goBack();
  });
  document.getElementById('btn-forward').addEventListener('click', () => {
    const t = getActiveTab();
    if (t && t.webview && t.webview.canGoForward()) t.webview.goForward();
  });
  document.getElementById('btn-reload').addEventListener('click', () => {
    const t = getActiveTab();
    if (t && t.webview) t.webview.reload();
  });
  document.getElementById('btn-home').addEventListener('click', () => {
    if (activeTabId) loadHomepage(activeTabId);
  });

  // Mode switcher
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const mode = btn.dataset.mode;
      if (activeTabId) {
        await setTabMode(activeTabId, mode);

        // If switching to Ghost, ensure Tor readiness
        if (mode === 'ghost') {
          const vpn = await window.api.getVpnStatus();
          if (vpn.status !== 'ready') {
            const tab = getTab(activeTabId);
            if (tab && tab.url && !tab.url.startsWith('cyberedt://')) {
              navigateActive(tab.url); // Triggers the Tor connection HUD
            }
          }
        }
      }
    });
  });

  // Security strip close
  document.getElementById('strip-close').addEventListener('click', clearSecurityStrip);

  // Stats panel
  document.getElementById('btn-stats').addEventListener('click', async () => {
    togglePanel('stats-overlay');
    await refreshStatsPanel();
  });
  document.getElementById('close-stats').addEventListener('click', () => closePanel('stats-overlay'));
  closePanelOnOverlayClick('stats-overlay');

  // Site lock
  document.getElementById('lock-mode-select').addEventListener('change', async (e) => {
    const tab = getActiveTab();
    if (!tab) return;
    const hostname = extractHostname(tab.url);
    if (!hostname) return;
    const val = e.target.value;
    if (val) {
      await window.api.lockSite(hostname, val);
      document.getElementById('lock-site-sub').textContent = 'Locked to ' + MODE_NAMES[val] + ' mode';
    } else {
      await window.api.unlockSite(hostname);
      document.getElementById('lock-site-sub').textContent = 'No lock set';
    }
  });

  // Ghost Wipe
  document.getElementById('ghost-wipe-btn').addEventListener('click', () => {
    closePanel('stats-overlay');
    performGhostWipe();
  });

  // Settings panel
  document.getElementById('btn-settings').addEventListener('click', () => {
    syncSettingsToggles();
    togglePanel('settings-overlay');
  });
  document.getElementById('close-settings').addEventListener('click', () => closePanel('settings-overlay'));
  closePanelOnOverlayClick('settings-overlay');

  // Downloads panel
  document.getElementById('btn-downloads').addEventListener('click', async () => {
    togglePanel('downloads-overlay');
    const dls = await window.api.getDownloads();
    renderDownloadsList(dls);
  });
  document.getElementById('close-downloads').addEventListener('click', () => closePanel('downloads-overlay'));
  closePanelOnOverlayClick('downloads-overlay');

  bindToggle('toggle-automode', 'autoMode', (v) => window.api.setAutoMode(v));
  bindToggle('toggle-https', 'httpsEnforce');
  bindToggle('toggle-linkwall', 'linkwall');
  bindToggle('toggle-secstrip', 'securityStrip');
  bindToggle('toggle-tabsleep', 'tabSleep');

  // History panel
  document.getElementById('btn-history').addEventListener('click', async () => {
    togglePanel('history-overlay');
    await renderHistory();
  });
  document.getElementById('close-history').addEventListener('click', () => closePanel('history-overlay'));
  closePanelOnOverlayClick('history-overlay');

  document.getElementById('clear-history-btn').addEventListener('click', async () => {
    await window.api.ghostWipe();
    renderHistory();
  });

  // Window state
  window.api.on('window-state', (state) => {
    document.getElementById('btn-max').title = state === 'maximized' ? 'Restore' : 'Maximize';
  });

  // Downloads listener
  window.api.onDownloadUpdate((list) => {
    const active = list.filter(d => d.state === 'progressing').length;
    if (active > 0) {
      dlBadge.textContent = active;
      dlBadge.style.display = 'block';
    } else {
      dlBadge.style.display = 'none';
    }
    renderDownloadsList(list);
  });

  // Tor / VPN Signaling
  window.api.onVpnStatus((payload) => {
    // payload: { status, progress, message }
    const ghostBtn = document.querySelector('[data-mode="ghost"]');
    if (!ghostBtn) return;

    if (payload.status === 'ready') {
      ghostBtn.innerHTML = '🕵 Ghost';
      ghostBtn.classList.remove('connecting', 'error');
    } else if (payload.status === 'connecting') {
      ghostBtn.innerHTML = `🕵 ${payload.progress}%`;
      ghostBtn.classList.add('connecting');
    } else if (payload.status === 'error') {
      ghostBtn.innerHTML = '🕵 Offline';
      ghostBtn.classList.add('error');
      console.error('[Tor Error]', payload.message);
    }
  });
}

// -- Init --
async function init() {
  // Resolve special page URLs from preload (uses __dirname safely in Node context)
  BLOCK_PAGE_URL = window.api.getBlockPageUrl();
  WARN_PAGE_URL = window.api.getWarnPageUrl();
  HOME_PAGE_URL = window.api.getHomePageUrl();
  SEARCH_PAGE_URL = window.api.getSearchPageUrl();
  WEBVIEW_PRELOAD_URL = window.api.getWebviewPreloadUrl();

  // Load persistent settings
  if (window.api && window.api.getSettings) {
    const saved = await window.api.getSettings();
    Object.assign(settings, saved);
    // Sync autoMode to main process so modeController matches persisted state
    if (window.api.setAutoMode) {
      window.api.setAutoMode(!!settings.autoMode);
    }
  }

  // Handle navigation from homepage postMessage
  window.addEventListener('message', async (e) => {
    if (e.data && e.data.type === 'navigate' && e.data.url) {
      await navigateActive(e.data.url);
    }
  });

  bindAllEvents();
  syncSettingsToggles();

  // ── Native Menu Event Listeners ───────────────────────────────────────────
  window.api.onTabNew((url) => createTab(url));
  window.api.onNavBack(() => {
    const tab = getTab(activeTabId);
    if (tab && tab.webview && tab.webview.canGoBack()) tab.webview.goBack();
  });
  window.api.onNavForward(() => {
    const tab = getTab(activeTabId);
    if (tab && tab.webview && tab.webview.canGoForward()) tab.webview.goForward();
  });
  window.api.onNavReload(() => {
    const tab = getTab(activeTabId);
    if (tab && tab.webview) tab.webview.reload();
  });
  window.api.onImageCopy((url) => { /* Handled in Main */ });
  window.api.onImageSave((url) => { /* Handled in Main */ });

  // ── Init ──────────────────────────────────────────────────────────────────
  await createTab();
}

function isLocalUrl(url) {
  try {
    const u = new URL(url.includes('://') ? url : 'http://' + url);
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  } catch { return false; }
}

function renderDownloadsList(list) {
  if (!downloadsList) return;
  if (!list.length) {
    downloadsList.innerHTML = '<div style="color:var(--text-dim); font-size:13px; text-align:center; padding:40px 20px;">No downloads recently.</div>';
    return;
  }

  downloadsList.innerHTML = list.map(dl => {
    const progress = dl.total > 0 ? Math.floor((dl.received / dl.total) * 100) : 0;
    const progressStr = dl.state === 'progressing' ? `${progress}%` : (dl.state === 'completed' ? 'Done' : dl.state);

    return `
      <div class="dl-item">
        <div class="dl-header">
          <span class="dl-name" title="${dl.name}">${dl.name}</span>
          <span class="dl-risk-badge ${dl.risk}">${dl.risk} Risk</span>
        </div>
        <div class="dl-progress-container">
          <div class="dl-progress-fill" style="width: ${dl.state === 'completed' ? '100%' : progress}%"></div>
        </div>
        <div class="dl-footer">
          <span>${progressStr}</span>
          <div class="dl-actions">
            ${dl.state === 'completed' ? `<span class="dl-action" onclick="window.api.openDownload('${dl.path.replace(/\\/g, '\\\\')}')">Open File</span>` : ''}
            <span class="dl-action" style="color:var(--text-dim); opacity:0.6" onclick="window.api.scanUrl('${dl.url}')">Rescan</span>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

init();
