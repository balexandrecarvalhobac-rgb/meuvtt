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
  importBundleJSON
} from '../core/storage.js';
import {
  joinMultiplayerRoom,
  disconnectMultiplayer
} from './multiplayer.js';
import { showToast, showModalConfirm } from './ui.js';
import { getUiIcon } from './icons.js';

let dashBoardRef = null;
let dashInitialized = false;
let dashIsOpen = false;
let dashCanReturn = false;
let lastNetState = { mode: 'offline', status: 'offline', statusDetail: '', roomCode: '' };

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
  el.classList.add('hidden');
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '';
}

export async function openDashboard({ isInitial = false } = {}) {
  const el = getOrCreateDashboardEl();
  dashIsOpen = true;
  dashCanReturn = !isInitial;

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
          '<button type="button" class="btn btn-secondary btn-sm" id="dash-btn-theme">' + themeBtnLabel + '</button>' +
          (dashCanReturn
            ? '<button type="button" class="btn btn-secondary btn-sm" id="dash-btn-return">' + getUiIcon('close', 13) + '<span>Voltar à Mesa</span></button>'
            : '') +
        '</div>' +
      '</header>' +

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
          '<p class="hint-text">Se você já jogou nessa mesa antes (mesmo em outro aparelho), poderá assumir sua ficha salva assim que entrar.</p>' +
        '</section>' +
      '</div>' +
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

  el.classList.remove('hidden');
  el.setAttribute('aria-hidden', 'false');
  updateGuestConnectingUI();

  if (invitedCode) {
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

  window.addEventListener('vtt:guest-joined', () => {
    if (dashIsOpen) closeDashboard();
  });
}
// FIM DO DASHBOARD.JS
