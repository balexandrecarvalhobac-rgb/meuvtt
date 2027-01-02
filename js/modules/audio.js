/**
 * Sistema de Leitor de MP3 + Catálogo de Arquivos MP3 Salvos (IndexedDB dedicado).
 * Persiste faixas globalmente entre sessões e campanhas sem inflar o backup .json.
 */

import { showToast, showModalConfirm } from './ui.js';

const AUDIO_DB_NAME = 'vtt_modular_audio_v1';
const AUDIO_DB_VERSION = 1;
const AUDIO_STORE = 'tracks';
const PREFS_KEY = 'vtt_audio_prefs_v1';

export const AUDIO_CATEGORIES = [
  { id: 'trilha',   label: 'Trilha' },
  { id: 'ambiente', label: 'Ambiente' },
  { id: 'combate',  label: 'Combate' },
  { id: 'efeito',   label: 'Efeito' },
  { id: 'outro',    label: 'Outro' }
];

const CAT_LABELS = Object.fromEntries(AUDIO_CATEGORIES.map((c) => [c.id, c.label]));

// Ícones SVG inline (não depende de ícones extras no icons.js)
const ICONS = {
  play: '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>',
  pause: '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>',
  stop: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>',
  prev: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="4" y="5" width="3" height="14" rx="1"/><polygon points="20 5 9 12 20 19 20 5"/></svg>',
  next: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="17" y="5" width="3" height="14" rx="1"/><polygon points="4 5 15 12 4 19 4 5"/></svg>',
  loop: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="17 2 21 6 17 10"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 22 3 18 7 14"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
  vol: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>',
  mute: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>',
  music: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
  starOn: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
  starOff: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
  edit: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  trash: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>',
  plus: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  minus: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  close: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>'
};

// ========================================================
// CAMADA INDEXEDDB PARA ARQUIVOS MP3
// ========================================================
let dbPromise = null;

function openAudioDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(AUDIO_DB_NAME, AUDIO_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(AUDIO_STORE)) {
        db.createObjectStore(AUDIO_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Erro ao abrir IndexedDB de áudio.'));
  });
  return dbPromise;
}

async function dbPutTrack(record) {
  const db = await openAudioDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(AUDIO_STORE, 'readwrite');
    tx.objectStore(AUDIO_STORE).put(record);
    tx.oncomplete = () => resolve(record);
    tx.onerror = () => reject(tx.error || new Error('Falha ao salvar MP3.'));
  });
}

async function dbGetTrack(id) {
  const db = await openAudioDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(AUDIO_STORE, 'readonly');
    const req = tx.objectStore(AUDIO_STORE).get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function dbDeleteTrack(id) {
  const db = await openAudioDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(AUDIO_STORE, 'readwrite');
    tx.objectStore(AUDIO_STORE).delete(id);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

async function dbListTrackMetas() {
  const db = await openAudioDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(AUDIO_STORE, 'readonly');
    const req = tx.objectStore(AUDIO_STORE).openCursor();
    const list = [];
    req.onsuccess = (e) => {
      const cursor = e.target.result;
      if (!cursor) {
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        resolve(list);
        return;
      }
      const v = cursor.value;
      list.push({
        id: v.id,
        title: v.title || 'Faixa sem nome',
        fileName: v.fileName || '',
        category: v.category || 'trilha',
        duration: Number(v.duration) || 0,
        size: Number(v.size) || 0,
        mimeType: v.mimeType || 'audio/mpeg',
        favorite: Boolean(v.favorite),
        createdAt: Number(v.createdAt) || 0
      });
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  });
}

// ========================================================
// UTILITÁRIOS DE FORMATAÇÃO E LEITURA DE DURAÇÃO
// ========================================================
function formatTime(sec) {
  const n = Number(sec);
  if (!Number.isFinite(n) || n < 0) return '0:00';
  const total = Math.floor(n);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m + ':' + String(s).padStart(2, '0');
}

function formatSize(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return b + ' B';
  if (b < 1024 * 1024) return (b / 1024).toFixed(0) + ' KB';
  return (b / (1024 * 1024)).toFixed(1).replace('.', ',') + ' MB';
}

function cleanFileTitle(name) {
  return String(name || 'Faixa MP3')
    .replace(/\.[^/.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Faixa MP3';
}

function probeAudioDuration(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const probe = new Audio();
    probe.preload = 'metadata';
    let done = false;
    const finish = (val) => {
      if (done) return;
      done = true;
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(val) && val > 0 ? val : 0);
    };
    const timer = setTimeout(() => finish(0), 2500);
    probe.onloadedmetadata = () => {
      clearTimeout(timer);
      finish(probe.duration);
    };
    probe.onerror = () => {
      clearTimeout(timer);
      finish(0);
    };
    probe.src = url;
  });
}

// ========================================================
// MOTOR DO LEITOR DE MP3 (ESTADO GLOBAL ÚNICO)
// ========================================================
function loadPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    return {
      volume: Number.isFinite(Number(raw.volume)) ? Math.max(0, Math.min(1, Number(raw.volume))) : 0.7,
      muted: Boolean(raw.muted),
      loopTrack: Boolean(raw.loopTrack),
      autoNext: raw.autoNext !== false
    };
  } catch {
    return { volume: 0.7, muted: false, loopTrack: false, autoNext: true };
  }
}

function savePrefs() {
  try {
    localStorage.setItem(
      PREFS_KEY,
      JSON.stringify({
        volume: player.volume,
        muted: player.muted,
        loopTrack: player.loopTrack,
        autoNext: player.autoNext
      })
    );
  } catch {
    // ignora erro de quota
  }
}

const initPrefs = loadPrefs();
const audioEl = new Audio();
audioEl.preload = 'auto';
audioEl.volume = initPrefs.volume;
audioEl.muted = initPrefs.muted;
audioEl.loop = initPrefs.loopTrack;

const player = {
  tracks: [],
  currentId: null,
  currentUrl: null,
  isPlaying: false,
  isSeeking: false,
  volume: initPrefs.volume,
  muted: initPrefs.muted,
  loopTrack: initPrefs.loopTrack,
  autoNext: initPrefs.autoNext
};

const listeners = new Set();
function notifyAudioUI(kind = 'all') {
  listeners.forEach((fn) => {
    try {
      fn(kind);
    } catch (err) {
      console.error('Erro ao atualizar UI de áudio:', err);
    }
  });
}

function getCurrentTrackMeta() {
  return player.tracks.find((t) => t.id === player.currentId) || null;
}

async function refreshTracksList() {
  try {
    player.tracks = await dbListTrackMetas();
  } catch (err) {
    console.error('Erro ao listar catálogo MP3:', err);
    player.tracks = [];
  }
  notifyAudioUI('list');
}

export async function importMp3Files(fileList, defaultCategory = 'trilha') {
  const files = Array.from(fileList || []).filter((f) => {
    const mime = String(f.type || '').toLowerCase();
    return mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(f.name || '');
  });

  if (!files.length) {
    showToast('Selecione arquivos de áudio (.mp3, .ogg, .wav, .m4a).', 'error');
    return 0;
  }

  let savedCount = 0;
  for (const file of files) {
    try {
      const duration = await probeAudioDuration(file);
      const record = {
        id: 'mp3_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
        title: cleanFileTitle(file.name),
        fileName: file.name || '',
        category: defaultCategory || 'trilha',
        duration,
        size: file.size || 0,
        mimeType: file.type || 'audio/mpeg',
        favorite: false,
        createdAt: Date.now(),
        blob: file
      };
      await dbPutTrack(record);
      savedCount++;
    } catch (err) {
      console.error('Falha ao importar faixa:', file.name, err);
    }
  }

  await refreshTracksList();
  if (savedCount > 0) {
    showToast(
      savedCount === 1
        ? '1 arquivo MP3 salvo no catálogo!'
        : savedCount + ' arquivos MP3 salvos no catálogo!'
    );
  } else {
    showToast('Não foi possível salvar os arquivos de áudio.', 'error');
  }
  return savedCount;
}

export async function playTrackById(trackId) {
  if (!trackId) return;

  // Se já está carregada, apenas alterna play/pause
  if (player.currentId === trackId && player.currentUrl) {
    if (audioEl.paused) {
      try {
        await audioEl.play();
      } catch {
        showToast('Clique novamente para liberar a reprodução de áudio.', 'error');
      }
    } else {
      audioEl.pause();
    }
    return;
  }

  const record = await dbGetTrack(trackId);
  if (!record?.blob) {
    showToast('Arquivo MP3 não encontrado no armazenamento local.', 'error');
    return;
  }

  if (player.currentUrl) {
    URL.revokeObjectURL(player.currentUrl);
    player.currentUrl = null;
  }

  const url = URL.createObjectURL(record.blob);
  player.currentId = record.id;
  player.currentUrl = url;
  audioEl.src = url;
  audioEl.loop = player.loopTrack;
  audioEl.volume = player.volume;
  audioEl.muted = player.muted;
  audioEl.currentTime = 0;

  try {
    await audioEl.play();
  } catch {
    showToast('Navegador bloqueou autoplay — clique em Play.', 'error');
  }
  notifyAudioUI('state');
}

export function togglePlayPause() {
  if (player.currentId && player.currentUrl) {
    if (audioEl.paused) {
      audioEl.play().catch(() => {});
    } else {
      audioEl.pause();
    }
    return;
  }
  if (player.tracks.length > 0) {
    playTrackById(player.tracks[0].id);
  } else {
    showToast('Adicione pelo menos um arquivo MP3 ao catálogo primeiro.');
  }
}

export function stopPlayback() {
  audioEl.pause();
  audioEl.currentTime = 0;
  player.isPlaying = false;
  notifyAudioUI('state');
  emitHostAudioState();
}

export function playStepTrack(delta) {
  if (!player.tracks.length) return;
  const idx = player.tracks.findIndex((t) => t.id === player.currentId);
  const nextIdx =
    idx < 0
      ? 0
      : (idx + delta + player.tracks.length) % player.tracks.length;
  playTrackById(player.tracks[nextIdx].id);
}

export function setAudioVolume(val) {
  const clamped = Math.max(0, Math.min(1, Number(val)));
  player.volume = clamped;
  audioEl.volume = clamped;
  if (clamped > 0 && player.muted) {
    player.muted = false;
    audioEl.muted = false;
  }
  savePrefs();
  notifyAudioUI('volume');
}

export function toggleAudioMute() {
  player.muted = !player.muted;
  audioEl.muted = player.muted;
  savePrefs();
  notifyAudioUI('volume');
}

export function toggleAudioLoop() {
  player.loopTrack = !player.loopTrack;
  audioEl.loop = player.loopTrack;
  savePrefs();
  notifyAudioUI('state');
  emitHostAudioState();
  showToast(player.loopTrack ? 'Repetição (Loop) ativada.' : 'Repetição desativada.');
}

async function updateTrackMeta(trackId, patch) {
  const rec = await dbGetTrack(trackId);
  if (!rec) return false;
  const next = { ...rec, ...patch };
  await dbPutTrack(next);
  await refreshTracksList();
  return true;
}

async function deleteTrackById(trackId) {
  if (player.currentId === trackId) {
    audioEl.pause();
    audioEl.removeAttribute('src');
    audioEl.load();
    if (player.currentUrl) {
      URL.revokeObjectURL(player.currentUrl);
      player.currentUrl = null;
    }
    player.currentId = null;
    player.isPlaying = false;
    emitHostAudioState();
  }
  await dbDeleteTrack(trackId);
  await refreshTracksList();
}

audioEl.addEventListener('play', () => {
  player.isPlaying = true;
  notifyAudioUI('state');
  emitHostAudioState();
});

audioEl.addEventListener('pause', () => {
  player.isPlaying = false;
  notifyAudioUI('state');
  emitHostAudioState();
});

audioEl.addEventListener('timeupdate', () => {
  if (!player.isSeeking) notifyAudioUI('time');
});

audioEl.addEventListener('loadedmetadata', () => {
  const meta = getCurrentTrackMeta();
  if (meta && !meta.duration && Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
    updateTrackMeta(meta.id, { duration: audioEl.duration });
  }
  notifyAudioUI('time');
});

audioEl.addEventListener('ended', () => {
  player.isPlaying = false;
  if (!player.loopTrack && player.autoNext && player.tracks.length > 1) {
    playStepTrack(1);
    return;
  }
  notifyAudioUI('state');
});

// ========================================================
// MINI LEITOR NA BARRA LATERAL ESQUERDA (212px)
// ========================================================
function bindSidebarAudioPlayer() {
  const root = document.getElementById('sidebar-audio-player');
  if (!root || root.dataset.audioBound === '1') return;
  root.dataset.audioBound = '1';

  const titleEl = document.getElementById('gm-audio-now-title');
  const catEl = document.getElementById('gm-audio-now-cat');
  const curTimeEl = document.getElementById('gm-audio-cur-time');
  const durTimeEl = document.getElementById('gm-audio-dur-time');
  const seekEl = document.getElementById('gm-audio-seek');
  const btnPrev = document.getElementById('gm-audio-prev');
  const btnPlay = document.getElementById('gm-audio-play');
  const btnStop = document.getElementById('gm-audio-stop');
  const btnNext = document.getElementById('gm-audio-next');
  const btnLoop = document.getElementById('gm-audio-loop');
  const btnMute = document.getElementById('gm-audio-mute');
  const volEl = document.getElementById('gm-audio-vol');
  const volValEl = document.getElementById('gm-audio-vol-val');
  const btnUpload = document.getElementById('gm-audio-upload-btn');
  const fileInput = document.getElementById('gm-audio-file-input');
  const btnOpenCat = document.getElementById('gm-audio-open-catalog');
  const catCountEl = document.getElementById('gm-audio-cat-count');
  const liveBadge = document.getElementById('gm-audio-live-badge');
  const quickListEl = document.getElementById('gm-audio-quick-list');

  if (btnPrev) btnPrev.innerHTML = ICONS.prev;
  if (btnStop) btnStop.innerHTML = ICONS.stop;
  if (btnNext) btnNext.innerHTML = ICONS.next;
  if (btnLoop) btnLoop.innerHTML = ICONS.loop;

  if (btnPrev) btnPrev.onclick = () => playStepTrack(-1);
  if (btnPlay) btnPlay.onclick = () => togglePlayPause();
  if (btnStop) btnStop.onclick = () => stopPlayback();
  if (btnNext) btnNext.onclick = () => playStepTrack(1);
  if (btnLoop) btnLoop.onclick = () => toggleAudioLoop();
  if (btnMute) btnMute.onclick = () => toggleAudioMute();

  if (seekEl) {
    seekEl.addEventListener('pointerdown', () => {
      player.isSeeking = true;
    });
    seekEl.addEventListener('input', () => {
      const dur = Number.isFinite(audioEl.duration) && audioEl.duration > 0
        ? audioEl.duration
        : (getCurrentTrackMeta()?.duration || 0);
      if (curTimeEl && dur > 0) {
        curTimeEl.textContent = formatTime((Number(seekEl.value) / 1000) * dur);
      }
    });
      const commitSeek = () => {
      if (!player.isSeeking) return;
      player.isSeeking = false;
      if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
        audioEl.currentTime = (Number(seekEl.value) / 1000) * audioEl.duration;
        emitHostAudioState();
      }
    };
    seekEl.addEventListener('change', commitSeek);
    seekEl.addEventListener('pointerup', commitSeek);
  }

  if (volEl) {
    volEl.addEventListener('input', () => setAudioVolume(Number(volEl.value) / 100));
  }

  if (btnUpload && fileInput) {
    btnUpload.onclick = () => fileInput.click();
    fileInput.onchange = async (e) => {
      const files = e.target.files;
      if (files && files.length) await importMp3Files(files, 'trilha');
      fileInput.value = '';
    };
  }

  if (btnOpenCat) {
    btnOpenCat.onclick = () => openAudioCatalogModal();
  }

  const syncSidebar = (kind) => {
    const cur = getCurrentTrackMeta();

    if (kind !== 'time') {
      if (titleEl) {
        titleEl.textContent = cur ? cur.title : 'Nenhuma faixa tocando';
        titleEl.title = cur ? cur.title : '';
      }
      if (catEl) {
        catEl.textContent = cur ? (CAT_LABELS[cur.category] || 'MP3') : 'MP3';
      }
      if (btnPlay) {
        btnPlay.innerHTML = player.isPlaying ? ICONS.pause : ICONS.play;
        btnPlay.classList.toggle('is-playing', player.isPlaying);
        btnPlay.title = player.isPlaying ? 'Pausar' : 'Reproduzir';
      }
      if (btnLoop) {
        btnLoop.classList.toggle('active', player.loopTrack);
        btnLoop.title = player.loopTrack ? 'Loop ativo (clique para desativar)' : 'Repetir faixa (Loop)';
      }
      if (liveBadge) {
        liveBadge.textContent = player.isPlaying ? '▶ Som' : cur ? 'Pausa' : 'Off';
        liveBadge.classList.toggle('is-playing-badge', player.isPlaying);
      }
      if (catCountEl) catCountEl.textContent = String(player.tracks.length);

      const volPct = Math.round(player.volume * 100);
      if (volEl) volEl.value = String(player.muted ? 0 : volPct);
      if (volValEl) volValEl.textContent = player.muted ? '0%' : volPct + '%';
      if (btnMute) {
        btnMute.innerHTML = player.muted || volPct === 0 ? ICONS.mute : ICONS.vol;
        btnMute.title = player.muted ? 'Ativar som' : 'Silenciar';
      }
    }

    const dur = Number.isFinite(audioEl.duration) && audioEl.duration > 0
      ? audioEl.duration
      : (cur?.duration || 0);
    const curT = cur ? audioEl.currentTime || 0 : 0;
    if (curTimeEl) curTimeEl.textContent = formatTime(curT);
    if (durTimeEl) durTimeEl.textContent = formatTime(dur);
    if (seekEl && !player.isSeeking) {
      seekEl.disabled = !cur || dur <= 0;
      seekEl.value = dur > 0 ? String(Math.round((curT / dur) * 1000)) : '0';
    }

    if (quickListEl && (kind === 'all' || kind === 'list' || kind === 'state')) {
      quickListEl.innerHTML = '';
      if (!player.tracks.length) {
        quickListEl.innerHTML =
          '<p class="hint-text" style="margin:2px 0;">Salve seus MP3s para tocar na mesa.</p>';
        return;
      }
      const favs = player.tracks.filter((t) => t.favorite);
      const preview = (favs.length ? favs : player.tracks).slice(0, 5);
      preview.forEach((tr) => {
        const isCurrent = tr.id === player.currentId;
        const isActivePlay = isCurrent && player.isPlaying;
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'aud-quick-row' + (isCurrent ? ' is-current' : '') + (isActivePlay ? ' is-playing' : '');
        row.innerHTML =
          '<span class="aud-q-ico">' + (isActivePlay ? ICONS.pause : ICONS.play) + '</span>' +
          '<span class="aud-q-name"></span>' +
          '<span class="aud-q-dur">' + formatTime(tr.duration) + '</span>';
        row.querySelector('.aud-q-name').textContent = tr.title;
        row.title = tr.title + ' (' + (CAT_LABELS[tr.category] || 'MP3') + ')';
        row.onclick = () => playTrackById(tr.id);
        quickListEl.appendChild(row);
      });
    }
  };

  listeners.add(syncSidebar);
  syncSidebar('all');
}

// ========================================================
// POP-UP FLUTUANTE DO CATÁLOGO DE ARQUIVOS MP3 SALVOS
// ========================================================
let activeAudioModalClose = null;

function getOrCreateAudioPopupRoot() {
  let el = document.getElementById('audio-catalog-popup');
  if (!el) {
    el = document.createElement('div');
    el.id = 'audio-catalog-popup';
    el.className = 'catalog-popup audio-catalog-popup hidden';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  }
  return el;
}

export function openAudioCatalogModal() {
  if (typeof activeAudioModalClose === 'function') activeAudioModalClose();
  const root = getOrCreateAudioPopupRoot();

  let activeCat = 'all';
  let searchTerm = '';
  let editingId = null;

  root.classList.remove('minimized');
  root.innerHTML =
    '<div class="modal-card catalog-popup-card aud-cat-card">' +
      '<div class="pin-viewer-header player-hub-header cat-compact-header" id="aud-drag-handle" title="Arraste para mover o catálogo">' +
        '<div class="cat-head-inline">' +
          '<span class="cat-head-icon">' + ICONS.music + '</span>' +
          '<h3>Catálogo de MP3</h3>' +
          '<span class="mini-badge" id="aud-cat-stats">0 faixas</span>' +
        '</div>' +
        '<div class="player-hub-win-controls">' +
          '<button type="button" class="mini-btn" id="aud-min-btn" title="Minimizar / Expandir">' + ICONS.minus + '</button>' +
          '<button type="button" class="mini-btn" id="aud-close-top" title="Fechar">' + ICONS.close + '</button>' +
        '</div>' +
      '</div>' +

      '<div class="catalog-tabs aud-cat-tabs" role="tablist">' +
        '<button type="button" class="modal-tab active" data-acat="all">Todas</button>' +
        '<button type="button" class="modal-tab" data-acat="fav">★ Favs</button>' +
        AUDIO_CATEGORIES.map((c) => '<button type="button" class="modal-tab" data-acat="' + c.id + '">' + c.label + '</button>').join('') +
      '</div>' +

      '<div class="catalog-toolbar aud-cat-toolbar">' +
        '<input type="text" id="aud-search-input" class="modal-input" placeholder="Buscar música ou efeito salvo..." />' +
        '<select id="aud-upload-cat" class="modal-select aud-upload-cat-sel" title="Categoria ao importar novos MP3s">' +
          AUDIO_CATEGORIES.map((c) => '<option value="' + c.id + '">' + c.label + '</option>').join('') +
        '</select>' +
        '<button type="button" class="btn btn-primary btn-sm" id="aud-btn-import">' + ICONS.plus + '<span>Subir MP3</span></button>' +
        '<input type="file" id="aud-modal-file" accept=".mp3,audio/mpeg,audio/*" multiple hidden />' +
      '</div>' +

      '<div class="modal-scroll-body aud-cat-scroll" id="aud-dropzone">' +
        '<div id="aud-tracks-list" class="aud-tracks-list"></div>' +
      '</div>' +

      '<div class="aud-modal-player-bar">' +
        '<div class="aud-mp-controls">' +
          '<button type="button" class="mini-btn" id="aud-mp-prev" title="Anterior">' + ICONS.prev + '</button>' +
          '<button type="button" class="mini-btn aud-play-primary" id="aud-mp-play" title="Play / Pause">' + ICONS.play + '</button>' +
          '<button type="button" class="mini-btn" id="aud-mp-stop" title="Parar">' + ICONS.stop + '</button>' +
          '<button type="button" class="mini-btn" id="aud-mp-next" title="Próxima">' + ICONS.next + '</button>' +
          '<button type="button" class="mini-btn" id="aud-mp-loop" title="Repetir (Loop)">' + ICONS.loop + '</button>' +
        '</div>' +
        '<div class="aud-mp-info">' +
          '<strong id="aud-mp-title">Nenhuma faixa tocando</strong>' +
          '<span id="aud-mp-time">0:00 / 0:00</span>' +
        '</div>' +
        '<div class="aud-mp-vol">' +
          '<button type="button" class="mini-btn" id="aud-mp-mute" title="Mudo">' + ICONS.vol + '</button>' +
          '<input type="range" id="aud-mp-vol" min="0" max="100" step="1" />' +
        '</div>' +
      '</div>' +
    '</div>';

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  const statsEl = root.querySelector('#aud-cat-stats');
  const searchEl = root.querySelector('#aud-search-input');
  const uploadCatEl = root.querySelector('#aud-upload-cat');
  const fileEl = root.querySelector('#aud-modal-file');
  const listEl = root.querySelector('#aud-tracks-list');
  const dropzone = root.querySelector('#aud-dropzone');
  const mpPlay = root.querySelector('#aud-mp-play');
  const mpLoop = root.querySelector('#aud-mp-loop');
  const mpTitle = root.querySelector('#aud-mp-title');
  const mpTime = root.querySelector('#aud-mp-time');
  const mpMute = root.querySelector('#aud-mp-mute');
  const mpVol = root.querySelector('#aud-mp-vol');

  root.querySelector('#aud-btn-import').onclick = () => fileEl.click();
  fileEl.onchange = async (e) => {
    const files = e.target.files;
    if (files && files.length) await importMp3Files(files, uploadCatEl.value || 'trilha');
    fileEl.value = '';
  };

  // Arrastar e soltar arquivos MP3 diretamente na janela
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('is-dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
  dropzone.addEventListener('drop', async (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-dragover');
    if (e.dataTransfer?.files?.length) {
      await importMp3Files(e.dataTransfer.files, uploadCatEl.value || 'trilha');
    }
  });

  root.querySelector('#aud-mp-prev').onclick = () => playStepTrack(-1);
  mpPlay.onclick = () => togglePlayPause();
  root.querySelector('#aud-mp-stop').onclick = () => stopPlayback();
  root.querySelector('#aud-mp-next').onclick = () => playStepTrack(1);
  mpLoop.onclick = () => toggleAudioLoop();
  mpMute.onclick = () => toggleAudioMute();
  mpVol.oninput = () => setAudioVolume(Number(mpVol.value) / 100);

  const renderList = () => {
    const q = searchTerm.trim().toLowerCase();
    const totalBytes = player.tracks.reduce((sum, t) => sum + (t.size || 0), 0);
    statsEl.textContent =
      player.tracks.length +
      (player.tracks.length === 1 ? ' faixa' : ' faixas') +
      (totalBytes > 0 ? ' • ' + formatSize(totalBytes) : '');

    const filtered = player.tracks.filter((t) => {
      if (activeCat === 'fav' && !t.favorite) return false;
      if (activeCat !== 'all' && activeCat !== 'fav' && t.category !== activeCat) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        (CAT_LABELS[t.category] || '').toLowerCase().includes(q) ||
        (t.fileName || '').toLowerCase().includes(q)
      );
    });

    listEl.innerHTML = '';
    if (!filtered.length) {
      listEl.innerHTML =
        '<div class="aud-empty-box">' +
          '<p class="hint-text" style="margin:0;">' +
            (player.tracks.length
              ? 'Nenhuma faixa encontrada nesse filtro.'
              : 'Nenhum arquivo MP3 salvo ainda. Clique em <strong>+ Subir MP3</strong> ou arraste seus arquivos para cá.') +
          '</p>' +
        '</div>';
      return;
    }

    filtered.forEach((tr) => {
      const isCurrent = tr.id === player.currentId;
      const isPlayingNow = isCurrent && player.isPlaying;
      const isEditing = editingId === tr.id;

      const card = document.createElement('div');
      card.className = 'aud-track-row' + (isCurrent ? ' is-current' : '') + (isPlayingNow ? ' is-playing' : '');

      if (isEditing) {
        card.innerHTML =
          '<div class="aud-edit-inline">' +
            '<input type="text" class="modal-input aud-edit-title" />' +
            '<select class="modal-select aud-edit-cat">' +
              AUDIO_CATEGORIES.map((c) => '<option value="' + c.id + '">' + c.label + '</option>').join('') +
            '</select>' +
            '<button type="button" class="btn btn-primary btn-sm aud-edit-save">Salvar</button>' +
            '<button type="button" class="mini-btn aud-edit-cancel" title="Cancelar">' + ICONS.close + '</button>' +
          '</div>';
        const inp = card.querySelector('.aud-edit-title');
        const sel = card.querySelector('.aud-edit-cat');
        inp.value = tr.title;
        sel.value = tr.category || 'trilha';
        card.querySelector('.aud-edit-save').onclick = async () => {
          const nextTitle = inp.value.trim() || tr.title;
          editingId = null;
          await updateTrackMeta(tr.id, { title: nextTitle, category: sel.value });
          showToast('Faixa atualizada.');
        };
        card.querySelector('.aud-edit-cancel').onclick = () => {
          editingId = null;
          renderList();
        };
        listEl.appendChild(card);
        setTimeout(() => inp.focus(), 0);
        return;
      }

      card.innerHTML =
        '<button type="button" class="mini-btn aud-row-play' + (isPlayingNow ? ' is-playing' : '') + '" title="' + (isPlayingNow ? 'Pausar' : 'Tocar') + '">' +
          (isPlayingNow ? ICONS.pause : ICONS.play) +
        '</button>' +
        '<div class="aud-row-main">' +
          '<strong class="aud-row-title"></strong>' +
          '<div class="aud-row-meta">' +
            '<span class="aud-cat-pill">' + (CAT_LABELS[tr.category] || 'MP3') + '</span>' +
            '<span>' + formatTime(tr.duration) + '</span>' +
            '<span>' + formatSize(tr.size) + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="aud-row-actions">' +
          '<button type="button" class="mini-btn aud-row-fav' + (tr.favorite ? ' is-fav' : '') + '" title="' + (tr.favorite ? 'Remover dos favoritos' : 'Fixar nos favoritos da barra lateral') + '">' +
            (tr.favorite ? ICONS.starOn : ICONS.starOff) +
          '</button>' +
          '<button type="button" class="mini-btn aud-row-edit" title="Renomear / Categoria">' + ICONS.edit + '</button>' +
          '<button type="button" class="mini-btn aud-row-del" title="Excluir MP3 salvo">' + ICONS.trash + '</button>' +
        '</div>';

      const titleNode = card.querySelector('.aud-row-title');
      titleNode.textContent = tr.title;
      titleNode.title = tr.title;

      card.querySelector('.aud-row-play').onclick = () => playTrackById(tr.id);
      card.querySelector('.aud-row-main').onclick = () => playTrackById(tr.id);
      card.querySelector('.aud-row-fav').onclick = () => updateTrackMeta(tr.id, { favorite: !tr.favorite });
      card.querySelector('.aud-row-edit').onclick = () => {
        editingId = tr.id;
        renderList();
      };
      card.querySelector('.aud-row-del').onclick = async () => {
        const ok = await showModalConfirm({
          title: 'Excluir Arquivo MP3',
          message: 'Remover "' + tr.title + '" permanentemente do catálogo salvo?',
          confirmText: 'Excluir'
        });
        if (ok) {
          await deleteTrackById(tr.id);
          showToast('Arquivo MP3 removido.');
        }
      };

      listEl.appendChild(card);
    });
  };

  const syncModalBar = (kind) => {
    const cur = getCurrentTrackMeta();
    if (kind === 'all' || kind === 'list' || kind === 'state') {
      renderList();
      mpTitle.textContent = cur ? cur.title : 'Nenhuma faixa tocando';
      mpPlay.innerHTML = player.isPlaying ? ICONS.pause : ICONS.play;
      mpPlay.classList.toggle('is-playing', player.isPlaying);
      mpLoop.classList.toggle('active', player.loopTrack);
    }
    const volPct = Math.round(player.volume * 100);
    mpVol.value = String(player.muted ? 0 : volPct);
    mpMute.innerHTML = player.muted || volPct === 0 ? ICONS.mute : ICONS.vol;

    const dur = Number.isFinite(audioEl.duration) && audioEl.duration > 0
      ? audioEl.duration
      : (cur?.duration || 0);
    const curT = cur ? audioEl.currentTime || 0 : 0;
    mpTime.textContent = formatTime(curT) + ' / ' + formatTime(dur);
  };

  root.querySelectorAll('.aud-cat-tabs .modal-tab').forEach((btn) => {
    btn.onclick = () => {
      activeCat = btn.dataset.acat;
      if (activeCat !== 'all' && activeCat !== 'fav') uploadCatEl.value = activeCat;
      root.querySelectorAll('.aud-cat-tabs .modal-tab').forEach((b) => b.classList.toggle('active', b === btn));
      renderList();
    };
  });

  searchEl.oninput = () => {
    searchTerm = searchEl.value;
    renderList();
  };

  // Posicionamento e arraste livre
  const positionModal = () => {
    const popW = root.offsetWidth || Math.min(540, window.innerWidth - 20);
    const popH = root.offsetHeight || Math.min(520, window.innerHeight - 76);
    const left = Math.max(8, Math.min(window.innerWidth - popW - 8, Math.round((window.innerWidth - popW) / 2)));
    const top = Math.max(50, Math.min(window.innerHeight - popH - 12, 56));
    root.style.left = left + 'px';
    root.style.top = top + 'px';
  };
  positionModal();

  const dragHandle = root.querySelector('#aud-drag-handle');
  let dragging = false;
  let offX = 0;
  let offY = 0;
  dragHandle.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    dragging = true;
    const rect = root.getBoundingClientRect();
    offX = e.clientX - rect.left;
    offY = e.clientY - rect.top;
    dragHandle.setPointerCapture?.(e.pointerId);
  });
  dragHandle.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const maxL = Math.max(8, window.innerWidth - root.offsetWidth - 8);
    const maxT = Math.max(50, window.innerHeight - 56);
    root.style.left = Math.max(8, Math.min(maxL, Math.round(e.clientX - offX))) + 'px';
    root.style.top = Math.max(50, Math.min(maxT, Math.round(e.clientY - offY))) + 'px';
  });
  const endDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    dragHandle.releasePointerCapture?.(e.pointerId);
  };
  dragHandle.addEventListener('pointerup', endDrag);
  dragHandle.addEventListener('pointercancel', endDrag);

  const minBtn = root.querySelector('#aud-min-btn');
  minBtn.onclick = () => {
    const minimized = root.classList.toggle('minimized');
    minBtn.innerHTML = minimized ? ICONS.plus : ICONS.minus;
  };

  listeners.add(syncModalBar);
  syncModalBar('all');

  const close = () => {
    listeners.delete(syncModalBar);
    root.classList.add('hidden');
    root.classList.remove('minimized');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
    if (activeAudioModalClose === close) activeAudioModalClose = null;
  };
  activeAudioModalClose = close;
  root.querySelector('#aud-close-top').onclick = close;
}

// ========================================================
// SINCRONIA ONLINE (HOST -> JOGADORES) & MINI-CONTROLE DO JOGADOR
// ========================================================
let netAudioMode = 'offline';
let netAudioStatus = 'offline';

const remoteAudio = {
  active: false,
  trackId: null,
  title: '',
  playing: false,
  loop: false,
  loadingPct: 0,
  isLoading: false,
  blocked: false,
  pendingState: null,
  requestedIds: new Set(),
  cache: new Map() // trackId -> { url, title }
};

function buildHostAudioPayload() {
  const cur = getCurrentTrackMeta();
  return {
    trackId: cur ? cur.id : null,
    title: cur ? cur.title : '',
    category: cur ? cur.category : 'trilha',
    playing: Boolean(cur && player.isPlaying),
    currentTime: cur ? Number(audioEl.currentTime) || 0 : 0,
    loop: Boolean(player.loopTrack),
    sentAt: Date.now()
  };
}

function emitHostAudioState(targetPeerId = null) {
  if (netAudioMode !== 'host' || netAudioStatus !== 'online') return;
  window.dispatchEvent(
    new CustomEvent('vtt:audio-state-changed', {
      detail: {
        audio: buildHostAudioPayload(),
        targetPeerId
      }
    })
  );
}

let unblockPrompted = false;

function bindPlayerSidebarAudio() {
  const root = document.getElementById('player-sidebar-audio');
  if (!root || root.dataset.audioBound === '1') return;
  root.dataset.audioBound = '1';

  const muteBtn = document.getElementById('pl-audio-mute');
  const volInp = document.getElementById('pl-audio-vol');
  const unlockBtn = document.getElementById('pl-audio-unlock');

  if (muteBtn) muteBtn.onclick = () => toggleAudioMute();
  if (volInp) volInp.oninput = () => setAudioVolume(Number(volInp.value) / 100);
  if (unlockBtn) {
    unlockBtn.onclick = async () => {
      try {
        await audioEl.play();
        remoteAudio.blocked = false;
        unblockPrompted = false;
        renderGuestAudioBar();
      } catch {
        showToast('Não foi possível iniciar o áudio.', 'error');
      }
    };
  }
}

function renderGuestAudioBar() {
  const legacyBar = document.getElementById('guest-audio-bar');
  if (legacyBar) legacyBar.remove();

  const titleEl = document.getElementById('pl-audio-title');
  const statusEl = document.getElementById('pl-audio-status');
  const liveBadge = document.getElementById('player-audio-live-badge');
  const unlockBtn = document.getElementById('pl-audio-unlock');
  const muteBtn = document.getElementById('pl-audio-mute');
  const volInp = document.getElementById('pl-audio-vol');
  const volValEl = document.getElementById('pl-audio-vol-val');

  // Mantém volume e mudo sempre ativos no menu lateral do jogador
  const volPct = Math.round(player.volume * 100);
  if (volInp) volInp.value = String(player.muted ? 0 : volPct);
  if (volValEl) volValEl.textContent = player.muted ? '0%' : volPct + '%';
  if (muteBtn) {
    muteBtn.innerHTML = player.muted || volPct === 0 ? ICONS.mute : ICONS.vol;
    muteBtn.title = player.muted ? 'Ativar som' : 'Silenciar';
  }

  const isRemoteActive =
    netAudioMode === 'guest' &&
    netAudioStatus === 'online' &&
    remoteAudio.active &&
    Boolean(remoteAudio.trackId);

  if (isRemoteActive) {
    if (titleEl) {
      titleEl.textContent = remoteAudio.title || 'Música do Mestre';
      titleEl.title = titleEl.textContent;
    }
    if (remoteAudio.isLoading) {
      if (statusEl) {
        statusEl.textContent =
          remoteAudio.loadingPct > 0
            ? 'Baixando (' + remoteAudio.loadingPct + '%)'
            : 'Recebendo...';
      }
      if (liveBadge) {
        liveBadge.textContent = remoteAudio.loadingPct > 0 ? remoteAudio.loadingPct + '%' : '...';
        liveBadge.classList.remove('is-playing-badge');
      }
    } else if (remoteAudio.blocked) {
      if (statusEl) statusEl.textContent = 'Bloqueado';
      if (liveBadge) {
        liveBadge.textContent = 'Ativar';
        liveBadge.classList.remove('is-playing-badge');
      }
      // Se o navegador bloqueou autoplay, abre o menu lateral para o botão "Ativar Som" ficar visível
      if (!unblockPrompted) {
        unblockPrompted = true;
        document.getElementById('player-sidebar')?.classList.remove('collapsed');
        const subcard = document.getElementById('player-subcard-audio');
        if (subcard) subcard.open = true;
        showToast('Música iniciada — toque em "Ativar Som" no menu lateral.');
      }
    } else if (remoteAudio.playing) {
      unblockPrompted = false;
      if (statusEl) statusEl.textContent = remoteAudio.loop ? 'Loop' : 'Tocando';
      if (liveBadge) {
        liveBadge.textContent = '▶ Som';
        liveBadge.classList.add('is-playing-badge');
      }
    } else {
      unblockPrompted = false;
      if (statusEl) statusEl.textContent = 'Pausado';
      if (liveBadge) {
        liveBadge.textContent = 'Pausa';
        liveBadge.classList.remove('is-playing-badge');
      }
    }
    if (unlockBtn) unlockBtn.classList.toggle('hidden', !remoteAudio.blocked);
    return;
  }

  unblockPrompted = false;
  if (unlockBtn) unlockBtn.classList.add('hidden');

  // Prévia local caso esteja alternando para Visão Jogador no mesmo aparelho
  const localCur = netAudioMode !== 'guest' ? getCurrentTrackMeta() : null;
  if (localCur) {
    if (titleEl) {
      titleEl.textContent = localCur.title;
      titleEl.title = localCur.title;
    }
    if (statusEl) statusEl.textContent = player.isPlaying ? 'Tocando' : 'Pausado';
    if (liveBadge) {
      liveBadge.textContent = player.isPlaying ? '▶ Som' : 'Pausa';
      liveBadge.classList.toggle('is-playing-badge', player.isPlaying);
    }
    return;
  }

  if (titleEl) {
    titleEl.textContent = 'Nenhuma música tocando';
    titleEl.title = '';
  }
  if (statusEl) statusEl.textContent = netAudioMode === 'guest' ? 'Aguardando' : 'Off';
  if (liveBadge) {
    liveBadge.textContent = 'Off';
    liveBadge.classList.remove('is-playing-badge');
  }
}
async function applyRemoteAudioState(st) {
  if (netAudioMode !== 'guest') return;

  if (!st || !st.trackId) {
    remoteAudio.active = false;
    remoteAudio.trackId = null;
    remoteAudio.playing = false;
    remoteAudio.isLoading = false;
    remoteAudio.blocked = false;
    remoteAudio.pendingState = null;
    audioEl.pause();
    audioEl.currentTime = 0;
    renderGuestAudioBar();
    return;
  }

  remoteAudio.active = true;
  remoteAudio.trackId = st.trackId;
  remoteAudio.title = st.title || 'Música do Mestre';
  remoteAudio.playing = Boolean(st.playing);
  remoteAudio.loop = Boolean(st.loop);
  remoteAudio.pendingState = st;

  const cached = remoteAudio.cache.get(st.trackId);
  if (!cached) {
    remoteAudio.isLoading = true;
    remoteAudio.loadingPct = 0;
    renderGuestAudioBar();
    if (!remoteAudio.requestedIds.has(st.trackId)) {
      remoteAudio.requestedIds.add(st.trackId);
      window.dispatchEvent(
        new CustomEvent('vtt:audio-request-track', { detail: { trackId: st.trackId } })
      );
    }
    return;
  }

  remoteAudio.isLoading = false;
  if (player.currentId !== st.trackId || player.currentUrl !== cached.url) {
    player.currentId = st.trackId;
    player.currentUrl = cached.url;
    audioEl.src = cached.url;
  }

  audioEl.loop = Boolean(st.loop);
  audioEl.volume = player.volume;
  audioEl.muted = player.muted;

  const elapsed = st.playing && st.sentAt ? Math.max(0, (Date.now() - st.sentAt) / 1000) : 0;
  let targetTime = Math.max(0, (Number(st.currentTime) || 0) + elapsed);
  if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
    if (st.loop) targetTime = targetTime % audioEl.duration;
    else targetTime = Math.min(targetTime, Math.max(0, audioEl.duration - 0.25));
  }

  if (!Number.isFinite(audioEl.currentTime) || Math.abs(audioEl.currentTime - targetTime) > 1.2) {
    try {
      audioEl.currentTime = targetTime;
    } catch {
      // ignora enquanto metadata carrega
    }
  }

  if (st.playing) {
    try {
      await audioEl.play();
      remoteAudio.blocked = false;
    } catch {
      remoteAudio.blocked = true;
    }
  } else {
    audioEl.pause();
    remoteAudio.blocked = false;
  }

  renderGuestAudioBar();
}

function clearRemoteAudioSession() {
  if (remoteAudio.active) {
    audioEl.pause();
    audioEl.removeAttribute('src');
    audioEl.load();
    player.currentId = null;
    player.currentUrl = null;
    player.isPlaying = false;
  }
  for (const item of remoteAudio.cache.values()) {
    try { URL.revokeObjectURL(item.url); } catch {}
  }
  remoteAudio.cache.clear();
  remoteAudio.requestedIds.clear();
  remoteAudio.active = false;
  remoteAudio.trackId = null;
  remoteAudio.playing = false;
  remoteAudio.isLoading = false;
  remoteAudio.blocked = false;
  remoteAudio.pendingState = null;
  renderGuestAudioBar();
}

function initAudioMultiplayerSync() {
    listeners.add((kind) => {
    if (kind === 'volume' || kind === 'state' || kind === 'all') {
      renderGuestAudioBar();
    }
  });

  window.addEventListener('vtt:net-status', (e) => {
    const d = e.detail || {};
    const prevMode = netAudioMode;
    netAudioMode = d.mode || 'offline';
    netAudioStatus = d.status || 'offline';

    if (prevMode === 'guest' && (netAudioMode !== 'guest' || netAudioStatus !== 'online')) {
      clearRemoteAudioSession();
    }
    if (netAudioMode === 'host' && netAudioStatus === 'online' && player.currentId) {
      emitHostAudioState();
    }
    renderGuestAudioBar();
  });

  // Mestre: jogador novo entrou na sala -> envia estado atual do áudio
  window.addEventListener('vtt:audio-host-sync-request', (e) => {
    const peerId = e.detail?.peerId || null;
    if (player.currentId) {
      emitHostAudioState(peerId);
    }
  });

  // Mestre: jogador pediu o arquivo MP3 -> lê do IndexedDB e devolve o buffer ao multiplayer.js
  window.addEventListener('vtt:audio-host-send-track', async (e) => {
    const { peerId, trackId } = e.detail || {};
    if (!peerId || !trackId) return;
    try {
      const rec = await dbGetTrack(trackId);
      if (!rec?.blob) return;
      const buffer = await rec.blob.arrayBuffer();
      window.dispatchEvent(
        new CustomEvent('vtt:audio-host-track-ready', {
          detail: {
            peerId,
            trackId: rec.id,
            title: rec.title || 'Faixa MP3',
            mimeType: rec.mimeType || rec.blob.type || 'audio/mpeg',
            buffer
          }
        })
      );
    } catch (err) {
      console.error('Erro ao ler MP3 para envio online:', err);
    }
  });

  // Jogador: recebeu atualização de Play/Pause/Seek/Loop do Mestre
  window.addEventListener('vtt:audio-remote-state', (e) => {
    applyRemoteAudioState(e.detail?.audio || null);
  });

  // Jogador: progresso do download dos pedaços do MP3
  window.addEventListener('vtt:audio-track-progress', (e) => {
    const { trackId, pct } = e.detail || {};
    if (trackId && trackId === remoteAudio.trackId && remoteAudio.isLoading) {
      remoteAudio.loadingPct = Math.max(0, Math.min(100, Number(pct) || 0));
      renderGuestAudioBar();
    }
  });

  // Jogador: arquivo MP3 completo chegou -> salva no cache da sessão e sincroniza
  window.addEventListener('vtt:audio-track-arrived', (e) => {
    const { trackId, blob, title } = e.detail || {};
    if (!trackId || !blob) return;
    remoteAudio.requestedIds.delete(trackId);
    if (!remoteAudio.cache.has(trackId)) {
      const url = URL.createObjectURL(blob);
      remoteAudio.cache.set(trackId, { url, title: title || 'Música do Mestre' });
    }
    if (remoteAudio.pendingState && remoteAudio.pendingState.trackId === trackId) {
      applyRemoteAudioState(remoteAudio.pendingState);
    }
  });
}

export async function initAudioSystem() {
  bindSidebarAudioPlayer();
  bindPlayerSidebarAudio();
  initAudioMultiplayerSync();
  await refreshTracksList();
  renderGuestAudioBar();
}
// FIM DO AUDIO.JS
