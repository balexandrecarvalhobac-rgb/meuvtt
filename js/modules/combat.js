/**
 * Sistema de Ordem de Turno com Iniciativa Automática,
 * Card Superior em Linha e Seta de Avanço de Turno para o Mestre.
 */

import {
  state,
  getActiveScene,
  togglePinCombat,
  getPinCombatIndex,
  setSelectedPin
} from '../core/state.js';
import { getUiIcon } from './icons.js';
import { showToast } from './ui.js';
import { rollD20ToChat } from './chat.js';
import { getRollRuleModifiers } from './dnd5e.js';

let boundBoard = null;

function getCombatArray() {
  if (!state.combat || typeof state.combat !== 'object') return null;
  for (const key of ['order', 'pinIds', 'list', 'participants', 'entries', 'pins', 'queue']) {
    if (Array.isArray(state.combat[key])) return state.combat[key];
  }
  return null;
}

function getEntryPinId(entry) {
  if (typeof entry === 'string') return entry;
  return entry?.pinId || entry?.id || null;
}

function getInitMap() {
  if (!state.combat || typeof state.combat !== 'object') return {};
  if (!state.combat.initiatives || typeof state.combat.initiatives !== 'object') {
    state.combat.initiatives = {};
  }
  return state.combat.initiatives;
}

function calcDexMod(pin) {
  const score = Number(pin?.sheet?.abilities?.dex ?? 10);
  return Math.floor(((Number.isFinite(score) ? score : 10) - 10) / 2);
}

function getOrderedCombatants(scene) {
  if (!scene || !Array.isArray(scene.pins)) return [];
  const arr = getCombatArray();
  const initMap = getInitMap();

  if (arr && arr.length > 0) {
    const list = [];
    arr.forEach((entry, idx) => {
      const pid = getEntryPinId(entry);
      const pin = scene.pins.find((p) => p.id === pid);
      if (pin) {
        list.push({
          pin,
          index: idx,
          initiative: initMap[pin.id] ?? null
        });
      }
    });
    return list;
  }

  // Fallback usando getPinCombatIndex caso state.combat use outra estrutura
  const indexed = [];
  scene.pins.forEach((pin) => {
    const pos = getPinCombatIndex(scene.id, pin.id);
    if (pos > 0) {
      indexed.push({
        pin,
        index: pos - 1,
        initiative: initMap[pin.id] ?? null
      });
    }
  });
  indexed.sort((a, b) => a.index - b.index);
  return indexed;
}

function sortCombatOrderByInitiative(scene, keepActivePinId = null) {
  const arr = getCombatArray();
  if (!arr || !scene) return;
  const initMap = getInitMap();

  if (arr.length > 1) {
    arr.sort((a, b) => {
      const idA = getEntryPinId(a);
      const idB = getEntryPinId(b);
      const initA = initMap[idA] ?? -999;
      const initB = initMap[idB] ?? -999;
      if (initB !== initA) return initB - initA;

      const pinA = scene.pins.find((p) => p.id === idA);
      const pinB = scene.pins.find((p) => p.id === idB);
      const dexA = Number(pinA?.sheet?.abilities?.dex ?? 10);
      const dexB = Number(pinB?.sheet?.abilities?.dex ?? 10);
      return dexB - dexA;
    });
  }

  // Durante a montagem inicial do combate (antes de clicar em "Próximo"),
  // a estrela sempre fica no 1º da iniciativa (índice 0).
  const hasAdvancedManually = Boolean(state.combat?.hasAdvancedTurn);
  if (hasAdvancedManually && keepActivePinId) {
    const newIdx = arr.findIndex((e) => getEntryPinId(e) === keepActivePinId);
    state.combat.turnIndex = newIdx >= 0 ? newIdx : 0;
  } else {
    state.combat.turnIndex = 0;
  }
}

/**
 * Adiciona ou remove o pin do combate.
 * Ao adicionar, rola Iniciativa automaticamente no Chat 3D e ordena do maior para o menor.
 */
export function togglePinInCombatWithInitiative(sceneId, pin, board) {
  if (!pin) return false;
  const scene = getActiveScene();
  const arrBefore = getCombatArray();
  const prevTurnIdx = Number(state.combat?.turnIndex) || 0;
  const prevActiveId =
    arrBefore && arrBefore.length > 0 ? getEntryPinId(arrBefore[prevTurnIdx]) : null;

  const added = togglePinCombat(sceneId, pin.id);
  const initMap = getInitMap();

  if (added) {
    const dexMod = calcDexMod(pin);
    const initMisc = Number(pin.sheet?.initMisc) || 0;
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
      // ignora se ficha ainda não estiver inicializada
    }

    const rolled = rollD20ToChat({
      speaker: pin.name || 'Criatura',
      color: pin.color || '#d4a64f',
      label,
      bonus,
      advMode,
      secret: isNpcSecret
    });

    const totalInit =
      rolled && Number.isFinite(rolled.total)
        ? rolled.total
        : 1 + Math.floor(Math.random() * 20) + bonus;

    initMap[pin.id] = totalInit;

    if (!state.combat.round || state.combat.round < 1) {
      state.combat.round = 1;
    }

    const hadOthers = Boolean(prevActiveId);
    sortCombatOrderByInitiative(scene, hadOthers ? prevActiveId : null);

    showToast((pin.name || 'Personagem') + ' entrou no combate • Iniciativa ' + totalInit + '!');
  } else {
    delete initMap[pin.id];
    const arrAfter = getCombatArray();
    if (arrAfter && arrAfter.length > 0) {
      if ((state.combat.turnIndex || 0) >= arrAfter.length) {
        state.combat.turnIndex = 0;
      }
    } else if (state.combat) {
      state.combat.turnIndex = 0;
      state.combat.round = 1;
    }
    showToast((pin.name || 'Personagem') + ' saiu do combate.');
  }

  renderCombatTrackerHud(board || boundBoard);
  if (board || boundBoard) (board || boundBoard).requestRender();
  return added;
}

/**
 * Passa a ordem para o próximo participante do turno.
 */
export function advanceCombatTurn(board) {
  const scene = getActiveScene();
  const list = getOrderedCombatants(scene);
  if (!list.length || !state.combat) return;

  const nextIdx = ((Number(state.combat.turnIndex) || 0) + 1) % list.length;
  state.combat.turnIndex = nextIdx;
  state.combat.hasAdvancedTurn = true;
  if (nextIdx === 0) {
    state.combat.round = (Number(state.combat.round) || 1) + 1;
  }

  const current = list[nextIdx]?.pin;
  if (current) {
    setSelectedPin(current.id);
    showToast('★ Vez de ' + (current.name || 'Personagem') + ' (Rodada ' + (state.combat.round || 1) + ')');
  }

  renderCombatTrackerHud(board || boundBoard);
  if (board || boundBoard) (board || boundBoard).requestRender();
}

function clearAllCombat(board) {
  const scene = getActiveScene();
  const list = getOrderedCombatants(scene);
  list.forEach(({ pin }) => {
    togglePinCombat(scene.id, pin.id);
  });
  if (state.combat) {
    state.combat.turnIndex = 0;
    state.combat.round = 1;
    state.combat.initiatives = {};
    state.combat.hasAdvancedTurn = false;
  }
  renderCombatTrackerHud(board || boundBoard);
  if (board || boundBoard) (board || boundBoard).requestRender();
  showToast('Combate encerrado.');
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
 * Renderiza o card superior em linha com a ordem do 1º ao último e a seta embaixo para o Mestre.
 */
export function renderCombatTrackerHud(board) {
  const hud = getOrCreateCombatHud();
  const scene = getActiveScene();
  const list = getOrderedCombatants(scene);
  const isGM = state.role === 'gm';

  // Jogadores não veem inimigos ocultos na barra
  const visibleList = isGM
    ? list
    : list.filter(({ pin }) => !(pin.hidden && pin.type !== 'player'));

  if (!visibleList.length) {
    hud.classList.add('hidden');
    hud.innerHTML = '';
    return;
  }

  const activeIdx = Math.max(0, Math.min(list.length - 1, Number(state.combat?.turnIndex) || 0));
  const activePinId = list[activeIdx]?.pin?.id || null;
  const roundNum = Math.max(1, Number(state.combat?.round) || 1);

  hud.classList.remove('hidden');
  hud.innerHTML =
    '<div class="combat-row-card glass">' +
      '<div class="combat-round-pill" title="Rodada atual">R' + roundNum + '</div>' +
      '<div class="combat-strip" id="combat-strip-list"></div>' +
      (isGM
        ? '<button type="button" class="combat-end-btn" id="combat-end-btn" title="Encerrar combate">' + getUiIcon('close', 12) + '</button>'
        : '') +
    '</div>' +
    (isGM
      ? '<div class="combat-arrow-wrap">' +
          '<button type="button" class="combat-next-arrow glass" id="combat-next-btn" title="Passar para o próximo turno">' +
            '<span>Próximo</span>' +
            getUiIcon('chevronRight', 15) +
          '</button>' +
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

  const endBtn = hud.querySelector('#combat-end-btn');
  if (endBtn) {
    endBtn.onclick = (e) => {
      e.stopPropagation();
      clearAllCombat(board || boundBoard);
    };
  }
}

export function initCombatTracker(board) {
  boundBoard = board;
  renderCombatTrackerHud(board);

  if (window.__vttCombatTrackerBound) return;
  window.__vttCombatTrackerBound = true;

  const refresh = () => renderCombatTrackerHud(boundBoard);
  window.addEventListener('vtt:remote-sync', refresh);
  window.addEventListener('vtt:pin-stats-changed', refresh);
}
// FIM DO COMBAT.JS
