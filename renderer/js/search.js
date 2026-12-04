'use strict';

const urlParams = new URLSearchParams(window.location.search);
const query = urlParams.get('q');

const searchInput = document.getElementById('search-input');
if (query) searchInput.value = query;

const MODE_LABELS = { speed: 'Speed', shield: 'Shield', ghost: 'Ghost' };
const MODE_ICONS  = { speed: '⚡', shield: '🛡', ghost: '🕵' };

async function applyPageMode() {
  if (!window.api || !window.api.getMode) return;
  const mode = await window.api.getMode();
  document.body.className = 'mode-' + mode;
  const badge = document.getElementById('search-mode-badge');
  if (badge) {
    badge.innerHTML = `<span>${MODE_ICONS[mode]}</span> ${MODE_LABELS[mode]} Mode`;
  }
}

async function runSearch() {
  applyPageMode();
  const loader = document.getElementById('loader');
  const list = document.getElementById('results-list');

  if (!query) {
    loader.style.display = 'none';
    return;
  }

  document.title = query + ' — CyberEDT Search';

  try {
    const results = await window.api.search(query);
    loader.style.display = 'none';

    if (!results || results.length === 0) {
      list.innerHTML = '<div style="color:var(--muted); padding:20px;">No results found.</div>';
      return;
    }

    results.forEach((res, idx) => {
      const card = document.createElement('div');
      card.className = 'result-card';
      card.style.animation = `shortcutIn 0.4s ease backwards ${idx * 0.05}s`;
      
      let badgeClass = 'secure-danger';
      let statusText = 'DANGEROUS';
      if (res.scan.status === 'safe') { badgeClass = 'secure-safe'; statusText = 'SAFE'; }
      else if (res.scan.status === 'caution') { badgeClass = 'secure-caution'; statusText = 'CAUTION'; }

      card.innerHTML = `
        <div class="result-header">
          <div class="result-title">${res.title}</div>
          <div class="security-badge ${badgeClass}" title="${res.scan.friendlyMessage}">
            <div class="score-circle">${res.scan.score}</div>
            ${statusText}
          </div>
        </div>
        <div class="result-url">${res.url}</div>
        <div class="result-snippet">${res.snippet || 'No description available for this secure result.'}</div>
      `;

      card.addEventListener('click', () => {
         window.location.href = res.url;
      });

      list.appendChild(card);
    });
  } catch(e) {
    loader.innerHTML = '<div style="color:#ef4444; padding:20px;">Error securely fetching results.</div>';
  }
}

document.getElementById('search-btn').addEventListener('click', () => {
  const val = searchInput.value.trim();
  if (val) window.location.href = '?q=' + encodeURIComponent(val);
});
searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') document.getElementById('search-btn').click();
});

// Auto-focus after a delay to ensure render
setTimeout(() => { if (!query) searchInput.focus(); }, 100);

runSearch();
