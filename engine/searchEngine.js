/**
 * CyberEDT Search Engine
 * Acts as a secure proxy to fetch results, scan with LinkWall+, and return clean JSON.
 */
const linkwall = require('./linkwall');

// Use node-fetch for server-side requests
let fetch;
async function initFetch() {
  if (!fetch) {
    const { default: f } = await import('node-fetch');
    fetch = f;
  }
}

async function performSearch(query) {
  await initFetch();
  try {
    const url = 'https://duckduckgo.com/html/?q=' + encodeURIComponent(query);
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/118.0.0.0 Safari/537.36'
      }
    });
    
    if (!res.ok) {
        throw new Error(`DDG returned ${res.status} ${res.statusText}`);
    }

    const html = await res.text();
    const results = [];
    
    // Robust Parser: Look for result titles/links and snippets directly
    const titleMatches = [...html.matchAll(/<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)];
    const snippetMatches = [...html.matchAll(/<a[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/gi)];

    for (let i = 0; i < titleMatches.length; i++) {
        const rawHref = titleMatches[i][1];
        const title = stripTags(titleMatches[i][2]);
        const snippet = snippetMatches[i] ? stripTags(snippetMatches[i][1]) : 'No description available for this secure result.';
        
        let finalUrl = rawHref;
        if (rawHref.includes('uddg=')) {
          try {
            const p = rawHref.split('uddg=')[1].split('&')[0];
            finalUrl = decodeURIComponent(p);
          } catch(e) {}
        }
        
        if (finalUrl && finalUrl.startsWith('http')) {
          results.push({
            title: decodeEntities(title),
            url: finalUrl,
            snippet: decodeEntities(snippet),
            scan: await linkwall.scanUrl(finalUrl, false)
          });
        }
        if (results.length >= 12) break;
    }
    
    if (results.length === 0) {
       console.warn('[SearchEngine] No results matched for query:', query);
       return [{
         title: "Direct Search: " + query,
         url: "https://www.google.com/search?q=" + encodeURIComponent(query),
         snippet: "Could not safely parse individual results. Click here to use Google directly.",
         scan: await linkwall.scanUrl("https://www.google.com")
       }];
    }

    return results;
  } catch (e) {
    console.error('[SearchEngine] Fatal Error:', e.message);
    return [{
       title: "Search Results Unavailable (Manual Fallback)",
       url: "https://google.com/search?q=" + encodeURIComponent(query),
       snippet: `An error occurred while securely fetching results: ${e.message}`,
       scan: { score: 0, status: 'safe' }
    }];
  }
}

function stripTags(html) {
  if (!html) return '';
  return html.replace(/<[^>]*>?/gm, '').trim();
}

function decodeEntities(str) {
  if (!str) return '';
  return str.replace(/&#(\d+);/g, function(match, dec) {
    return String.fromCharCode(dec);
  }).replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&apos;/g, "'")
    .trim();
}

module.exports = { performSearch };
