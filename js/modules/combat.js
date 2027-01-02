/**
 * Sistema de Ordem de Turno com Iniciativa Automática,
 * Card Superior em Linha, Seta de Avanço de Turno e Remoção da Barra Antiga Duplicada.
 */

import {
  state,
  subscribe,
  getActiveScene,
  togglePinCombat,
  getPinCombatIndex,
  nextCombatTurn,
    clearCombat,
  setSelectedPin,
  getPinTurnMovement,
  resetPinTurnMovement
} from '../core/state.js';
import { getUiIcon } from './icons.js';
import { getPinSpeedInfo, formatMeters } from './movement.js';
import { showToast } from './ui.js';
import { rollD20ToChat } from './chat.js';
import { getRollRuleModifiers } from './dnd5e.js';

let boundBoard = null;
let liveMove = null; // { sceneId, pinId, totalMeters }
let liveMoveClearTimer = null;
let liveHudTimer = null;
let lastAnnouncedTurnKey = '';

function computePolylineMeters(points, scene) {
  if (!Array.isArray(points) || points.length < 2) return 0;
  const cell = Math.max(24, Number(scene?.grid?.size || scene?.grid?.cellSize || 70));
  const gridType = scene?.grid?.type || 'square-flat';
  const isIso = gridType === 'square-iso' || gridType === 'hex-iso';
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dy = (b.y - a.y) * (isIso ? 2 : 1);
    total += (Math.hypot(dx, dy) / cell) * 1.5;
  }
  return total;
}

function clearLiveMove() {
  clearTimeout(liveMoveClearTimer);
  liveMoveClearTimer = null;
  liveMove = null;
}

function calcDexMod(pin) {
  const score = Number(pin?.sheet?.abilities?.dex ?? 10);
  return Math.floor(((Number.isFinite(score) ? score : 10) - 10) / 2);
}

/**
 * Oculta qualquer barra de combate antiga duplicada na tela, mantendo apenas o card novo.
 */
function hideLegacyCombatBars() {
  const candidates = document.querySelectorAll(
    '[id*="combat" i], [id*="turn" i], [class*="combat-bar" i], [class*="combat-hud" i], [class*="turn-bar" i]'
  );
  candidates.forEach((el) => {
    if (!el || el.id === 'combat-tracker-hud' || el.closest('#combat-tracker-hud')) return;
    if (el.id === 'gm-pin-float-bar' || el.closest('#gm-pin-float-bar')) return;
    if (el.id === 'sidebar' || el.closest('#sidebar')) return;
    if (el.id === 'modal-root' || el.closest('#modal-root')) return;
    if (el.tagName === 'BUTTON' || el.tagName === 'SPAN' || el.tagName === 'INPUT') return;
    el.style.display = 'none';
  });
}

function getOrderedCombatants(scene) {
  if (!scene || !Array.isArray(scene.pins) || !Array.isArray(state.combat?.order)) return [];
  const list = [];
  state.combat.order.forEach((entry, idx) => {
    if (entry.sceneId !== scene.id) return;
    const pin = scene.pins.find((p) => p.id === entry.pinId);
    if (pin) {
      list.push({
        pin,
        index: idx,
        initiative: entry.initiative ?? null
      });
    }
  });
  return list;
}

/**
 * Rola iniciativa ANTES de inserir em state.combat.order para já ordenar e mover a estrela para o #1.
 */
export function togglePinInCombatWithInitiative(sceneId, pin, board) {
  if (!pin) return false;
  const alreadyIn = getPinCombatIndex(sceneId, pin.id) > 0;

    if (alreadyIn) {
    togglePinCombat(sceneId, pin.id);
    window.dispatchEvent(
      new CustomEvent('vtt:combat-toggle', {
        detail: { sceneId, pinId: pin.id, inCombat: false }
      })
    );
    showToast((pin.name || 'Personagem') + ' saiu do combate.');
    renderCombatTrackerHud(board || boundBoard);
    if (board || boundBoard) (board || boundBoard).requestRender();
    return false;
  }

  const dexScore = Number(pin?.sheet?.abilities?.dex ?? 10);
  const dexMod = calcDexMod(pin);
  const initMisc = Number(pin?.sheet?.initMisc) || 0;
  const bonus = dexMod + initMisc;
  const isNpcSecret =
    state.role === 'gm' && pin.type === 'npc' && pin.roleTag !== 'player' && Boolean(pin.hidden);

  let advMode = 'normal';
  let label = 'Iniciativa (Combate)';
  try {
    const mods = getRollRuleModifiers(pin, { kind: 'initiative', ability: 'dex' });
    if (mods.hasAutoDis) {
      advMode = 'dis';
      label += ' — ' + mods.autoDisReasons.join(' + ');
    }
  } catch {
    // ignora se a ficha ainda não foi inicializada
  }

  const rolled = rollD20ToChat({
    speaker: pin.name || 'Criatura',
    color: pin.color || '#d4a64f',
    label,
    bonus,
    advMode,
    secret: isNpcSecret
  });

  const parsedTotal = Number(rolled?.total);
  const totalInit = Number.isFinite(parsedTotal)
    ? parsedTotal
    : 1 + Math.floor(Math.random() * 20) + bonus;

    togglePinCombat(sceneId, pin.id, totalInit, dexScore);
  window.dispatchEvent(
    new CustomEvent('vtt:combat-toggle', {
      detail: { sceneId, pinId: pin.id, inCombat: true, initiative: totalInit, dexScore }
    })
  );

  showToast((pin.name || 'Personagem') + ' entrou no combate • Iniciativa ' + totalInit + '!');
  renderCombatTrackerHud(board || boundBoard);
  if (board || boundBoard) (board || boundBoard).requestRender();
  return true;
}

/**
 * Passa a ordem para o próximo participante do turno.
 */
export function advanceCombatTurn(board) {
  const scene = getActiveScene();
  const listBefore = getOrderedCombatants(scene);
  if (!listBefore.length) return;

  clearLiveMove();
  nextCombatTurn();

  const listAfter = getOrderedCombatants(scene);
  const activeEntry = state.combat.order[state.combat.turnIndex];
  const current = listAfter.find((c) => c.pin.id === activeEntry?.pinId)?.pin;
  if (current) {
    setSelectedPin(current.id);
    showToast('★ Vez de ' + (current.name || 'Personagem') + ' (Rodada ' + (state.combat.round || 1) + ')');
  }

  renderCombatTrackerHud(board || boundBoard);
  if (board || boundBoard) (board || boundBoard).requestRender();
}

function getOrCreateCombatHud() {
  let el = document.getElementById('combat-tracker-hud');
  if (!el) {
    el = document.createElement('div');
    el.id = 'combat-tracker-hud';
    el.className = 'combat-tracker-hud hidden';
    const host = document.querySelector('.board-stage') || document.body;
    host.appendChild(el);
  }
  return el;
}

/**
 * Renderiza o card superior em linha (1º ao último pela iniciativa) e a seta embaixo para o Mestre.
 */
export function renderCombatTrackerHud(board) {
  hideLegacyCombatBars();

  const hud = getOrCreateCombatHud();
  const scene = getActiveScene();
  const list = getOrderedCombatants(scene);
  const isGM = state.role === 'gm';

  const visibleList = isGM
    ? list
    : list.filter(({ pin }) => !(pin.hidden && pin.type !== 'player'));

  if (!visibleList.length) {
    lastAnnouncedTurnKey = '';
    clearLiveMove();
    hud.classList.add('hidden');
    hud.innerHTML = '';
    return;
  }

  const activeEntry = state.combat.order[state.combat.turnIndex] || state.combat.order[0];
  const activePinId = activeEntry?.pinId || null;
  const roundNum = Math.max(1, Number(state.combat?.round) || 1);
  const activePin = visibleList.find((c) => c.pin.id === activePinId)?.pin || null;

  const turnKey = `${scene.id}|${roundNum}|${state.combat.turnIndex}|${activePinId || ''}`;
  if (turnKey !== lastAnnouncedTurnKey) {
    const hadPrevious = Boolean(lastAnnouncedTurnKey);
    lastAnnouncedTurnKey = turnKey;
    clearLiveMove();
    if (!isGM && activePin && (hadPrevious || activePin.id === state.activePlayerPinId)) {
      if (activePin.id === state.activePlayerPinId) {
        showToast('★ É a SUA vez! (Rodada ' + roundNum + ')');
      } else {
        showToast('★ Vez de ' + (activePin.name || 'Personagem') + ' (Rodada ' + roundNum + ')');
      }
    }
  }

  let movePillHtml = '';
  const canSeeActiveMove = Boolean(
    activePin && (isGM || activePin.id === state.activePlayerPinId)
  );
  if (canSeeActiveMove) {
    const committedUsed = getPinTurnMovement(scene.id, activePin.id);
    const used =
      liveMove && liveMove.sceneId === scene.id && liveMove.pinId === activePin.id
        ? Math.max(committedUsed, liveMove.totalMeters)
        : committedUsed;
    const sp = getPinSpeedInfo(activePin);
    const dashLim = sp.effective * 2;
    const zoneCls =
      used > dashLim + 0.05
        ? ' is-red'
        : used > sp.effective + 0.05
        ? ' is-orange'
        : ' is-blue';
    const limitTxt = used > sp.effective + 0.05 ? formatMeters(dashLim) : formatMeters(sp.effective);
    const zoneLbl =
      used > dashLim + 0.05 ? 'Além' : used > sp.effective + 0.05 ? 'Disparada' : 'Desloc.';

    movePillHtml =
      '<div class="combat-move-pill glass' + zoneCls + '" title="Deslocamento gasto neste turno">' +
        '<span>' + zoneLbl + ': <strong>' + formatMeters(used) + '</strong> / ' + limitTxt + '</span>' +
        (isGM && used > 0
          ? '<button type="button" class="combat-move-reset" id="combat-move-reset" title="Zerar deslocamento deste turno">↺</button>'
          : '') +
      '</div>';
  }

  hud.classList.remove('hidden');
  hud.innerHTML =
    '<div class="combat-row-card glass">' +
      '<div class="combat-round-pill" title="Rodada atual">R' + roundNum + '</div>' +
      '<div class="combat-strip" id="combat-strip-list"></div>' +
      (isGM
        ? '<button type="button" class="combat-end-btn" id="combat-end-btn" title="Encerrar combate">' + getUiIcon('close', 12) + '</button>'
        : '') +
    '</div>' +
    (isGM || movePillHtml
      ? '<div class="combat-arrow-wrap">' +
          movePillHtml +
          (isGM
            ? '<button type="button" class="combat-next-arrow glass" id="combat-next-btn" title="Passar para o próximo turno">' +
                '<span>Próximo</span>' +
                getUiIcon('chevronRight', 15) +
              '</button>'
            : '') +
        '</div>'
      : '');

  const stripEl = hud.querySelector('#combat-strip-list');
  visibleList.forEach(({ pin, initiative }, idx) => {
    const isCurrent = pin.id === activePinId;
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'combat-chip' + (isCurrent ? ' is-active' : '');
    chip.style.setProperty('--chip-color', pin.color || '#d4a64f');
    chip.title = (pin.name || 'Criatura') + (initiative !== null ? ' • Iniciativa ' + initiative : '');

    chip.innerHTML =
      '<span class="combat-chip-pos">' + (isCurrent ? '★' : idx + 1) + '</span>' +
      '<span class="combat-chip-dot"></span>' +
      '<span class="combat-chip-name"></span>' +
      (initiative !== null ? '<span class="combat-chip-init">' + initiative + '</span>' : '');

    chip.querySelector('.combat-chip-name').textContent = pin.name || 'Criatura';
    chip.onclick = (e) => {
      e.stopPropagation();
      if (isGM) {
        setSelectedPin(pin.id);
        if (board || boundBoard) (board || boundBoard).requestRender();
      }
    };
    stripEl.appendChild(chip);
  });

  const nextBtn = hud.querySelector('#combat-next-btn');
  if (nextBtn) {
    nextBtn.onclick = (e) => {
      e.stopPropagation();
      advanceCombatTurn(board || boundBoard);
    };
  }

      const resetMoveBtn = hud.querySelector('#combat-move-reset');
  if (resetMoveBtn && activePin) {
    resetMoveBtn.onclick = (e) => {
      e.stopPropagation();
      clearLiveMove();
      resetPinTurnMovement(activePin.id);
      window.dispatchEvent(
        new CustomEvent('vtt:turn-move-reset', {
          detail: { sceneId: scene.id, pinId: activePin.id }
        })
      );
      renderCombatTrackerHud(board || boundBoard);
      if (board || boundBoard) (board || boundBoard).requestRender();
      showToast('Deslocamento de ' + (activePin.name || 'Personagem') + ' zerado neste turno.');
    };
  }

  const endBtn = hud.querySelector('#combat-end-btn');
  if (endBtn) {
    endBtn.onclick = (e) => {
      e.stopPropagation();
      clearLiveMove();
      clearCombat();
      renderCombatTrackerHud(board || boundBoard);
      if (board || boundBoard) (board || boundBoard).requestRender();
      showToast('Combate encerrado.');
    };
  }
}

export function initCombatTracker(board) {
  boundBoard = board;
  hideLegacyCombatBars();
  renderCombatTrackerHud(board);

  if (window.__vttCombatTrackerBound) return;
  window.__vttCombatTrackerBound = true;

  subscribe((_st, reason) => {
    if (
      reason === 'combat' ||
      reason === 'activeScene' ||
      reason === 'hydrate' ||
      reason === 'pins' ||
      reason === 'role'
    ) {
      renderCombatTrackerHud(boundBoard);
      if (boundBoard) boundBoard.requestRender();
    }
  });

    const refresh = () => renderCombatTrackerHud(boundBoard);
  const scheduleLiveHudRefresh = () => {
    if (liveHudTimer) return;
    liveHudTimer = setTimeout(() => {
      liveHudTimer = null;
      renderCombatTrackerHud(boundBoard);
    }, 80);
  };

  const handleTrailUpdate = (ev) => {
    const d = ev.detail || {};
    if (!d.inCombat || !d.sceneId || !d.pinId || !Array.isArray(d.points)) return;
    const sc = getActiveScene();
    if (!sc || sc.id !== d.sceneId) return;
    const activeEntry = state.combat?.order?.[state.combat.turnIndex];
    if (!activeEntry || activeEntry.pinId !== d.pinId) return;

    const dragMeters = computePolylineMeters(d.points, sc);
    liveMove = {
      sceneId: d.sceneId,
      pinId: d.pinId,
      totalMeters: (Number(d.priorMeters) || 0) + dragMeters
    };

    clearTimeout(liveMoveClearTimer);
    liveMoveClearTimer = setTimeout(() => {
      liveMove = null;
      renderCombatTrackerHud(boundBoard);
    }, d.ended ? 450 : 3000);

    scheduleLiveHudRefresh();
  };

  window.addEventListener('vtt:remote-sync', refresh);
  window.addEventListener('vtt:pin-stats-changed', refresh);
  window.addEventListener('vtt:turn-move-added', () => {
    clearLiveMove();
    refresh();
  });
  window.addEventListener('vtt:player-pin-saved', refresh);
  window.addEventListener('vtt:movement-trail', handleTrailUpdate);
  window.addEventListener('vtt:remote-movement-trail', handleTrailUpdate);
}
// FIM DO COMBAT.JS
