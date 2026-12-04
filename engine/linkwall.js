const API_KEY = 'AIzaSyDGyoqb6_70pD8dTwymguz1QNvBr1Ltfpc';
const shieldEngine = require('./shieldEngine');

const DANGEROUS_KEYWORDS = [
  'paypa1','paypai','g00gle','micros0ft','arnazon','amaz0n','loginverify',
  'secure-update','account-verify','banking-secure','signin-verify','ebay1',
  'netflix-verify','appleid-verify','password-reset-secure','verify-account',
  'update-billing','confirm-identity','suspicious-activity','unusual-login',
  'free-bitcoin','crypto-airdrop','wallet-claim','prize-winner','you-won',
  'click-here-now','limited-time-offer','act-now','100percent-free'
];

const SUSPICIOUS_TLDS = [
  '.xyz','.tk','.ml','.ga','.cf','.gq','.pw','.cc','.top','.work',
  '.click','.link','.download','.zip','.review','.country','.kim',
  '.science','.accountant','.loan','.men','.date','.faith','.racing'
];

const SAFE_DOMAINS = new Set([
  'google.com','youtube.com','github.com','stackoverflow.com','wikipedia.org',
  'mozilla.org','microsoft.com','apple.com','amazon.com','twitter.com',
  'x.com','linkedin.com','reddit.com','instagram.com','facebook.com',
  'npmjs.com','nodejs.org','electronjs.org','cloudflare.com','fastly.com',
  'akamai.com','netlify.com','vercel.com','heroku.com','aws.amazon.com',
  'azure.microsoft.com','localhost','127.0.0.1'
]);

const IP_PATTERN = /^(\d{1,3}\.){3}\d{1,3}$/;
const PUNYCODE_PATTERN = /xn--/i;
const EXCESSIVE_SUBDOMAIN = /([a-z0-9-]+\.){4,}/i;
const URL_SHORTENERS = ['bit.ly','tinyurl.com','t.co','goo.gl','ow.ly','short.link','rb.gy','cutt.ly'];

function extractHostname(url) {
  try {
    const u = new URL(url.startsWith('http') ? url : 'https://' + url);
    return u.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return url.toLowerCase();
  }
}

function getRootDomain(hostname) {
  const parts = hostname.split('.');
  if (parts.length >= 2) return parts.slice(-2).join('.');
  return hostname;
}

async function checkGoogleSafeBrowsing(url) {
  if (!url || url.startsWith('cyberedt://') || url === 'about:blank') return false;
  
  try {
    const fetch = (await import('node-fetch')).default;
    const body = {
      client: { clientId: 'cyberedt-browser', clientVersion: '1.0.0' },
      threatInfo: {
        threatTypes: [
          'MALWARE', 
          'SOCIAL_ENGINEERING', 
          'UNWANTED_SOFTWARE', 
          'POTENTIALLY_HARMFUL_APPLICATION'
        ],
        platformTypes: ['ANY_PLATFORM'],
        threatEntryTypes: ['URL'],
        threatEntries: [{ url }]
      }
    };

    const response = await fetch(`https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    
    const data = await response.json();
    return data && data.matches && data.matches.length > 0;
  } catch (err) {
    console.warn('[LinkWall] External API scan failed (fallback to heuristics):', err.message);
    return false;
  }
}

/**
 * @param {string} url
 * @param {boolean} deep - Perform deep scan via API (false for search results)
 * @param {string} tabId - Optional tabId for stat recording
 * @returns {Promise<{ score: number, status: 'safe'|'suspicious'|'dangerous', reasons: string[], friendlyMessage: string }>}
 */
async function scanUrl(url, deep = true, tabId = null) {
  if (!url || url === 'about:blank' || url.startsWith('cyberedt://')) {
    return { score: 0, status: 'safe', reasons: [], friendlyMessage: 'This page is safe.' };
  }

  // 1. Initial heuristic scan (synchronous logic)
  const results = performHeuristicScan(url);
  
  // 2. Perform external verification if deep check is requested
  if (deep) {
    const isMalicious = await checkGoogleSafeBrowsing(url);
    if (isMalicious) {
      results.score = Math.max(results.score, 95);
      results.status = 'dangerous';
      results.reasons.unshift('Identified as a malicious link by Google Safe Browsing');
      results.friendlyMessage = 'Warning: This site is flagged for phishing or malware by regional threat databases. Access has been restricted.';
    }
  }

  // Record threats in Shield stats
  if (tabId && (results.status === 'dangerous' || results.status === 'suspicious')) {
    shieldEngine.recordThreat(tabId);
  }

  return results;
}

function performHeuristicScan(url) {
  let score = 0;
  const reasons = [];

  const hostname = extractHostname(url);
  const root = getRootDomain(hostname);

  // Trusted domain – fast-path
  if (SAFE_DOMAINS.has(root) || SAFE_DOMAINS.has(hostname)) {
    return { score: 0, status: 'safe', reasons: ['Trusted domain'], friendlyMessage: 'This site is trusted and safe.' };
  }

  // Phishing / dangerous keywords in hostname
  const hostnameForKeyword = hostname.replace(/\./g, '');
  for (const kw of DANGEROUS_KEYWORDS) {
    if (hostnameForKeyword.includes(kw) || hostname.includes(kw)) {
      score += 45;
      reasons.push(`Suspicious keyword detected: "${kw}"`);
      break;
    }
  }

  // Suspicious TLD
  for (const tld of SUSPICIOUS_TLDS) {
    if (hostname.endsWith(tld)) {
      score += 20;
      reasons.push(`High-risk domain extension (${tld})`);
      break;
    }
  }

  // Raw IP address – often phishing
  if (IP_PATTERN.test(hostname)) {
    score += 35;
    reasons.push('Site uses a raw IP address instead of a domain name');
  }

  // Punycode (IDN homograph attack)
  if (PUNYCODE_PATTERN.test(hostname)) {
    score += 30;
    reasons.push('Domain uses special characters that mimic real domains');
  }

  // Excessive subdomains
  if (EXCESSIVE_SUBDOMAIN.test(hostname)) {
    score += 15;
    reasons.push('Unusually deep subdomain structure');
  }

  // URL shortener
  if (URL_SHORTENERS.includes(root)) {
    score += 20;
    reasons.push('URL shortened – destination unknown');
  }

  // No HTTPS
  if (url.startsWith('http://') && !hostname.includes('localhost') && hostname !== '127.0.0.1') {
    score += 15;
    reasons.push('Connection is not encrypted (HTTP)');
  }

  // NEW: Short Path Redirect Pattern (e.g. tainer.fr/ov/)
  try {
    const u = new URL(url.startsWith('http') ? url : 'https://' + url);
    const path = u.pathname;
    if (path !== '/' && path.length <= 4 && !SAFE_DOMAINS.has(root)) {
        score += 25; // Significant boost for short paths on unknown domains
        reasons.push('Unusually short path/redirect pattern on generic domain');
    }
  } catch {}

  // Long hostname (often obfuscating)
  if (hostname.length > 50) {
    score += 10;
    reasons.push('Unusually long domain name');
  }

  // Multiple hyphens – typosquatting signals
  const hyphenCount = (hostname.match(/-/g) || []).length;
  if (hyphenCount >= 3) {
    score += 10;
    reasons.push('Multiple hyphens in domain (possible typosquatting)');
  }

  score = Math.min(score, 100);

  let status, friendlyMessage;
  if (score >= 60) {
    status = 'dangerous';
    friendlyMessage = reasons[0]
      ? `This site looks dangerous: ${reasons[0].toLowerCase()}. CyberEDT blocked it to protect you.`
      : 'This site has been identified as potentially dangerous and was blocked to protect you.';
  } else if (score >= 25) {
    status = 'suspicious';
    friendlyMessage = reasons[0]
      ? `Heads up! ${reasons[0]}. Proceed with caution.`
      : 'This site has some suspicious characteristics. Proceed with caution.';
  } else {
    status = 'safe';
    friendlyMessage = 'This site appears to be safe.';
  }

  return { score, status, reasons, friendlyMessage };
}

/**
 * Detect if a navigation involves a risky redirect chain
 */
async function detectRedirect(originalUrl, finalUrl) {
  if (!originalUrl || !finalUrl || originalUrl === finalUrl) return false;
  const origHost = extractHostname(originalUrl);
  const finalHost = extractHostname(finalUrl);
  if (origHost === finalHost) return false;
  // Cross-origin redirect to a suspicious domain
  const finalScan = await scanUrl(finalUrl);
  return finalScan.score >= 25;
}

module.exports = { scanUrl, detectRedirect, extractHostname };
