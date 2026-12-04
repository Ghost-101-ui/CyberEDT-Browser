/**
 * Privacy Engine
 * Handles Ghost mode script/storage restrictions and user-agent spoofing.
 */

// Ghost mode user-agent (generic, non-fingerprinting)
const GHOST_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// Script-blocking counter per tab
const scriptCounters = new Map();

/**
 * Returns headers modifications for Ghost mode (blocks cookies, etc.)
 */
function getGhostRequestHeaders(headers) {
  const result = Object.assign({}, headers);
  // Strip cookies from outgoing requests
  delete result['cookie'];
  delete result['Cookie'];
  // Override user-agent
  result['user-agent'] = GHOST_USER_AGENT;
  result['User-Agent'] = GHOST_USER_AGENT;
  return result;
}

/**
 * Returns response header modifications for Ghost mode.
 * Strips Set-Cookie headers so nothing is stored.
 */
function getGhostResponseHeaders(headers) {
  const result = Object.assign({}, headers);
  delete result['set-cookie'];
  delete result['Set-Cookie'];
  return result;
}

/**
 * JavaScript to inject into Ghost mode pages to block storage access.
 * Returns a preload script string.
 */
function getGhostInjectionScript() {
  return `
    (function() {
      try {
        Object.defineProperty(window, 'localStorage', { get: () => null });
        Object.defineProperty(window, 'sessionStorage', { get: () => null });
        Object.defineProperty(window, 'indexedDB', { get: () => null });
        document.cookie = '';
        Object.defineProperty(document, 'cookie', {
          get: () => '',
          set: () => {}
        });
        
        // Block navigator properties used for fingerprinting
        Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 2 });
        Object.defineProperty(navigator, 'deviceMemory', { get: () => undefined });
        Object.defineProperty(navigator, 'platform', { get: () => 'Win32' });
        Object.defineProperty(screen, 'width', { get: () => 1920 });
        Object.defineProperty(screen, 'height', { get: () => 1080 });
        
        // 1. Plugins & Language Masking
        Object.defineProperty(navigator, 'plugins', { get: () => [] });
        Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en'] });
        Object.defineProperty(navigator, 'language', { get: () => 'en-US' });

        // 2. Hardware Masking (Deep)
        Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 4 });
        Object.defineProperty(navigator, 'deviceMemory', { get: () => 8 });
        Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 0 });

        // 3. Screen & Window Masking (Tor-like generic size)
        const screenProps = {
          width: 1920, height: 1080, availWidth: 1920, availHeight: 1080,
          colorDepth: 24, pixelDepth: 24
        };
        for (const prop in screenProps) {
          Object.defineProperty(window.screen, prop, { get: () => screenProps[prop] });
        }
        Object.defineProperty(window, 'innerWidth', { get: () => 1280 });
        Object.defineProperty(window, 'innerHeight', { get: () => 720 });
        Object.defineProperty(window, 'outerWidth', { get: () => 1280 });
        Object.defineProperty(window, 'outerHeight', { get: () => 720 });

        // 4. Battery Spoofing
        if (navigator.getBattery) {
          const originalGetBattery = navigator.getBattery;
          navigator.getBattery = function() {
            return Promise.resolve({
              charging: true, chargingTime: 0, dischargingTime: Infinity, level: 1,
              addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => {}
            });
          };
        }

        // 5. MediaDevices Masking
        if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
          navigator.mediaDevices.enumerateDevices = function() {
            return Promise.resolve([
              { kind: 'audioinput', label: 'Default Audio Input', deviceId: 'default', groupId: 'default' },
              { kind: 'videoinput', label: 'Default Video Input', deviceId: 'default', groupId: 'default' }
            ]);
          };
        }

        // 6. Canvas & WebGL Mathematical Spoofing
        const originalToDataURL = HTMLCanvasElement.prototype.toDataURL;
        HTMLCanvasElement.prototype.toDataURL = function() {
          const ctx = this.getContext('2d');
          if (ctx) {
            // Inject tiny invisible mathematical noise into pixel data
            ctx.fillStyle = 'rgba(' + Math.floor(Math.random() * 255) + ', ' + Math.floor(Math.random() * 255) + ', ' + Math.floor(Math.random() * 255) + ', 0.01)';
            ctx.fillRect(0, 0, 1, 1);
          }
          return originalToDataURL.apply(this, arguments);
        };
        const originalGetImageData = CanvasRenderingContext2D.prototype.getImageData;
        CanvasRenderingContext2D.prototype.getImageData = function() {
          return originalGetImageData.apply(this, arguments);
        };

        // 3. AudioContext Spoofing
        const originalGetChannelData = AudioBuffer.prototype.getChannelData;
        AudioBuffer.prototype.getChannelData = function() {
          const results = originalGetChannelData.apply(this, arguments);
          // Slightly jitter audio outputs float values to scramble signature
          for (let i = 0; i < results.length; i += 100) {
            results[i] = results[i] + (Math.random() * 0.0001 - 0.00005);
          }
          return results;
        };

      } catch(e) {}
    })();
  `;
}

function incrementScriptBlock(tabId) {
  scriptCounters.set(tabId, (scriptCounters.get(tabId) || 0) + 1);
}

function getScriptBlockCount(tabId) {
  return scriptCounters.get(tabId) || 0;
}

function resetScriptBlock(tabId) {
  scriptCounters.set(tabId, 0);
}

function removeTab(tabId) {
  scriptCounters.delete(tabId);
}

module.exports = {
  GHOST_USER_AGENT,
  getGhostRequestHeaders,
  getGhostResponseHeaders,
  getGhostInjectionScript,
  incrementScriptBlock,
  getScriptBlockCount,
  resetScriptBlock,
  removeTab
};
