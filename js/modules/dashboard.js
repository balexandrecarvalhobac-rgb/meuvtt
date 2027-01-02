/**
 * Dashboard Inicial do VTT Modular.
 * Separa a entrada em dois caminhos:
 * 1. Área do Mestre (continuar campanha local, importar .json ou iniciar nova campanha).
 * 2. Sala Convidada (entrar como Jogador por código ou link ?room=).
 */

import {
  state,
  setRole,
  hydrateProject,
  getSerializableProject
} from '../core/state.js';
import {
  loadProjectState,
  saveProjectState,
  importBundleJSON,
  getMediaRecord
} from '../core/storage.js';
import {
  joinMultiplayerRoom,
  disconnectMultiplayer,
  getPlayerVaultCharacters,
  savePlayerVaultCharacter,
  removePlayerVaultCharacter,
  syncVaultCharacterToHost
} from './multiplayer.js';
import { openPlayerHub } from './players.js';
import { showToast, showModalConfirm } from './ui.js';
import { getUiIcon, getIconMarkup, getDefaultIconForPin } from './icons.js';

let dashBoardRef = null;
let dashInitialized = false;
let dashIsOpen = false;
let dashCanReturn = false;
let dashViewMode = 'home'; // 'home' | 'characters'
let dashTempUrls = [];
let lastNetState = { mode: 'offline', status: 'offline', statusDetail: '', roomCode: '' };

function revokeDashTempUrls() {
  dashTempUrls.forEach((u) => URL.revokeObjectURL(u));
  dashTempUrls = [];
}

function ensureDashboardVaultStyles() {
  if (document.getElementById('vtt-dash-vault-css')) return;
  const style = document.createElement('style');
  style.id = 'vtt-dash-vault-css';
  style.textContent = `
    .player-hub-popup.is-standalone-sheet { z-index: 10050 !important; }
    #modal-root:not(.hidden) { z-index: 10120 !important; }
    #toast-root { z-index: 10200 !important; }
    .dash-vault-badge {
      display: inline-flex; align-items: center; justify-content: center;
      min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px;
      font-size: 11px; font-weight: 700;
      background: rgba(56, 189, 248, 0.22); color: var(--accent-bright, #38bdf8);
    }
    .dash-vault-badge.has-pending {
      background: rgba(245, 158, 11, 0.28); color: #fbbf24;
    }
    .dash-chars-panel { display: flex; flex-direction: column; gap: 14px; }
    .dash-chars-head {
      display: flex; align-items: center; justify-content: space-between;
      gap: 12px; flex-wrap: wrap;
    }
    .dash-chars-grid {
      display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
      gap: 14px;
    }
    .dash-char-card {
      display: flex; flex-direction: column; gap: 12px;
      padding: 16px; border-radius: 14px;
      border: 1px solid var(--border-subtle, rgba(148,163,184,0.22));
    }
    .dash-char-top { display: flex; align-items: center; gap: 12px; min-width: 0; }
    .dash-char-avatar {
      width: 52px; height: 52px; border-radius: 12px; flex-shrink: 0;
      display: flex; align-items: center; justify-content: center;
      overflow: hidden; border: 2px solid var(--accent-bright, #38bdf8);
      background: rgba(15, 23, 42, 0.35);
    }
    .dash-char-avatar img { width: 100%; height: 100%; object-fit: cover; }
    .dash-char-info { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 3px; }
    .dash-char-info strong {
      font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .dash-char-badges { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .dash-sync-pill {
      display: inline-flex; align-items: center; gap: 4px;
      font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px;
    }
    .dash-sync-pill.is-ok {
      background: rgba(16, 185, 129, 0.16); color: #10b981;
    }
    .dash-sync-pill.is-pending {
      background: rgba(245, 158, 11, 0.2); color: #f59e0b;
    }
    .dash-char-actions {
      display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between;
    }
    .dash-char-actions-main { display: flex; flex-wrap: wrap; gap: 6px; flex: 1; }
    .dash-standalone-footer {
      display: flex; align-items: center; justify-content: space-between;
      gap: 10px; flex-wrap: wrap;
      padding: 10px 14px; border-top: 1px solid var(--border-subtle, rgba(148,163,184,0.2));
      background: rgba(15, 23, 42, 0.18);
    }
    .dash-standalone-meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .dash-standalone-meta strong { font-size: 12.5px; }
    .dash-standalone-meta .hint-text { font-size: 11px; margin: 0; }
  `;
  document.head.appendChild(style);
}

function normalizeCode(raw) {
  return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

function getInvitedRoomFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    return normalizeCode(params.get('room'));
  } catch {
    return '';
  }
}

function summarizeLocalCampaign(saved) {
  if (!saved || !Array.isArray(saved.scenes) || saved.scenes.length === 0) {
    return { hasData: false, title: 'Nenhuma campanha salva ainda', detail: 'Comece um mapa do zero ou importe um arquivo .json.' };
  }

  const sceneCount = saved.scenes.length;
  let pinCount = 0;
  let playerCount = 0;
  let hasMapImage = false;

  for (const sc of saved.scenes) {
    if (sc.imageId) hasMapImage = true;
    for (const p of sc.pins || []) {
      pinCount += 1;
      if (p.type === 'player' || (p.type === 'npc' && p.roleTag === 'player')) {
        playerCount += 1;
      }
    }
  }

  const customCount = Array.isArray(saved.customCatalog) ? saved.customCatalog.length : 0;
  const activeScene = saved.scenes.find((s) => s.id === saved.activeSceneId) || saved.scenes[0];
  const renamed = activeScene?.name && activeScene.name !== 'Mapa Principal';
  const hasData = sceneCount > 1 || pinCount > 0 || hasMapImage || customCount > 0 || renamed;

  if (!hasData) {
    return { hasData: false, title: 'Mesa limpa pronta para criar', detail: 'Nenhum mapa ou personagem configurado ainda.' };
  }

  const parts = [
    sceneCount + (sceneCount === 1 ? ' mapa' : ' mapas'),
    pinCount + (pinCount === 1 ? ' pin' : ' pins')
  ];
  if (playerCount > 0) {
    parts.push(playerCount + (playerCount === 1 ? ' jogador' : ' jogadores'));
  }

  return {
    hasData: true,
    title: activeScene?.name || 'Mapa Principal',
    detail: parts.join(' • ')
  };
}

function getOrCreateDashboardEl() {
  let el = document.getElementById('vtt-dashboard');
  if (!el) {
    el = document.createElement('div');
    el.id = 'vtt-dashboard';
    el.className = 'vtt-dashboard hidden';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  }
  return el;
}

function updateGuestConnectingUI() {
  const statusBox = document.getElementById('dash-guest-status');
  const joinBtn = document.getElementById('dash-btn-join');
  const cancelBtn = document.getElementById('dash-btn-cancel-join');
  const codeInp = document.getElementById('dash-guest-code');
  const nickInp = document.getElementById('dash-guest-nick');
  if (!statusBox || !joinBtn) return;

  const isGuestConnecting = lastNetState.mode === 'guest' && lastNetState.status === 'connecting';
  const isGuestOnline = lastNetState.mode === 'guest' && lastNetState.status === 'online';

  if (isGuestConnecting) {
    statusBox.classList.remove('hidden');
    statusBox.textContent = lastNetState.statusDetail || 'Conectando à sala...';
    joinBtn.disabled = true;
    joinBtn.querySelector('span').textContent = 'Conectando...';
    if (cancelBtn) cancelBtn.classList.remove('hidden');
    if (codeInp) codeInp.disabled = true;
    if (nickInp) nickInp.disabled = true;
  } else if (isGuestOnline) {
    statusBox.classList.remove('hidden');
    statusBox.textContent = 'Conectado à sala ' + (lastNetState.roomCode || '') + '!';
    joinBtn.disabled = false;
    joinBtn.querySelector('span').textContent = 'Trocar de Sala';
    if (cancelBtn) cancelBtn.classList.add('hidden');
    if (codeInp) codeInp.disabled = false;
    if (nickInp) nickInp.disabled = false;
  } else {
    statusBox.classList.add('hidden');
    statusBox.textContent = '';
    joinBtn.disabled = false;
    joinBtn.querySelector('span').textContent = 'Entrar na Sala';
    if (cancelBtn) cancelBtn.classList.add('hidden');
    if (codeInp) codeInp.disabled = false;
    if (nickInp) nickInp.disabled = false;
  }
}

export function closeDashboard() {
  const el = document.getElementById('vtt-dashboard');
  if (!el) return;
  dashIsOpen = false;
  dashViewMode = 'home';
  revokeDashTempUrls();
  el.classList.add('hidden');
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '';
}

export async function openDashboard({ isInitial = false, initialView = 'home' } = {}) {
  ensureDashboardVaultStyles();
  revokeDashTempUrls();

  const el = getOrCreateDashboardEl();
  dashIsOpen = true;
  dashCanReturn = !isInitial;
  dashViewMode = initialView === 'characters' ? 'characters' : 'home';

  let savedLocal = null;
  try {
    savedLocal = await loadProjectState();
  } catch {
    savedLocal = document.body?.dataset?.netRole === 'guest' ? null : getSerializableProject();
  }

  const info = summarizeLocalCampaign(savedLocal);
  const invitedCode = getInvitedRoomFromUrl();
  const savedNick = (localStorage.getItem('vtt_net_nick') || '').trim();
  const isGuestNow = document.body?.dataset?.netRole === 'guest';
  const themeBtnLabel = (document.getElementById('btn-toggle-theme')?.textContent || '☾ Tema').trim();
  const vaultChars = getPlayerVaultCharacters();
  const pendingCount = vaultChars.filter((c) => c.pendingSync).length;

  el.innerHTML =
    '<div class="dash-shell">' +
      '<header class="dash-topbar">' +
        '<div class="dash-brand">' +
          '<span class="brand-dot"></span>' +
          '<div>' +
            '<strong>VTT Modular</strong>' +
            '<span class="dash-subtitle">Mesa Virtual D&amp;D 5e • P2P &amp; Offline</span>' +
          '</div>' +
        '</div>' +
        '<div class="dash-top-actions">' +
          '<button type="button" class="btn ' + (dashViewMode === 'characters' ? 'btn-primary' : 'btn-secondary') + ' btn-sm" id="dash-btn-my-chars">' +
            getUiIcon('user', 13) +
            '<span>Meus Personagens</span>' +
            '<span class="dash-vault-badge' + (pendingCount > 0 ? ' has-pending' : '') + '">' + vaultChars.length + '</span>' +
          '</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" id="dash-btn-theme">' + themeBtnLabel + '</button>' +
          (dashCanReturn
            ? '<button type="button" class="btn btn-secondary btn-sm" id="dash-btn-return">' + getUiIcon('close', 13) + '<span>Voltar à Mesa</span></button>'
            : '') +
        '</div>' +
      '</header>' +

      '<div id="dash-home-view" class="' + (dashViewMode === 'characters' ? 'hidden' : '') + '">' +
      '<div class="dash-hero">' +
        '<h1>Como você quer entrar hoje?</h1>' +
        '<p>Crie e mestre sua própria campanha com mapas, fichas e combate 5e, ou entre direto na sala de um Mestre convidado.</p>' +
      '</div>' +

      '<div class="dash-grid">' +
        '<!-- CARD 1: MESTRE -->' +
        '<section class="dash-card dash-card-gm glass' + (!invitedCode ? ' is-highlighted' : '') + '">' +
          '<div class="dash-card-badge">Mestre da Mesa</div>' +
          '<div class="dash-card-head">' +
            '<div class="dash-card-icon">' + getUiIcon('swords', 24) + '</div>' +
            '<div>' +
              '<h2>Criar &amp; Mestrar</h2>' +
              '<p>Monte mapas, gerencie NPCs, combate, catálogo e abra uma sala online para seus jogadores.</p>' +
            '</div>' +
          '</div>' +

          '<div class="dash-meta-box">' +
            '<span class="dash-meta-label">Campanha neste navegador</span>' +
            '<strong id="dash-gm-title"></strong>' +
            '<span class="hint-text" id="dash-gm-detail"></span>' +
          '</div>' +

          '<div class="dash-card-actions">' +
            '<button type="button" class="btn btn-primary dash-cta-btn" id="dash-btn-gm-continue">' +
              getUiIcon('open', 15) +
              '<span>' + (info.hasData ? 'Continuar Campanha' : 'Entrar no Criador de Mestre') + '</span>' +
            '</button>' +
            '<div class="dash-sub-actions">' +
              '<button type="button" class="btn btn-secondary btn-sm" id="dash-btn-gm-import">' +
                getUiIcon('fileText', 13) + '<span>Importar .json</span>' +
              '</button>' +
              (info.hasData
                ? '<button type="button" class="btn btn-danger-ghost btn-sm" id="dash-btn-gm-new">' +
                    getUiIcon('plus', 13) + '<span>Nova do Zero</span>' +
                  '</button>'
                : '') +
            '</div>' +
            '<input type="file" id="dash-input-import" accept=".json,application/json" hidden />' +
          '</div>' +
          (isGuestNow
            ? '<p class="hint-text">Você está em uma sala convidada. Entrar como Mestre desconecta da sala atual e carrega sua campanha local.</p>'
            : '') +
        '</section>' +

        '<!-- CARD 2: JOGADOR / CONVIDADO -->' +
        '<section class="dash-card dash-card-player glass' + (invitedCode ? ' is-highlighted' : '') + '">' +
          '<div class="dash-card-badge is-player">' +
            (invitedCode ? 'Convite Detectado • ' + invitedCode : 'Sala Convidada') +
          '</div>' +
          '<div class="dash-card-head">' +
            '<div class="dash-card-icon is-player">' + getUiIcon('users', 24) + '</div>' +
            '<div>' +
              '<h2>Entrar como Jogador</h2>' +
              '<p>Conecte-se à mesa do seu Mestre usando o código da sala para jogar, rolar dados 3D e acessar sua ficha.</p>' +
            '</div>' +
          '</div>' +

          '<div class="dash-form">' +
            '<label class="field">' +
              '<span>Seu Nome</span>' +
              '<input class="modal-input" id="dash-guest-nick" type="text" maxlength="28" placeholder="Ex.: Jogador" />' +
            '</label>' +
            '<label class="field">' +
              '<span>Código da Sala do Mestre</span>' +
              '<input class="modal-input dash-code-input" id="dash-guest-code" type="text" maxlength="12" placeholder="Ex.: VTT-4K9P" />' +
            '</label>' +
          '</div>' +

          '<div id="dash-guest-status" class="dash-status-banner hidden"></div>' +

          '<div class="dash-card-actions">' +
            '<button type="button" class="btn btn-primary dash-cta-btn" id="dash-btn-join">' +
              getUiIcon('wifi', 15) + '<span>Entrar na Sala</span>' +
            '</button>' +
            '<button type="button" class="btn btn-danger-ghost btn-sm hidden" id="dash-btn-cancel-join">' +
              getUiIcon('close', 13) + '<span>Cancelar Conexão</span>' +
            '</button>' +
          '</div>' +
                      '<button type="button" class="btn btn-secondary btn-sm" id="dash-btn-open-chars-card">' +
              getUiIcon('fileText', 13) +
              '<span>Meus Personagens (' + vaultChars.length + ')' + (pendingCount > 0 ? ' • ' + pendingCount + ' pendente' + (pendingCount > 1 ? 's' : '') : '') + '</span>' +
            '</button>' +
          '<p class="hint-text">Edite suas fichas vinculadas às campanhas pelo menu <strong>Meus Personagens</strong> mesmo com o Mestre offline.</p>' +
        '</section>' +
      '</div>' +
      '</div>' +

      '<section id="dash-chars-view" class="dash-chars-panel ' + (dashViewMode === 'characters' ? '' : 'hidden') + '">' +
        '<div class="dash-chars-head">' +
          '<div>' +
            '<h2 style="margin:0;">Meus Personagens</h2>' +
            '<p class="hint-text" style="margin:2px 0 0;">Cada ficha fica vinculada à sua campanha. Ao salvar, enviamos o sinal para o Mestre (ou sincronizamos assim que você entrar na sala).</p>' +
          '</div>' +
          '<button type="button" class="btn btn-secondary btn-sm" id="dash-btn-chars-back">' + getUiIcon('close', 13) + '<span>Voltar</span></button>' +
        '</div>' +
        '<div id="dash-chars-grid" class="dash-chars-grid"></div>' +
      '</section>' +
    '</div>';

  el.querySelector('#dash-gm-title').textContent = info.title;
  el.querySelector('#dash-gm-detail').textContent = info.detail;

  const nickInp = el.querySelector('#dash-guest-nick');
  const codeInp = el.querySelector('#dash-guest-code');
  nickInp.value = savedNick;
  codeInp.value = invitedCode || (lastNetState.mode === 'guest' ? lastNetState.roomCode : '');

  codeInp.oninput = () => {
    codeInp.value = normalizeCode(codeInp.value);
  };

  // Alternar tema usando o botão já existente da topbar
  const dashThemeBtn = el.querySelector('#dash-btn-theme');
  dashThemeBtn.onclick = () => {
    const mainThemeBtn = document.getElementById('btn-toggle-theme');
    if (mainThemeBtn) {
      mainThemeBtn.click();
      dashThemeBtn.textContent = mainThemeBtn.textContent.trim();
    }
  };

  const retBtn = el.querySelector('#dash-btn-return');
  if (retBtn) {
    retBtn.onclick = () => closeDashboard();
  }

  // Ação: Continuar / Entrar como Mestre
  el.querySelector('#dash-btn-gm-continue').onclick = async () => {
    if (document.body?.dataset?.netRole === 'guest') {
      disconnectMultiplayer(true);
      try {
        const localProj = await loadProjectState();
        hydrateProject(localProj);
      } catch {
        hydrateProject(null);
      }
    }
    setRole('gm');
    closeDashboard();
    if (dashBoardRef) {
      await dashBoardRef.syncSceneImage();
      dashBoardRef.fitToScreen();
    }
  };

  // Ação: Importar .json direto pela Dashboard
  const importInput = el.querySelector('#dash-input-import');
  el.querySelector('#dash-btn-gm-import').onclick = () => importInput.click();
  importInput.onchange = async (e) => {
    const file = e.target.files?.[0];
    importInput.value = '';
    if (!file) return;
    try {
      if (document.body?.dataset?.netRole === 'guest') {
        disconnectMultiplayer(true);
      }
      const project = await importBundleJSON(file);
      hydrateProject(project);
      setRole('gm');
      closeDashboard();
      if (dashBoardRef) {
        await dashBoardRef.syncSceneImage();
        dashBoardRef.fitToScreen();
      }
      showToast('Campanha importada com sucesso!');
    } catch (err) {
      showToast(err?.message || 'Erro ao importar arquivo .json.', 'error');
    }
  };

  // Ação: Nova Campanha do Zero
  const newBtn = el.querySelector('#dash-btn-gm-new');
  if (newBtn) {
    newBtn.onclick = async () => {
      const ok = await showModalConfirm({
        title: 'Criar Nova Campanha do Zero',
        message: 'Isso vai limpar os mapas atuais salvos neste navegador. Dica: exporte um .json antes se quiser guardar esta campanha.',
        confirmText: 'Criar Nova Campanha'
      });
      if (!ok) return;

      if (document.body?.dataset?.netRole === 'guest') {
        disconnectMultiplayer(true);
      }
      hydrateProject(null);
      setRole('gm');
      await saveProjectState(getSerializableProject()).catch(() => {});
      closeDashboard();
      if (dashBoardRef) {
        await dashBoardRef.syncSceneImage();
        dashBoardRef.fitToScreen();
      }
      showToast('Nova campanha pronta!');
    };
  }

  // Ação: Entrar na Sala Convidada (Jogador)
  const triggerJoin = () => {
    const code = normalizeCode(codeInp.value);
    const nick = nickInp.value.trim() || 'Jogador';
    if (!code) {
      showToast('Digite o código da sala fornecido pelo Mestre.', 'error');
      codeInp.focus();
      return;
    }
    joinMultiplayerRoom(code, nick);
  };

  el.querySelector('#dash-btn-join').onclick = triggerJoin;
  codeInp.onkeydown = (e) => {
    if (e.key === 'Enter') triggerJoin();
  };
  nickInp.onkeydown = (e) => {
    if (e.key === 'Enter') {
      if (codeInp.value.trim()) triggerJoin();
      else codeInp.focus();
    }
  };

    el.querySelector('#dash-btn-cancel-join').onclick = () => {
    disconnectMultiplayer(true);
  };

  const renderMyCharactersList = async () => {
    const grid = el.querySelector('#dash-chars-grid');
    if (!grid) return;
    const list = getPlayerVaultCharacters();
    grid.innerHTML = '';

    if (!list.length) {
      grid.innerHTML =
        '<div class="dash-card glass" style="grid-column:1/-1;">' +
          '<strong>Nenhum personagem vinculado ainda</strong>' +
          '<p class="hint-text" style="margin:6px 0 0;">Entre na sala do seu Mestre uma vez e crie ou assuma seu personagem. Ele ficará salvo aqui vinculado à campanha para você editar a ficha quando quiser.</p>' +
        '</div>';
      return;
    }

    for (const entry of list) {
      const p = entry.pin;
      const pColor = p.color || '#38bdf8';
      const clsTxt = p.sheet?.className?.trim()
        ? p.sheet.className + (p.sheet.subclassName ? ' (' + p.sheet.subclassName + ')' : '') + ' • Nv ' + (p.sheet.level || 1)
        : 'Ficha D&D 5e • Nv ' + (p.sheet?.level || 1);

      const card = document.createElement('article');
      card.className = 'dash-char-card glass';
      card.innerHTML =
        '<div class="dash-char-top">' +
          '<div class="dash-char-avatar" style="border-color:' + pColor + ';background:' + pColor + '22;">' +
            '<span class="pin-avatar-svg" style="color:' + pColor + '">' + getIconMarkup(p.iconId || getDefaultIconForPin(p), 24) + '</span>' +
          '</div>' +
          '<div class="dash-char-info">' +
            '<strong class="dc-name"></strong>' +
            '<span class="hint-text dc-cls" style="margin:0;"></span>' +
            '<span class="hint-text" style="margin:0;">♥ ' + (p.hp ?? 20) + '/' + (p.maxHp ?? 20) + ' • 🛡 CA ' + (p.ac ?? 10) + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="dash-char-badges">' +
          '<span class="mini-badge dc-camp"></span>' +
          (entry.roomCode ? '<span class="mini-badge">Sala ' + entry.roomCode + '</span>' : '') +
          '<span class="dash-sync-pill ' + (entry.pendingSync ? 'is-pending' : 'is-ok') + '">' +
            (entry.pendingSync ? 'Alterações pendentes' : 'Sincronizado') +
          '</span>' +
        '</div>' +
        '<div class="dash-char-actions">' +
          '<div class="dash-char-actions-main">' +
            '<button type="button" class="btn btn-primary btn-sm dc-btn-edit">' + getUiIcon('fileText', 13) + '<span>Abrir Ficha</span></button>' +
            '<button type="button" class="btn btn-secondary btn-sm dc-btn-sync">' + getUiIcon('wifi', 13) + '<span>Sincronizar</span></button>' +
            (entry.roomCode
              ? '<button type="button" class="btn btn-secondary btn-sm dc-btn-enter">' + getUiIcon('open', 13) + '<span>Entrar</span></button>'
              : '') +
          '</div>' +
          '<button type="button" class="mini-btn dc-btn-del" title="Remover desta lista">' + getUiIcon('trash', 12) + '</button>' +
        '</div>';

      card.querySelector('.dc-name').textContent = p.name || 'Personagem';
      card.querySelector('.dc-cls').textContent = clsTxt;
      card.querySelector('.dc-camp').textContent = 'Campanha: ' + (entry.campaignName || 'Vinculada');

      // Carrega retrato/sprite salvo no IndexedDB
      const imgId = p.dialogueImageId || p.sprites?.front || p.sprites?.right || p.sprites?.left || p.sprites?.back;
      if (imgId) {
        getMediaRecord(imgId).then((rec) => {
          if (!rec?.blob || !dashIsOpen) return;
          const url = URL.createObjectURL(rec.blob);
          dashTempUrls.push(url);
          const avBox = card.querySelector('.dash-char-avatar');
          if (avBox) avBox.innerHTML = '<img src="' + url + '" alt="" />';
        }).catch(() => {});
      }

      const runSync = async (pinObj, btnEl = null) => {
        if (btnEl) {
          btnEl.disabled = true;
          const sp = btnEl.querySelector('span');
          if (sp) sp.textContent = 'Enviando...';
        }
        savePlayerVaultCharacter({
          pin: pinObj,
          sceneId: entry.sceneId,
          campaignName: entry.campaignName,
          roomCode: entry.roomCode,
          pendingSync: true,
          queueOffline: true
        });
        const res = await syncVaultCharacterToHost(entry.pinId, entry.roomCode);
        if (btnEl) {
          btnEl.disabled = false;
          const sp = btnEl.querySelector('span');
          if (sp) sp.textContent = 'Sincronizar';
        }
        if (res.ok) {
          showToast('Ficha de "' + (pinObj.name || 'Personagem') + '" sincronizada com o Mestre!');
        } else if (res.reason === 'not-found') {
          showToast('A sala aberta agora é de outra campanha. Ficha salva para quando voltar à campanha certa.', 'error');
        } else {
          showToast('Ficha salva! O Mestre está offline — será sincronizada automaticamente ao entrar na sala.');
        }
        return res;
      };

      card.querySelector('.dc-btn-edit').onclick = () => {
        const workingPin = JSON.parse(JSON.stringify(entry.pin));
        openPlayerHub({
          pin: workingPin,
          sceneId: entry.sceneId,
          board: dashBoardRef,
          initialTab: 'sheet',
          standalone: {
            campaignName: entry.campaignName,
            roomCode: entry.roomCode,
            onSave: (updatedPin) => {
              savePlayerVaultCharacter({
                pin: updatedPin,
                sceneId: entry.sceneId,
                campaignName: entry.campaignName,
                roomCode: entry.roomCode,
                pendingSync: true,
                queueOffline: true
              });
            },
            onSyncNow: (updatedPin) => runSync(updatedPin),
            onClose: () => {
              if (dashIsOpen && dashViewMode === 'characters') renderMyCharactersList();
            }
          }
        });
      };

      const syncBtn = card.querySelector('.dc-btn-sync');
      syncBtn.onclick = async () => {
        await runSync(entry.pin, syncBtn);
        if (dashIsOpen && dashViewMode === 'characters') renderMyCharactersList();
      };

      const enterBtn = card.querySelector('.dc-btn-enter');
      if (enterBtn) {
        enterBtn.onclick = () => {
          const nick = (localStorage.getItem('vtt_net_nick') || p.name || 'Jogador').trim();
          switchDashView('home');
          codeInp.value = entry.roomCode;
          nickInp.value = nick;
          joinMultiplayerRoom(entry.roomCode, nick);
        };
      }

      card.querySelector('.dc-btn-del').onclick = async () => {
        const ok = await showModalConfirm({
          title: 'Remover Personagem da Dashboard',
          message: 'Remover "' + (p.name || 'Personagem') + '" da sua lista local? Ele continua salvo na campanha do Mestre.',
          confirmText: 'Remover'
        });
        if (!ok) return;
        removePlayerVaultCharacter(entry.pinId);
        renderMyCharactersList();
        showToast('Personagem removido da sua lista.');
      };

      grid.appendChild(card);
    }
  };

  const switchDashView = (nextView) => {
    dashViewMode = nextView === 'characters' ? 'characters' : 'home';
    const homeEl = el.querySelector('#dash-home-view');
    const charsEl = el.querySelector('#dash-chars-view');
    const topCharsBtn = el.querySelector('#dash-btn-my-chars');
    if (homeEl) homeEl.classList.toggle('hidden', dashViewMode === 'characters');
    if (charsEl) charsEl.classList.toggle('hidden', dashViewMode !== 'characters');
    if (topCharsBtn) {
      topCharsBtn.classList.toggle('btn-primary', dashViewMode === 'characters');
      topCharsBtn.classList.toggle('btn-secondary', dashViewMode !== 'characters');
    }
    if (dashViewMode === 'characters') renderMyCharactersList();
  };

  el.querySelector('#dash-btn-my-chars').onclick = () => {
    switchDashView(dashViewMode === 'characters' ? 'home' : 'characters');
  };
  el.querySelector('#dash-btn-open-chars-card').onclick = () => switchDashView('characters');
  el.querySelector('#dash-btn-chars-back').onclick = () => switchDashView('home');

  if (dashViewMode === 'characters') {
    renderMyCharactersList();
  }

  el.classList.remove('hidden');
  el.setAttribute('aria-hidden', 'false');
  updateGuestConnectingUI();

  if (invitedCode && dashViewMode === 'home') {
    setTimeout(() => {
      if (!nickInp.value.trim()) nickInp.focus();
      else el.querySelector('#dash-btn-join')?.focus();
    }, 60);
  }
}

export function initDashboard(board) {
  dashBoardRef = board;
  if (dashInitialized) return;
  dashInitialized = true;

  const topBtn = document.getElementById('btn-open-dashboard');
  if (topBtn) {
    topBtn.onclick = () => openDashboard({ isInitial: false });
  }

  window.addEventListener('vtt:net-status', (ev) => {
    lastNetState = ev.detail || lastNetState;
    if (dashIsOpen) updateGuestConnectingUI();
  });

  window.addEventListener('vtt:vault-updated', () => {
    if (!dashIsOpen) return;
    const list = getPlayerVaultCharacters();
    const pending = list.filter((c) => c.pendingSync).length;
    const badge = document.querySelector('#dash-btn-my-chars .dash-vault-badge');
    if (badge) {
      badge.textContent = String(list.length);
      badge.classList.toggle('has-pending', pending > 0);
    }
  });

  window.addEventListener('vtt:guest-joined', () => {
    if (dashIsOpen) closeDashboard();
  });
}
// FIM DO DASHBOARD.JS
