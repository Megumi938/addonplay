/* ============================================================
   AddonPlayer — cliente genérico de addons (protocolo estilo
   Stremio OU formato JSON simples). Nenhuma fonte de conteúdo
   é pré-configurada: o usuário instala o que quiser por conta
   própria, colando a URL do manifest.json.
   ============================================================ */

const LS_ADDONS = 'ap_addons';
const LS_FAVS = 'ap_favorites';
const LS_HISTORY = 'ap_history';

const state = {
  addons: loadLS(LS_ADDONS, []),
  favorites: loadLS(LS_FAVS, []),
  history: loadLS(LS_HISTORY, []),
  currentCatalogItems: [],
};

function loadLS(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}
function saveLS(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}
function uid() {
  return Math.random().toString(36).slice(2, 10);
}

/* ---------------- TOAST ---------------- */
let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

/* ---------------- TABS ---------------- */
document.getElementById('tabs').addEventListener('click', (e) => {
  const btn = e.target.closest('.tab');
  if (!btn) return;
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  btn.classList.add('active');
  document.getElementById('view-' + btn.dataset.view).classList.add('active');
  if (btn.dataset.view === 'favorites') renderFavorites();
  if (btn.dataset.view === 'history') renderHistory();
  if (btn.dataset.view === 'browse') refreshBrowseSelectors();
});

/* ============================================================
   MANIFEST: instalar, detectar formato, remover
   ============================================================ */

function baseUrlFromManifest(manifestUrl) {
  return manifestUrl.replace(/\/manifest\.json.*$/, '');
}

function detectFormat(manifest) {
  // Protocolo estilo Stremio: tem catalogs[] com {type,id} e/ou resources[]
  if (Array.isArray(manifest.catalogs) && (manifest.resources || manifest.types)) {
    return 'stremio';
  }
  // Formato simples: alguma lista de itens/canais num campo conhecido
  const arrField = ['catalog', 'channels', 'streams', 'items', 'list'].find(
    f => Array.isArray(manifest[f])
  );
  if (arrField) return 'simple';
  // fallback: se tiver catalogs mesmo sem resources, tenta como stremio
  if (Array.isArray(manifest.catalogs)) return 'stremio';
  return 'unknown';
}

async function installAddon(manifestUrl) {
  const statusEl = document.getElementById('install-status');
  statusEl.className = 'status-line';
  statusEl.textContent = 'Buscando manifest...';

  let manifest;
  try {
    const res = await fetch(manifestUrl, { mode: 'cors' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    manifest = await res.json();
  } catch (err) {
    statusEl.className = 'status-line error';
    statusEl.textContent = 'Não foi possível carregar o manifest (CORS ou URL inválida). ' + err.message;
    return;
  }

  const format = detectFormat(manifest);
  if (format === 'unknown') {
    statusEl.className = 'status-line error';
    statusEl.textContent = 'Formato de manifest não reconhecido.';
    return;
  }

  if (state.addons.some(a => a.url === manifestUrl)) {
    statusEl.className = 'status-line error';
    statusEl.textContent = 'Esse addon já está instalado.';
    return;
  }

  const addon = {
    id: uid(),
    url: manifestUrl,
    baseUrl: baseUrlFromManifest(manifestUrl),
    format,
    name: manifest.name || manifest.id || 'Addon sem nome',
    description: manifest.description || '',
    manifest,
  };

  state.addons.push(addon);
  saveLS(LS_ADDONS, state.addons);
  statusEl.className = 'status-line ok';
  statusEl.textContent = `"${addon.name}" instalado (formato: ${format}).`;
  document.getElementById('manifest-url').value = '';
  renderAddons(true);
  toast('Addon instalado: ' + addon.name);
}

function removeAddon(id) {
  state.addons = state.addons.filter(a => a.id !== id);
  saveLS(LS_ADDONS, state.addons);
  renderAddons();
  refreshBrowseSelectors();
  toast('Addon removido.');
}

/* ============================================================
   RENDER: lista de addons instalados
   ============================================================ */

function renderAddons(pulse = false) {
  const grid = document.getElementById('addon-grid');
  document.getElementById('addon-count').textContent = state.addons.length;

  if (state.addons.length === 0) {
    grid.innerHTML = `
      <div class="empty-state">
        <div class="signal-icon"><span></span><span></span><span></span><span></span></div>
        <p>Nenhum addon instalado ainda.<br>Cole um manifest acima para começar a sintonizar.</p>
      </div>`;
    return;
  }

  grid.innerHTML = state.addons.map(a => `
    <div class="addon-card" data-id="${a.id}">
      <div class="ac-top">
        <h3>${escapeHtml(a.name)}</h3>
        <span class="ac-format">${a.format}</span>
      </div>
      <p>${escapeHtml(a.description) || 'Sem descrição fornecida pelo addon.'}</p>
      <div class="ac-actions">
        <button class="ac-btn browse-this" data-id="${a.id}">Explorar</button>
        <button class="ac-btn danger remove-this" data-id="${a.id}">Remover</button>
      </div>
    </div>
  `).join('');

  if (pulse) {
    const icon = document.querySelector('.signal-icon');
    if (icon) {
      icon.classList.add('pulsing');
      setTimeout(() => icon.classList.remove('pulsing'), 1200);
    }
  }
}

document.getElementById('addon-grid').addEventListener('click', (e) => {
  const rm = e.target.closest('.remove-this');
  const browse = e.target.closest('.browse-this');
  if (rm) removeAddon(rm.dataset.id);
  if (browse) {
    document.querySelector('.tab[data-view="browse"]').click();
    document.getElementById('select-addon').value = browse.dataset.id;
    onAddonSelectChange();
  }
});

/* ============================================================
   INSTALL FORM
   ============================================================ */
document.getElementById('install-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const url = document.getElementById('manifest-url').value.trim();
  if (!url) return;
  installAddon(url);
});

/* ============================================================
   BROWSE: seleção de addon / tipo / catálogo
   ============================================================ */

function refreshBrowseSelectors() {
  const sel = document.getElementById('select-addon');
  sel.innerHTML = state.addons.length
    ? state.addons.map(a => `<option value="${a.id}">${escapeHtml(a.name)}</option>`).join('')
    : `<option value="">Nenhum addon instalado</option>`;
  onAddonSelectChange();
}

function currentAddon() {
  const id = document.getElementById('select-addon').value;
  return state.addons.find(a => a.id === id);
}

function onAddonSelectChange() {
  const addon = currentAddon();
  const typeSel = document.getElementById('select-type');
  const catSel = document.getElementById('select-catalog');
  const sub = document.getElementById('browse-sub');
  document.getElementById('catalog-grid').innerHTML = '';

  if (!addon) {
    typeSel.innerHTML = '';
    catSel.innerHTML = '';
    sub.textContent = 'Instale um addon para ver o catálogo.';
    return;
  }

  if (addon.format === 'stremio') {
    const types = [...new Set((addon.manifest.catalogs || []).map(c => c.type))];
    typeSel.innerHTML = types.map(t => `<option value="${t}">${t}</option>`).join('');
    typeSel.style.display = '';
    updateCatalogOptions();
    sub.textContent = `Protocolo Stremio · ${addon.manifest.catalogs.length} catálogo(s) disponível(is).`;
  } else {
    // simples: não há tipo/catálogo, exibe direto
    typeSel.innerHTML = '';
    typeSel.style.display = 'none';
    catSel.innerHTML = '';
    catSel.style.display = 'none';
    sub.textContent = 'Formato simples · exibindo itens diretamente.';
    loadSimpleCatalog(addon);
  }
}

function updateCatalogOptions() {
  const addon = currentAddon();
  if (!addon || addon.format !== 'stremio') return;
  const type = document.getElementById('select-type').value;
  const catSel = document.getElementById('select-catalog');
  catSel.style.display = '';
  const cats = (addon.manifest.catalogs || []).filter(c => c.type === type);
  catSel.innerHTML = cats.map(c => `<option value="${c.id}">${c.name || c.id}</option>`).join('');
  loadStremioCatalog(addon, type, catSel.value);
}

document.getElementById('select-addon').addEventListener('change', onAddonSelectChange);
document.getElementById('select-type').addEventListener('change', updateCatalogOptions);
document.getElementById('select-catalog').addEventListener('change', () => {
  const addon = currentAddon();
  const type = document.getElementById('select-type').value;
  const catId = document.getElementById('select-catalog').value;
  loadStremioCatalog(addon, type, catId);
});

/* ---------------- Carregar catálogo (Stremio) ---------------- */
async function loadStremioCatalog(addon, type, catalogId) {
  const grid = document.getElementById('catalog-grid');
  const status = document.getElementById('catalog-status');
  if (!addon || !type || !catalogId) return;
  grid.innerHTML = '';
  status.className = 'status-line';
  status.textContent = 'Carregando catálogo...';

  try {
    const res = await fetch(`${addon.baseUrl}/catalog/${type}/${catalogId}.json`);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const metas = data.metas || [];
    state.currentCatalogItems = metas.map(m => ({ ...m, _addonId: addon.id, _type: type }));
    renderCatalogGrid(state.currentCatalogItems, addon, type);
    status.textContent = metas.length ? '' : 'Catálogo vazio.';
  } catch (err) {
    status.className = 'status-line error';
    status.textContent = 'Erro ao carregar catálogo: ' + err.message;
  }
}

/* ---------------- Carregar catálogo (formato simples) ---------------- */
function loadSimpleCatalog(addon) {
  const grid = document.getElementById('catalog-grid');
  const status = document.getElementById('catalog-status');
  const arrField = ['catalog', 'channels', 'streams', 'items', 'list'].find(
    f => Array.isArray(addon.manifest[f])
  );
  const items = arrField ? addon.manifest[arrField] : [];
  state.currentCatalogItems = items.map(it => ({
    id: it.id || it.name || uid(),
    name: it.name || it.title || 'Sem título',
    poster: it.poster || it.logo || it.image || '',
    _addonId: addon.id,
    _type: 'simple',
    _raw: it,
  }));
  renderCatalogGrid(state.currentCatalogItems, addon, 'simple');
  status.textContent = items.length ? '' : 'Nenhum item encontrado neste manifest.';
}

function renderCatalogGrid(items, addon, type) {
  const grid = document.getElementById('catalog-grid');
  if (!items.length) {
    grid.innerHTML = `<div class="empty-state"><p>Nada para mostrar aqui.</p></div>`;
    return;
  }
  grid.innerHTML = items.map(it => {
    const isFav = state.favorites.some(f => f.id === it.id && f._addonId === it._addonId);
    return `
    <div class="meta-card" data-id="${it.id}">
      <button class="meta-fav ${isFav ? 'is-fav' : ''}" data-id="${it.id}">★</button>
      <div class="meta-poster" style="${it.poster ? `background-image:url('${it.poster}')` : ''}">
        ${it.poster ? '' : escapeHtml(it.name || '').slice(0, 2).toUpperCase()}
      </div>
      <div class="meta-info"><h4>${escapeHtml(it.name || it.title || 'Sem título')}</h4></div>
    </div>`;
  }).join('');
}

document.getElementById('catalog-grid').addEventListener('click', (e) => {
  const favBtn = e.target.closest('.meta-fav');
  const card = e.target.closest('.meta-card');
  if (favBtn) {
    toggleFavorite(favBtn.dataset.id);
    return;
  }
  if (card) openItem(card.dataset.id);
});

function findCurrentItem(id) {
  return state.currentCatalogItems.find(i => i.id === id);
}

/* ============================================================
   FAVORITOS
   ============================================================ */
function toggleFavorite(itemId) {
  const item = findCurrentItem(itemId);
  if (!item) return;
  const idx = state.favorites.findIndex(f => f.id === item.id && f._addonId === item._addonId);
  if (idx >= 0) {
    state.favorites.splice(idx, 1);
    toast('Removido dos favoritos');
  } else {
    state.favorites.push(item);
    toast('Adicionado aos favoritos');
  }
  saveLS(LS_FAVS, state.favorites);
  renderCatalogGrid(state.currentCatalogItems);
}

function renderFavorites() {
  const grid = document.getElementById('favorites-grid');
  if (!state.favorites.length) {
    grid.innerHTML = `<div class="empty-state"><p>Você ainda não favoritou nada.</p></div>`;
    return;
  }
  grid.innerHTML = state.favorites.map(it => `
    <div class="meta-card" data-id="${it.id}" data-fromfav="1">
      <button class="meta-fav is-fav" data-id="${it.id}">★</button>
      <div class="meta-poster" style="${it.poster ? `background-image:url('${it.poster}')` : ''}">
        ${it.poster ? '' : escapeHtml(it.name || '').slice(0, 2).toUpperCase()}
      </div>
      <div class="meta-info"><h4>${escapeHtml(it.name || it.title || 'Sem título')}</h4></div>
    </div>
  `).join('');
}

document.getElementById('favorites-grid').addEventListener('click', (e) => {
  const favBtn = e.target.closest('.meta-fav');
  const card = e.target.closest('.meta-card');
  if (favBtn) {
    const id = favBtn.dataset.id;
    state.favorites = state.favorites.filter(f => f.id !== id);
    saveLS(LS_FAVS, state.favorites);
    renderFavorites();
    toast('Removido dos favoritos');
    return;
  }
  if (card) {
    const item = state.favorites.find(f => f.id === card.dataset.id);
    if (item) {
      state.currentCatalogItems = state.favorites;
      openItem(item.id);
    }
  }
});

/* ============================================================
   HISTÓRICO
   ============================================================ */
function addToHistory(entry) {
  state.history.unshift({ ...entry, ts: Date.now() });
  state.history = state.history.slice(0, 60);
  saveLS(LS_HISTORY, state.history);
}

function renderHistory() {
  const grid = document.getElementById('history-grid');
  if (!state.history.length) {
    grid.innerHTML = `<div class="empty-state"><p>Nenhum histórico ainda.</p></div>`;
    return;
  }
  grid.innerHTML = state.history.map(h => `
    <div class="meta-card" data-url="${encodeURIComponent(h.url)}" data-title="${escapeHtml(h.title)}">
      <div class="meta-poster" style="${h.poster ? `background-image:url('${h.poster}')` : ''}">
        ${h.poster ? '' : escapeHtml(h.title || '').slice(0, 2).toUpperCase()}
      </div>
      <div class="meta-info"><h4>${escapeHtml(h.title)}</h4></div>
    </div>
  `).join('');
}

document.getElementById('history-grid').addEventListener('click', (e) => {
  const card = e.target.closest('.meta-card');
  if (!card) return;
  playStream(decodeURIComponent(card.dataset.url), card.dataset.title);
});

document.getElementById('clear-history').addEventListener('click', () => {
  state.history = [];
  saveLS(LS_HISTORY, state.history);
  renderHistory();
  toast('Histórico limpo');
});

/* ============================================================
   ABRIR ITEM: buscar streams e mostrar modal
   ============================================================ */
async function openItem(itemId) {
  const item = findCurrentItem(itemId);
  if (!item) return;
  const addon = state.addons.find(a => a.id === item._addonId);
  const modal = document.getElementById('player-modal');
  const list = document.getElementById('stream-list');
  document.getElementById('player-title').textContent = item.name || 'Reproduzindo';
  list.innerHTML = '<div class="status-line">Buscando streams...</div>';
  modal.classList.add('active');

  let streams = [];

  if (item._type === 'simple') {
    const raw = item._raw || {};
    if (Array.isArray(raw.streams)) {
      streams = raw.streams;
    } else if (raw.url) {
      streams = [{ title: item.name, url: raw.url }];
    }
  } else if (addon) {
    try {
      const res = await fetch(`${addon.baseUrl}/stream/${item._type}/${item.id}.json`);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      streams = data.streams || [];
    } catch (err) {
      list.innerHTML = `<div class="status-line error">Erro ao buscar streams: ${err.message}</div>`;
      return;
    }
  }

  if (!streams.length) {
    list.innerHTML = '<div class="status-line error">Nenhum stream disponível para este item.</div>';
    return;
  }

  list.innerHTML = streams.map((s, i) => `
    <div class="stream-item" data-idx="${i}">
      <span>${escapeHtml(s.title || s.name || 'Fonte ' + (i + 1))}</span>
      <span class="tag">${(s.url || '').split('.').pop().slice(0, 4).toUpperCase()}</span>
    </div>
  `).join('');

  list.querySelectorAll('.stream-item').forEach(el => {
    el.addEventListener('click', () => {
      const s = streams[el.dataset.idx];
      playStream(s.url, item.name || s.title, item.poster);
    });
  });
}

/* ============================================================
   PLAYER (HLS + MP4)
   ============================================================ */
let hlsInstance = null;

function playStream(url, title, poster) {
  const video = document.getElementById('video');
  document.getElementById('player-title').textContent = title || 'Reproduzindo';
  document.getElementById('player-modal').classList.add('active');

  if (hlsInstance) {
    hlsInstance.destroy();
    hlsInstance = null;
  }

  const isHls = url.includes('.m3u8');
  if (isHls && window.Hls && Hls.isSupported()) {
    hlsInstance = new Hls();
    hlsInstance.loadSource(url);
    hlsInstance.attachMedia(video);
  } else {
    video.src = url;
  }
  video.play().catch(() => {});
  addToHistory({ url, title: title || 'Sem título', poster: poster || '' });
}

document.getElementById('player-close').addEventListener('click', () => {
  const video = document.getElementById('video');
  video.pause();
  video.removeAttribute('src');
  video.load();
  if (hlsInstance) { hlsInstance.destroy(); hlsInstance = null; }
  document.getElementById('player-modal').classList.remove('active');
});

/* ============================================================
   UTIL
   ============================================================ */
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ---------------- INIT ---------------- */
renderAddons();
refreshBrowseSelectors();
