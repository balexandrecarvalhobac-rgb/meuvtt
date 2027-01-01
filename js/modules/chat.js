/**
 * Barra Vertical Esquerda: Chat, Histórico de Rolagens, Bandeja de Dados 3D
 * + Resolução Automática de Ataques contra Alvo Mirado (CA anti-spoiler, Crítico 2x Dados,
 *   tag Rejeitado no erro e Aprovação Flutuante do Mestre: Aceitar / ½ Resist. / 2× Fraq. / Recusar).
 */

import {
  state,
  getActiveScene,
  getSceneById,
  getCombatTarget,
  applyDamageToPin
} from '../core/state.js';
import { getUiIcon } from './icons.js';
import { showToast } from './ui.js';
import { rollDiceOnBoard3D, preloadDice3D } from './dice3d.js';
import { resolveTargetDamageAffinity } from './dnd5e.js';

const TRAY_DICE = [2, 3, 4, 6, 8, 10, 12, 20];
const MAX_HISTORY = 120;

const chatState = {
  entries: [],
  filter: 'all', // 'all' | 'roll' | 'msg'
  isOpen: false,
  trayOpen: true,
  unreadCount: 0,
  qty: 1,
  mod: 0,
  advMode: 'normal', // 'normal' | 'adv' | 'dis'
  secretMode: false,
  initialized: false,
  animTimer: null
};

const PURE_DICE_REGEX =
  /^[+-]?\s*(?:\d*d\d+(?:k[hl]\d+)?)(?:\s*[+-]\s*(?:\d*d\d+(?:k[hl]\d+)?|\d+))*$/i;

function fmtSigned(n) {
  return n >= 0 ? `+${n}` : `${n}`;
}

function nowTimeStr() {
  const d = new Date();
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function getDefaultSpeaker() {
  if (state.role === 'gm') {
    return { name: 'Mestre', color: '#d4a64f', role: 'gm' };
  }
  const scene = getActiveScene();
  const owned = scene?.pins?.find((p) => p.id === state.activePlayerPinId);
  if (owned) {
    return { name: owned.name || 'Jogador', color: owned.color || '#2563eb', role: 'player' };
  }
  const nick = (localStorage.getItem('vtt_net_nick') || 'Jogador').trim() || 'Jogador';
  return { name: nick, color: '#2563eb', role: 'player' };
}

/**
 * Dobra APENAS a quantidade de dados da fórmula de dano (regra oficial D&D 5e de Crítico).
 * Modificadores fixos (+3, +5, etc.) permanecem intactos.
 */
function doubleDiceInFormula(rawExpr) {
  return String(rawExpr || '').replace(/(\d*)d(\d+)/gi, (_m, cnt, sides) => {
    const n = cnt ? Math.max(1, Number(cnt)) : 1;
    return Math.min(100, n * 2) + 'd' + sides;
  });
}

/**
 * Parser e avaliador de qualquer fórmula de dados (ex.: 2d6+1d4-1, 4d6kh3, 1d100+10).
 */
export function evaluateDiceFormula(rawExpr) {
  const clean = String(rawExpr || '').replace(/\s+/g, '').replace(/−/g, '-');
  if (!clean) return null;

  const tokenRegex = /([+-]?)(\d*d\d+(?:k[hl]\d+)?|\d+)/gi;
  let match;
  let consumed = 0;
  const terms = [];
  const visualDice = [];
  let total = 0;
  let hasDice = false;
  let hasCrit = false;
  let hasFumble = false;

  while ((match = tokenRegex.exec(clean)) !== null) {
    if (match.index !== consumed) return null;
    consumed = tokenRegex.lastIndex;

    const sign = match[1] === '-' ? -1 : 1;
    const body = match[2];

    if (/d/i.test(body)) {
      hasDice = true;
      const m = /^(\d*)d(\d+)(?:k([hl])(\d+))?$/i.exec(body);
      if (!m) return null;
      const count = Math.max(1, Math.min(50, m[1] ? Number(m[1]) : 1));
      const sides = Math.max(2, Math.min(1000, Number(m[2])));
      const keepMode = m[3] ? m[3].toLowerCase() : null;
      const keepCount = m[4] ? Math.max(1, Math.min(count, Number(m[4]))) : count;

      const rolls = [];
      for (let i = 0; i < count; i++) {
        rolls.push({ val: 1 + Math.floor(Math.random() * sides), kept: true, idx: i });
      }

      if (keepMode && keepCount < count) {
        const sorted = [...rolls].sort((a, b) => (keepMode === 'h' ? b.val - a.val : a.val - b.val));
        const keptSet = new Set(sorted.slice(0, keepCount).map((r) => r.idx));
        rolls.forEach((r) => {
          r.kept = keptSet.has(r.idx);
        });
      }

      let subtotal = 0;
      rolls.forEach((r) => {
        if (r.kept) {
          subtotal += r.val;
          if (sides === 20 && r.val === 20) hasCrit = true;
          if (sides === 20 && r.val === 1) hasFumble = true;
        }
        visualDice.push({
          sides,
          value: r.val,
          kept: r.kept,
          crit: r.kept && r.val === sides && sides >= 4,
          fumble: r.kept && r.val === 1 && sides >= 4
        });
      });

      total += sign * subtotal;
      terms.push({
        kind: 'dice',
        sign,
        count,
        sides,
        keepMode,
        keepCount,
        rolls: rolls.map(({ val, kept }) => ({ val, kept })),
        subtotal
      });
    } else {
      const value = Number(body);
      if (!Number.isFinite(value)) return null;
      total += sign * value;
      terms.push({ kind: 'mod', sign, value });
    }

    if (terms.length >= 12) break;
  }

  if (consumed !== clean.length || !hasDice || terms.length === 0) return null;

  return {
    formula: clean,
    total,
    terms,
    visualDice,
    hasCrit,
    hasFumble
  };
}

/**
 * Avalia dano com suporte a texto de tipo ("1d8+3 Cortante"), dano fixo ("5")
 * e dobra automática apenas dos dados em caso de Acerto Crítico (20 Natural).
 */
function parseDamageInput(rawDamage, isCrit = false, fallbackType = '') {
  const str = String(rawDamage || '').trim();
  if (!str) return { result: null, note: '', damageType: fallbackType || '' };

  const m =
    /^([+-]?\s*(?:\d*d\d+(?:k[hl]\d+)?|\d+)(?:\s*[+-]\s*(?:\d*d\d+(?:k[hl]\d+)?|\d+))*)\s*(.*)$/i.exec(str);
  if (!m) {
    return { result: null, note: str, damageType: fallbackType || '' };
  }

  const expr = m[1].trim();
  const trailingType = (m[2] || '').trim() || fallbackType || '';

  if (/d/i.test(expr)) {
    const finalExpr = isCrit ? doubleDiceInFormula(expr) : expr;
    const res = evaluateDiceFormula(finalExpr);
    if (res) {
      res.isCritDoubled = Boolean(isCrit);
      res.damageType = trailingType;
    }
    return { result: res, note: '', damageType: trailingType };
  }

  const flatVal = Number(expr.replace(/\s+/g, ''));
  if (Number.isFinite(flatVal)) {
    return {
      result: {
        formula: String(flatVal),
        total: Math.max(0, flatVal),
        terms: [{ kind: 'mod', sign: flatVal < 0 ? -1 : 1, value: Math.abs(flatVal) }],
        visualDice: [],
        hasCrit: false,
        hasFumble: false,
        isCritDoubled: false,
        damageType: trailingType
      },
      note: '',
      damageType: trailingType
    };
  }

  return { result: null, note: str, damageType: trailingType };
}

/**
 * SVG facetado de poliedro para a bandeja 3D (D3, D4, D8, D10, D12, D20 e custom).
 */
function getPolyhedronSvg(sides) {
  switch (sides) {
    case 3:
      return '<polygon points="50,6 92,30 92,70 50,94 8,70 8,30" class="die-face-poly"/><path d="M50,6 L50,94 M8,30 L92,30 M8,70 L92,70" class="die-facet-line"/>';
    case 4:
      return '<polygon points="50,6 95,88 5,88" class="die-face-poly"/><path d="M50,6 L50,58 M5,88 L50,58 M95,88 L50,58" class="die-facet-line"/>';
    case 8:
      return '<polygon points="50,4 94,50 50,96 6,50" class="die-face-poly"/><polygon points="50,20 78,50 50,80 22,50" class="die-facet-inner"/><path d="M50,4 L50,20 M94,50 L78,50 M50,96 L50,80 M6,50 L22,50" class="die-facet-line"/>';
    case 10:
      return '<polygon points="50,4 92,42 74,94 26,94 8,42" class="die-face-poly"/><path d="M50,4 L50,94 M8,42 L50,56 L92,42 M26,94 L50,56 L74,94" class="die-facet-line"/>';
    case 12:
      return '<polygon points="50,4 93,35 77,88 23,88 7,35" class="die-face-poly"/><polygon points="50,20 76,39 66,70 34,70 24,39" class="die-facet-inner"/><path d="M50,4 L50,20 M93,35 L76,39 M77,88 L66,70 M23,88 L34,70 M7,35 L24,39" class="die-facet-line"/>';
    case 20:
      return '<polygon points="50,4 92,27 92,73 50,96 8,73 8,27" class="die-face-poly"/><polygon points="50,20 78,68 22,68" class="die-facet-inner"/><path d="M50,4 L50,20 M92,27 L78,68 M8,27 L22,68 M50,96 L22,68 M50,96 L78,68 M92,73 L78,68 M8,73 L22,68" class="die-facet-line"/>';
    default:
      return '<polygon points="30,6 70,6 94,30 94,70 70,94 30,94 6,70 6,30" class="die-face-poly"/><polygon points="36,20 64,20 80,36 80,64 64,80 36,80 20,64 20,36" class="die-facet-inner"/>';
  }
}

function animate3DDiceStage(visualDice = []) {
  const stage = document.getElementById('dice-3d-stage');
  if (!stage || !visualDice.length) return;

  clearTimeout(chatState.animTimer);
  stage.innerHTML = '';

  const maxShow = 6;
  const shown = visualDice.slice(0, maxShow);
  const overflow = visualDice.length - shown.length;

  shown.forEach((d, i) => {
    const wrap = document.createElement('div');
    wrap.className = `die3d-wrap ${d.crit ? 'is-crit' : ''} ${d.fumble ? 'is-fumble' : ''} ${d.kept === false ? 'is-dropped' : ''}`;
    wrap.style.setProperty('--delay', `${i * 55}ms`);

    if (d.sides === 6) {
      const f1 = d.value;
      const f2 = (d.value % 6) + 1;
      const f3 = ((d.value + 1) % 6) + 1;
      const f4 = ((d.value + 2) % 6) + 1;
      const f5 = ((d.value + 3) % 6) + 1;
      const f6 = ((d.value + 4) % 6) + 1;
      wrap.innerHTML = `
        <div class="die3d-cube rolling">
          <div class="cube-face face-front">${f1}</div>
          <div class="cube-face face-back">${f6}</div>
          <div class="cube-face face-right">${f2}</div>
          <div class="cube-face face-left">${f5}</div>
          <div class="cube-face face-top">${f3}</div>
          <div class="cube-face face-bottom">${f4}</div>
        </div>
        <span class="die3d-caption">D6</span>
      `;
    } else if (d.sides === 2) {
      wrap.innerHTML = `
        <div class="die3d-coin rolling">
          <div class="coin-face coin-front">${d.value}</div>
          <div class="coin-face coin-back">${d.value === 1 ? 2 : 1}</div>
        </div>
        <span class="die3d-caption">D2</span>
      `;
    } else {
      wrap.innerHTML = `
        <div class="die3d-poly die-s${d.sides} rolling">
          <div class="poly-back">
            <svg viewBox="0 0 100 100" aria-hidden="true">${getPolyhedronSvg(d.sides)}</svg>
          </div>
          <div class="poly-front">
            <svg viewBox="0 0 100 100" aria-hidden="true">${getPolyhedronSvg(d.sides)}</svg>
            <span class="poly-val">${d.value}</span>
          </div>
        </div>
        <span class="die3d-caption">D${d.sides}</span>
      `;
    }

    stage.appendChild(wrap);
  });

  if (overflow > 0) {
    const more = document.createElement('span');
    more.className = 'die3d-more-badge';
    more.textContent = `+${overflow}`;
    stage.appendChild(more);
  }

  chatState.animTimer = setTimeout(() => {
    stage.querySelectorAll('.rolling').forEach((el) => {
      el.classList.remove('rolling');
      el.classList.add('settled');
    });
  }, 680);
}

let boardDiceFadeTimer = null;
let boardDiceClearTimer = null;

function getOrCreateBoardDiceOverlay() {
  let el = document.getElementById('board-dice-overlay');
  if (!el) {
    el = document.createElement('div');
    el.id = 'board-dice-overlay';
    el.className = 'board-dice-overlay hidden';
    el.setAttribute('aria-hidden', 'true');
    const stageHost = document.querySelector('.board-stage') || document.body;
    stageHost.appendChild(el);
  }
  return el;
}

function animateBoard3DDice(visualDice = [], entry = null) {
  if (!visualDice.length) return;
  const overlay = getOrCreateBoardDiceOverlay();

  clearTimeout(boardDiceFadeTimer);
  clearTimeout(boardDiceClearTimer);

  overlay.classList.remove('hidden', 'fading-out');
  overlay.innerHTML = '';

  const cluster = document.createElement('div');
  cluster.className = 'board-dice-cluster';
  overlay.appendChild(cluster);

  const maxShow = 8;
  const shown = visualDice.slice(0, maxShow);
  const overflow = visualDice.length - shown.length;

  const hostW = overlay.clientWidth || window.innerWidth;
  const hostH = overlay.clientHeight || window.innerHeight;
  const cols = shown.length <= 4 ? shown.length : Math.ceil(shown.length / 2);
  const rows = Math.ceil(shown.length / cols);
  const gapX = hostW < 520 ? 64 : 84;
  const gapY = hostW < 520 ? 68 : 84;
  const throwDir = Math.random() < 0.5 ? 1 : -1;

  shown.forEach((d, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const itemsInRow = row === rows - 1 ? shown.length - row * cols : cols;

    const jitterX = Math.round((Math.random() - 0.5) * 14);
    const jitterY = Math.round((Math.random() - 0.5) * 12);
    const landX = Math.round((col - (itemsInRow - 1) / 2) * gapX + jitterX);
    const landY = Math.round((row - (rows - 1) / 2) * gapY - 14 + jitterY);

    const startX = Math.round(throwDir * Math.min(480, hostW * 0.48) + (Math.random() - 0.5) * 110);
    const startY = Math.round(Math.min(260, hostH * 0.34) + (Math.random() - 0.5) * 90);
    const finalTilt = Math.round((Math.random() - 0.5) * 24);
    const delayMs = i * 70;

    const mover = document.createElement('div');
    mover.className = 'board-die-mover';
    mover.style.setProperty('--sx', startX + 'px');
    mover.style.setProperty('--sy', startY + 'px');
    mover.style.setProperty('--ex', landX + 'px');
    mover.style.setProperty('--ey', landY + 'px');
    mover.style.setProperty('--delay', delayMs + 'ms');
    mover.style.setProperty('--tilt', finalTilt + 'deg');

    const stateCls =
      (d.crit ? ' is-crit' : '') +
      (d.fumble ? ' is-fumble' : '') +
      (d.kept === false ? ' is-dropped' : '');

    let dieHtml = '';
    if (d.sides === 6) {
      const f1 = d.value;
      const f2 = (d.value % 6) + 1;
      const f3 = ((d.value + 1) % 6) + 1;
      const f4 = ((d.value + 2) % 6) + 1;
      const f5 = ((d.value + 3) % 6) + 1;
      const f6 = ((d.value + 4) % 6) + 1;
      dieHtml =
        '<div class="board-die-cube' + stateCls + '">' +
          '<div class="bd-cube-face bd-front">' + f1 + '</div>' +
          '<div class="bd-cube-face bd-back">' + f6 + '</div>' +
          '<div class="bd-cube-face bd-right">' + f2 + '</div>' +
          '<div class="bd-cube-face bd-left">' + f5 + '</div>' +
          '<div class="bd-cube-face bd-top">' + f3 + '</div>' +
          '<div class="bd-cube-face bd-bottom">' + f4 + '</div>' +
        '</div>';
    } else if (d.sides === 2) {
      const backVal = d.value === 1 ? 2 : 1;
      dieHtml =
        '<div class="board-die-coin' + stateCls + '">' +
          '<div class="bd-coin-face bd-coin-front">' + d.value + '</div>' +
          '<div class="bd-coin-face bd-coin-back">' + backVal + '</div>' +
        '</div>';
    } else {
      const svg = getPolyhedronSvg(d.sides);
      dieHtml =
        '<div class="board-die-poly' + stateCls + '">' +
          '<div class="bd-poly-layer bd-poly-back"><svg viewBox="0 0 100 100" aria-hidden="true">' + svg + '</svg></div>' +
          '<div class="bd-poly-layer bd-poly-mid"><svg viewBox="0 0 100 100" aria-hidden="true">' + svg + '</svg></div>' +
          '<div class="bd-poly-layer bd-poly-front">' +
            '<svg viewBox="0 0 100 100" aria-hidden="true">' + svg + '</svg>' +
            '<span class="bd-poly-val">' + d.value + '</span>' +
          '</div>' +
        '</div>';
    }

    mover.innerHTML =
      '<div class="board-die-shadow"></div>' +
      '<div class="board-die-bouncer">' + dieHtml + '</div>' +
      '<span class="board-die-tag">D' + d.sides + '</span>';

    cluster.appendChild(mover);
  });

  if (entry) {
    const banner = document.createElement('div');
    const bannerTone = entry.hasCrit ? ' crit' : entry.hasFumble ? ' fumble' : '';
    banner.className = 'board-dice-banner glass' + bannerTone;
    banner.style.setProperty('--banner-y', Math.round((rows * gapY) / 2 + 34) + 'px');

    const titleSpan = document.createElement('span');
    titleSpan.className = 'bd-banner-title';
    const extraTxt = overflow > 0 ? ' (+' + overflow + ' dados)' : '';
    titleSpan.textContent =
      (entry.speaker || 'Mesa') + ' • ' + (entry.label || entry.formula || 'Rolagem') + extraTxt;

    const totalStrong = document.createElement('strong');
    totalStrong.className = 'bd-banner-total';
    totalStrong.textContent = String(entry.total ?? 0);

    banner.appendChild(titleSpan);
    banner.appendChild(totalStrong);

    if (entry.attackResolution) {
      const ar = entry.attackResolution;
      const verdictBadge = document.createElement('span');
      verdictBadge.className = 'bd-banner-dmg ' + (ar.hit ? 'is-hit' : 'is-miss');
      verdictBadge.textContent = ar.hit ? 'ACERTOU ' + ar.targetName : 'ERROU ' + ar.targetName;
      banner.appendChild(verdictBadge);
    }

    if (entry.damageResult) {
      const dmgBadge = document.createElement('span');
      dmgBadge.className = 'bd-banner-dmg';
      const rejected = entry.attackResolution && !entry.attackResolution.hit;
      dmgBadge.textContent = rejected
        ? 'Dano: ' + entry.damageResult.total + ' (Rejeitado)'
        : 'Dano: ' + entry.damageResult.total;
      banner.appendChild(dmgBadge);
    }
    if (entry.secret) {
      const secBadge = document.createElement('span');
      secBadge.className = 'bd-banner-secret';
      secBadge.textContent = 'Só Mestre';
      banner.appendChild(secBadge);
    }

    overlay.appendChild(banner);
  }

  boardDiceFadeTimer = setTimeout(() => {
    overlay.classList.add('fading-out');
  }, 3800);

  boardDiceClearTimer = setTimeout(() => {
    overlay.classList.add('hidden');
    overlay.classList.remove('fading-out');
    overlay.innerHTML = '';
  }, 4350);
}

// ========================================================
// AVISO FLUTUANTE DE APROVAÇÃO DE DANO AUTOMÁTICO (MESTRE)
// ========================================================
function getOrCreateGmDamageQueue() {
  let el = document.getElementById('gm-dmg-approval-stack');
  if (!el) {
    el = document.createElement('div');
    el.id = 'gm-dmg-approval-stack';
    el.className = 'gm-dmg-approval-stack';
    const host = document.querySelector('.board-stage') || document.body;
    host.appendChild(el);
  }
  return el;
}

function dismissGmDamageCard(entryId) {
  const card = document.querySelector('.gm-dmg-card[data-entry-id="' + entryId + '"]');
  if (card) card.remove();
}

function formatAppliedModeLabel(mode) {
  if (mode === 'half') return 'Resistência ½';
  if (mode === 'double') return 'Fraqueza 2×';
  if (mode === 'immune') return 'Imunidade 0';
  return 'Normal';
}

function canCurrentUserResolveDamage(ar) {
  if (!ar || !ar.hit || ar.status !== 'pending' || !(ar.damageAmount > 0)) return false;

  // Alvo Jogador -> apenas o dono daquele personagem aprova ou recusa (nunca o Mestre)
  if (ar.targetIsPlayer) {
    if (state.role === 'gm') return false;
    if (state.activePlayerPinId) {
      return state.activePlayerPinId === ar.targetPinId;
    }
    // Fallback para teste local ao alternar para Visão Jogador quando há só 1 jogador no mapa
    const scene = getSceneById(ar.sceneId) || getActiveScene();
    const players = (scene?.pins || []).filter(
      (p) => p.type === 'player' || (p.type === 'npc' && p.roleTag === 'player')
    );
    return players.length === 1 && players[0].id === ar.targetPinId;
  }

  // Alvo NPC / Inimigo -> apenas o Mestre aprova ou recusa
  return state.role === 'gm';
}

function enrichAttackAffinityForGm(entry) {
  if (state.role !== 'gm') return;
  const ar = entry?.attackResolution;
  if (!ar || ar.targetIsPlayer || !ar.hit || !(ar.damageAmount > 0) || ar.status !== 'pending') return;

  const scene = getSceneById(ar.sceneId) || getActiveScene();
  const targetPin = scene?.pins?.find((p) => p.id === ar.targetPinId);
  if (!targetPin) return;

  const res = resolveTargetDamageAffinity(targetPin, ar.damageType || '', ar.damageAmount);
  ar.autoResolved = Boolean(res.autoResolved);
  ar.autoAffinity = res.affinity || 'normal';
  ar.autoAffinityLabel = res.label || '';
  ar.suggestedMode = res.mode || 'full';
  ar.suggestedDamage = res.finalDamage;
}

function resolveAttackDamage(entryId, decision) {
  const entry = chatState.entries.find((e) => e.id === entryId);
  const ar = entry?.attackResolution;
  if (!canCurrentUserResolveDamage(ar)) {
    dismissGmDamageCard(entryId);
    return;
  }

  if (decision === 'decline') {
    ar.status = 'declined';
    ar.appliedDamage = 0;
    ar.appliedMode = 'decline';
    ar.tempAbsorbed = 0;
    showToast(
      ar.targetIsPlayer
        ? 'Dano recusado — ajuste sua vida manualmente na barra ou ficha.'
        : 'Dano recusado — ajuste manual na barra ou ficha de ' + ar.targetName + '.'
    );
  } else {
    const base = Math.max(0, Number(ar.damageAmount) || 0);
    const finalDmg =
      decision === 'immune'
        ? 0
        : decision === 'half'
        ? Math.floor(base / 2)
        : decision === 'double'
        ? base * 2
        : base;

    const out = applyDamageToPin(ar.sceneId, ar.targetPinId, finalDmg);
    if (!out) {
      showToast('Alvo "' + ar.targetName + '" não encontrado no mapa.', 'error');
      return;
    }

    ar.status = 'accepted';
    ar.appliedDamage = finalDmg;
    ar.appliedMode = decision;
    ar.tempAbsorbed = out.absorbed || 0;

    window.dispatchEvent(
      new CustomEvent('vtt:pin-stats-changed', {
        detail: {
          sceneId: ar.sceneId,
          pinId: ar.targetPinId,
          hp: out.newHp,
          maxHp: out.maxHp,
          ac: out.ac
        }
      })
    );

    const tempTxt = out.absorbed > 0 ? ' (' + out.absorbed + ' absorvido por HP Temp.)' : '';
    const modeTxt = decision === 'full' ? '' : ' [' + formatAppliedModeLabel(decision) + ']';
    showToast(
      finalDmg === 0
        ? ar.targetName + ' é imune — 0 de dano aplicado!'
        : 'Dano aplicado em ' + ar.targetName + ': −' + finalDmg + ' PV' + modeTxt + tempTxt
    );
  }

  dismissGmDamageCard(entryId);
  renderChatFeed();

  window.dispatchEvent(
    new CustomEvent('vtt:chat-resolve', {
      detail: {
        entryId,
        status: ar.status,
        appliedDamage: ar.appliedDamage,
        appliedMode: ar.appliedMode,
        tempAbsorbed: ar.tempAbsorbed || 0,
        targetIsPlayer: Boolean(ar.targetIsPlayer)
      }
    })
  );
}

function showGmDamageApprovalCard(entry) {
  const ar = entry?.attackResolution;
  if (!canCurrentUserResolveDamage(ar)) return;
  if (document.querySelector('.gm-dmg-card[data-entry-id="' + entry.id + '"]')) return;

  const stack = getOrCreateGmDamageQueue();
  const base = Math.max(0, Number(ar.damageAmount) || 0);
  const half = Math.floor(base / 2);
  const dbl = base * 2;
  const dmgTypeTxt = ar.damageType ? ' ' + ar.damageType : '';

  const isAuto = !ar.targetIsPlayer && Boolean(ar.autoResolved);
  const sugDmg = Number.isFinite(Number(ar.suggestedDamage)) ? Number(ar.suggestedDamage) : base;
  const sugMode = ar.suggestedMode || 'full';

  const autoPillHtml =
    isAuto && ar.autoAffinityLabel
      ? '<div class="gm-dmg-auto-pill aff-tag-' + (ar.autoAffinity || 'normal') + '">' +
          ar.autoAffinityLabel +
        '</div>'
      : '';

  const actionsHtml = isAuto
    ? '<button type="button" class="btn btn-primary btn-sm" data-dec="' + sugMode + '">' +
        (sugDmg === 0 ? 'Aceitar (0 PV)' : 'Aceitar (−' + sugDmg + ')') +
      '</button>' +
      '<button type="button" class="btn btn-danger-ghost btn-sm" data-dec="decline" title="Não aplicar automaticamente (ajuste manual)">Recusar</button>'
    : '<button type="button" class="btn btn-primary btn-sm" data-dec="full">Aceitar (−' + base + ')</button>' +
      '<button type="button" class="btn btn-secondary btn-sm" data-dec="half" title="Resistência (metade)">½ (−' + half + ')</button>' +
      '<button type="button" class="btn btn-secondary btn-sm" data-dec="double" title="Fraqueza (dobro)">2× (−' + dbl + ')</button>' +
      '<button type="button" class="btn btn-danger-ghost btn-sm" data-dec="decline" title="Não aplicar automaticamente (ajuste manual)">Recusar</button>';

  const titleTxt = ar.targetIsPlayer
    ? 'Você foi atingido! Confirmar Dano'
    : 'Confirmar Dano Automático';

  const card = document.createElement('div');
  card.className = 'gm-dmg-card glass' + (ar.isCrit ? ' is-crit' : '');
  card.dataset.entryId = entry.id;
  card.innerHTML =
    '<div class="gm-dmg-head">' +
      '<strong>' + getUiIcon('swords', 14) + '<span>' + titleTxt + '</span></strong>' +
      (ar.isCrit ? '<span class="gm-dmg-crit-pill">CRÍTICO 2×</span>' : '') +
    '</div>' +
    '<div class="gm-dmg-summary"></div>' +
    '<div class="gm-dmg-meta"></div>' +
    autoPillHtml +
    '<div class="gm-dmg-actions">' + actionsHtml + '</div>';

  card.querySelector('.gm-dmg-summary').textContent =
    (entry.speaker || 'Atacante') +
    ' acertou ' +
    ar.targetName +
    ' • ' +
    (isAuto && sugDmg !== base ? base + ' → ' + sugDmg : base) +
    dmgTypeTxt;
  card.querySelector('.gm-dmg-meta').textContent =
    'Ataque ' + (entry.total ?? 0) + ' vs CA ' + ar.targetAc + (ar.isCrit ? ' (20 Natural)' : '');

  card.querySelectorAll('button[data-dec]').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      resolveAttackDamage(entry.id, btn.dataset.dec);
    };
  });

  stack.appendChild(card);
}

function syncPendingApprovalCards() {
  const stack = document.getElementById('gm-dmg-approval-stack');
  if (stack) stack.innerHTML = '';
  chatState.entries.forEach((entry) => {
    if (canCurrentUserResolveDamage(entry.attackResolution)) {
      showGmDamageApprovalCard(entry);
    }
  });
}

function syncUnreadBadge() {
  const badge = document.getElementById('chat-unread-badge');
  if (!badge) return;
  badge.textContent = chatState.unreadCount > 99 ? '99+' : String(chatState.unreadCount);
  badge.classList.toggle('hidden', chatState.isOpen || chatState.unreadCount === 0);
}

function syncGmSecretControls() {
  const row = document.getElementById('chat-secret-wrap');
  if (row) row.classList.toggle('hidden', state.role !== 'gm');
  if (state.role !== 'gm') {
    chatState.secretMode = false;
    const chk = document.getElementById('chat-secret-check');
    if (chk) chk.checked = false;
  }
  syncPendingApprovalCards();
  renderChatFeed();
}
function buildRollBreakdownHtml(terms = []) {
  if (!terms.length) return '';
  return terms
    .map((t, idx) => {
      const prefix = idx === 0 ? (t.sign < 0 ? '-' : '') : t.sign < 0 ? ' - ' : ' + ';
      if (t.kind === 'mod') {
        return '<span class="roll-mod-chip">' + prefix + t.value + '</span>';
      }
      const list = Array.isArray(t.rolls) ? t.rolls : [];
      const chips = list
        .map((r) => {
          const isCrit = r.kept && r.val === t.sides && t.sides >= 4;
          const isFumble = r.kept && r.val === 1 && t.sides >= 4;
          const cls =
            'roll-die-chip' +
            (r.kept ? '' : ' dropped') +
            (isCrit ? ' crit' : '') +
            (isFumble ? ' fumble' : '');
          return '<span class="' + cls + '" title="D' + t.sides + '">' + r.val + '</span>';
        })
        .join('');
      const keepTag = t.keepMode ? 'k' + t.keepMode + t.keepCount : '';
      return (
        '<span class="roll-term-group">' +
        prefix +
        '<em class="roll-term-tag">' +
        t.count +
        'd' +
        t.sides +
        keepTag +
        '</em>' +
        chips +
        '</span>'
      );
    })
    .join('');
}

function renderChatFeed() {
  const feed = document.getElementById('chat-feed-list');
  if (!feed) return;

  const isGM = state.role === 'gm';
  const visible = chatState.entries.filter((e) => {
    if (e.secret && !isGM) return false;
    if (chatState.filter === 'all') return true;
    return e.kind === chatState.filter;
  });

  if (!visible.length) {
    feed.innerHTML = `
      <div class="chat-empty-state">
        ${getUiIcon('d20', 24)}
        <p>Sem mensagens ou rolagens ainda.</p>
        <span>Use a bandeja 3D abaixo, role direto na Ficha 5e ou digite algo como <strong>2d8+3</strong>.</span>
      </div>
    `;
    return;
  }

  feed.innerHTML = '';
  visible.forEach((entry) => {
    const card = document.createElement('div');
    card.className = `chat-entry chat-entry-${entry.kind}${entry.secret ? ' is-secret' : ''}`;

    const header = document.createElement('div');
    header.className = 'chat-entry-head';
    header.innerHTML = `
      <span class="chat-speaker-dot" style="background:${entry.color || 'var(--accent-bright)'}"></span>
      <strong class="chat-speaker-name"></strong>
      ${entry.secret ? `<span class="chat-secret-tag">${getUiIcon('eyeOff', 11)}<span>Só Mestre</span></span>` : ''}
      <span class="chat-entry-time">${entry.time || ''}</span>
    `;
    header.querySelector('.chat-speaker-name').textContent = entry.speaker || 'Mesa';
    card.appendChild(header);

    if (entry.kind === 'msg') {
      const p = document.createElement('p');
      p.className = 'chat-msg-text';
      p.textContent = entry.text || '';
      card.appendChild(p);
    } else {
      const body = document.createElement('div');
      body.className = 'chat-roll-body';

      if (entry.label) {
        const lbl = document.createElement('div');
        lbl.className = 'chat-roll-label';
        lbl.textContent = entry.label;
        body.appendChild(lbl);
      }

      if (entry.legacyText) {
        const leg = document.createElement('div');
        leg.className = 'chat-roll-legacy';
        leg.textContent = entry.legacyText;
        body.appendChild(leg);
      } else {
        const mainRow = document.createElement('div');
        mainRow.className = 'chat-roll-main';

        const breakdown = document.createElement('div');
        breakdown.className = 'chat-roll-breakdown';
        breakdown.innerHTML = buildRollBreakdownHtml(entry.terms || []);

        const totalBox = document.createElement('div');
        totalBox.className =
          'chat-roll-total' +
          (entry.hasCrit ? ' crit' : '') +
          (entry.hasFumble ? ' fumble' : '');
        totalBox.textContent = String(entry.total ?? 0);

        mainRow.appendChild(breakdown);
        mainRow.appendChild(totalBox);
        body.appendChild(mainRow);

        if (entry.hasCrit || entry.hasFumble) {
          const badge = document.createElement('div');
          badge.className = 'chat-roll-callout ' + (entry.hasCrit ? 'crit' : 'fumble');
          badge.textContent = entry.hasCrit
            ? 'ACERTO CRÍTICO (20 NATURAL)'
            : 'FALHA CRÍTICA (1 NATURAL)';
          body.appendChild(badge);
        }

        // Resultado contra o alvo mirado (CA visível APENAS para o Mestre!)
        const ar = entry.attackResolution;
        if (ar) {
          const verdict = document.createElement('div');
          verdict.className = 'chat-target-verdict ' + (ar.hit ? 'is-hit' : 'is-miss');
                    const showAc = isGM || Boolean(ar.targetIsPlayer);
          const acDetail = showAc ? ' (' + (entry.total ?? 0) + ' vs CA ' + ar.targetAc + ')' : '';
          verdict.textContent =
            'Alvo: ' +
            ar.targetName +
            acDetail +
            ' • ' +
            (ar.hit ? 'PASSOU A DEFESA!' : 'NÃO PASSOU A DEFESA');
          body.appendChild(verdict);
        }

        // Linha de dano (com tag "(Rejeitado)" se errou ou controles de aprovação se acertou)
        if (entry.damageResult) {
          const isRejected = Boolean(ar && !ar.hit);
          const dmgBox = document.createElement('div');
          dmgBox.className = 'chat-damage-row' + (isRejected ? ' is-rejected' : '');
          const critTag =
            entry.damageResult.isCritDoubled && !isRejected
              ? '<span class="chat-dmg-crit-tag">Dados 2×</span>'
              : '';
          const typeTxt = entry.damageResult.damageType
            ? '<span class="chat-dmg-type">' + entry.damageResult.damageType + '</span>'
            : '';
          const rejTag = isRejected ? '<span class="chat-dmg-rejected-tag">(Rejeitado)</span>' : '';

          dmgBox.innerHTML =
            '<span class="chat-dmg-tag">' + getUiIcon('swords', 12) + ' Dano</span>' +
            critTag +
            '<div class="chat-roll-breakdown">' + buildRollBreakdownHtml(entry.damageResult.terms || []) + '</div>' +
            '<strong class="chat-dmg-total">' + entry.damageResult.total + '</strong>' +
            typeTxt +
            rejTag;
          body.appendChild(dmgBox);
        } else if (entry.damageText) {
          const isRejected = Boolean(ar && !ar.hit);
          const dmgNote = document.createElement('div');
          dmgNote.className = 'chat-damage-row' + (isRejected ? ' is-rejected' : '');
          dmgNote.innerHTML =
            '<span class="chat-dmg-tag">' + getUiIcon('swords', 12) + ' Efeito</span>' +
            '<span class="chat-dmg-note"></span>' +
            (isRejected ? '<span class="chat-dmg-rejected-tag">(Rejeitado)</span>' : '');
          dmgNote.querySelector('.chat-dmg-note').textContent = entry.damageText;
          body.appendChild(dmgNote);
        }

        // Status / Botões de confirmação de dano automático (Jogador se alvo for Jogador; Mestre se for NPC)
        if (ar && ar.hit && ar.damageAmount > 0) {
          const statusRow = document.createElement('div');
          statusRow.className = 'chat-dmg-status-row';

          if (ar.status === 'pending') {
            if (canCurrentUserResolveDamage(ar)) {
              const base = Math.max(0, Number(ar.damageAmount) || 0);
              const half = Math.floor(base / 2);
              const dbl = base * 2;
              const isAuto = !ar.targetIsPlayer && Boolean(ar.autoResolved);
              const sugDmg = Number.isFinite(Number(ar.suggestedDamage)) ? Number(ar.suggestedDamage) : base;
              const sugMode = ar.suggestedMode || 'full';

              const autoTagHtml =
                isAuto && ar.autoAffinityLabel
                  ? '<div class="gm-dmg-auto-pill aff-tag-' + (ar.autoAffinity || 'normal') + '">' +
                      ar.autoAffinityLabel +
                    '</div>'
                  : '';

              const btnsHtml = isAuto
                ? '<button type="button" class="chat-ap-btn is-accept" data-dec="' + sugMode + '">' +
                    (sugDmg === 0 ? 'Aceitar (0 PV)' : 'Aceitar (−' + sugDmg + ')') +
                  '</button>' +
                  '<button type="button" class="chat-ap-btn is-decline" data-dec="decline">Recusar</button>'
                : '<button type="button" class="chat-ap-btn is-accept" data-dec="full">Aceitar (−' + base + ')</button>' +
                  '<button type="button" class="chat-ap-btn" data-dec="half" title="Resistência (½)">½ (−' + half + ')</button>' +
                  '<button type="button" class="chat-ap-btn" data-dec="double" title="Fraqueza (2×)">2× (−' + dbl + ')</button>' +
                  '<button type="button" class="chat-ap-btn is-decline" data-dec="decline">Recusar</button>';

              statusRow.innerHTML = autoTagHtml + '<div class="chat-gm-approve-bar">' + btnsHtml + '</div>';
              statusRow.querySelectorAll('button[data-dec]').forEach((btn) => {
                btn.onclick = () => resolveAttackDamage(entry.id, btn.dataset.dec);
              });
            } else {
              const waitTxt = ar.targetIsPlayer
                ? 'Aguardando ' + ar.targetName + ' confirmar o dano...'
                : 'Aguardando confirmação do Mestre...';
              statusRow.innerHTML = '<span class="chat-dmg-status-pill is-pending">' + waitTxt + '</span>';
            }
          } else if (ar.status === 'accepted') {
            if (isGM || ar.targetIsPlayer) {
              const modePart =
                ar.appliedMode && ar.appliedMode !== 'full'
                  ? ' • ' + formatAppliedModeLabel(ar.appliedMode)
                  : '';
              const tempPart = ar.tempAbsorbed > 0 ? ' (' + ar.tempAbsorbed + ' HP Temp.)' : '';
              statusRow.innerHTML =
                '<span class="chat-dmg-status-pill is-accepted">✓ Dano aplicado: −' +
                ar.appliedDamage +
                ' PV' +
                modePart +
                tempPart +
                '</span>';
            } else {
              statusRow.innerHTML =
                '<span class="chat-dmg-status-pill is-accepted">✓ Dano aplicado: −' +
                ar.damageAmount +
                ' PV</span>';
            }
          } else if (ar.status === 'declined') {
            const decTxt = ar.targetIsPlayer
              ? 'Recusado por ' + ar.targetName + ' (ajuste manual)'
              : 'Recusado pelo Mestre (aplicar manualmente)';
            statusRow.innerHTML =
              '<span class="chat-dmg-status-pill is-declined">' + decTxt + '</span>';
          }

          body.appendChild(statusRow);
        }
      }

      card.appendChild(body);
    }

    feed.appendChild(card);
  });

  feed.scrollTop = feed.scrollHeight;
}

function appendEntry(entry, { broadcast = true, animate3d = false } = {}) {
  if (!entry) return;
  if (entry.secret && state.role !== 'gm') return;

  chatState.entries.push(entry);
  if (chatState.entries.length > MAX_HISTORY) {
    chatState.entries.shift();
  }

  if (!chatState.isOpen) {
    chatState.unreadCount += 1;
    syncUnreadBadge();
  }

      // Calcula automaticamente Resistência / Fraqueza / Imunidade de NPCs apenas no navegador do Mestre
  if (
    state.role === 'gm' &&
    entry.attackResolution &&
    !entry.attackResolution.targetIsPlayer &&
    entry.attackResolution.hit &&
    entry.attackResolution.status === 'pending'
  ) {
    enrichAttackAffinityForGm(entry);
  }

  renderChatFeed();

  if (canCurrentUserResolveDamage(entry.attackResolution)) {
    showGmDamageApprovalCard(entry);
  }

  if (animate3d && entry.kind === 'roll' && Array.isArray(entry.visualDice) && entry.visualDice.length) {
    rollDiceOnBoard3D(entry.visualDice, entry).then((ok) => {
      if (!ok) {
        animate3DDiceStage(entry.visualDice);
        animateBoard3DDice(entry.visualDice, entry);
      } else {
        animate3DDiceStage(entry.visualDice);
        const stage = document.getElementById('dice-3d-stage');
        if (stage) {
          stage.querySelectorAll('.rolling').forEach((el) => {
            el.classList.remove('rolling');
            el.classList.add('settled');
          });
        }
      }
    });
  }

  if (broadcast && !entry.secret) {
    // Anti-spoiler: nunca envia dados de resistência/fraqueza no pacote de chat
    const outbound = entry.attackResolution
      ? {
          ...entry,
          attackResolution: {
            ...entry.attackResolution,
            autoResolved: false,
            autoAffinity: 'normal',
            autoAffinityLabel: '',
            suggestedMode: 'full',
            suggestedDamage: entry.attackResolution.damageAmount
          }
        }
      : entry;

    window.dispatchEvent(
      new CustomEvent('vtt:chat-send', {
        detail: { kind: entry.kind, entry: outbound }
      })
    );
  }
}

export function rollD20ToChat({ speaker, color, label, bonus = 0, advMode = 'normal', secret = false }) {
  const sp = speaker ? { name: speaker, color: color || '#2563eb' } : getDefaultSpeaker();
  const dicePart = advMode === 'adv' ? '2d20kh1' : advMode === 'dis' ? '2d20kl1' : '1d20';
  const modPart = bonus === 0 ? '' : fmtSigned(bonus);
  const formula = `${dicePart}${modPart}`;
  const res = evaluateDiceFormula(formula);
  if (!res) return null;

  const modeTag = advMode === 'adv' ? ' • Vantagem' : advMode === 'dis' ? ' • Desvantagem' : '';
  const entry = {
    id: `roll_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    kind: 'roll',
    speaker: sp.name,
    color: sp.color,
    label: `${label}${modeTag}`,
    formula: res.formula,
    total: res.total,
    terms: res.terms,
    visualDice: res.visualDice,
    hasCrit: res.hasCrit,
    hasFumble: res.hasFumble,
    secret: Boolean(secret && state.role === 'gm'),
    time: nowTimeStr()
  };

  appendEntry(entry, { broadcast: true, animate3d: true });
  return entry;
}

export function rollFormulaToChat({ speaker, color, label, formula, secret = false }) {
  const res = evaluateDiceFormula(formula);
  if (!res) return null;
  const sp = speaker ? { name: speaker, color: color || '#2563eb' } : getDefaultSpeaker();

  const entry = {
    id: `roll_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    kind: 'roll',
    speaker: sp.name,
    color: sp.color,
    label: label || res.formula,
    formula: res.formula,
    total: res.total,
    terms: res.terms,
    visualDice: res.visualDice,
    hasCrit: res.hasCrit,
    hasFumble: res.hasFumble,
    secret: Boolean(secret && state.role === 'gm'),
    time: nowTimeStr()
  };

  appendEntry(entry, { broadcast: true, animate3d: true });
  return entry;
}

/**
 * Rola uma Macro / Ataque (fórmula principal + dano opcional) com checagem automática de Alvo/CA
 * e dobra de dados de dano em Acerto Crítico (20 Natural).
 */
export function rollMacroToChat(
  speaker,
  macro,
  { color = null, secret = false, attackerPinId = null, damageType = '' } = {}
) {
  if (!macro) return null;
  const sp = speaker ? { name: speaker, color: color || '#2563eb' } : getDefaultSpeaker();
  const mainRes = macro.formula ? evaluateDiceFormula(macro.formula) : null;

  const isD20Attack = Boolean(
    mainRes && Array.isArray(mainRes.terms) && mainRes.terms.some((t) => t.kind === 'dice' && t.sides === 20)
  );
  const isCrit = Boolean(isD20Attack && mainRes.hasCrit);
  const isFumble = Boolean(isD20Attack && mainRes.hasFumble);

  // Dobra APENAS os dados de dano se for 20 natural (regra D&D 5e)
  const parsedDmg = macro.damage ? parseDamageInput(macro.damage, isCrit, damageType) : { result: null, note: '', damageType };
  const dmgRes = parsedDmg.result;

  if (!mainRes && !dmgRes) {
    const entry = {
      id: `roll_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      kind: 'roll',
      speaker: sp.name,
      color: sp.color,
      label: macro.name || 'Habilidade',
      legacyText: [macro.formula, macro.damage].filter(Boolean).join(' • ') || 'Habilidade usada',
      secret: Boolean(secret && state.role === 'gm'),
      time: nowTimeStr()
    };
    appendEntry(entry, { broadcast: true, animate3d: false });
    return entry;
  }

  // Checagem automática contra o alvo mirado (se for ataque com d20)
  let attackResolution = null;
  const activeScene = getActiveScene();
  if (isD20Attack && activeScene) {
    const targetInfo = getCombatTarget();
    if (
      targetInfo &&
      targetInfo.sceneId === activeScene.id &&
      targetInfo.pin &&
      (!attackerPinId || targetInfo.pin.id !== attackerPinId)
    ) {
      const targetPin = targetInfo.pin;
      const targetAc = Number(targetPin.ac ?? 10);
      const hit = isCrit ? true : isFumble ? false : mainRes.total >= targetAc;
      const dmgVal = dmgRes ? Math.max(0, Number(dmgRes.total) || 0) : 0;

      attackResolution = {
        sceneId: activeScene.id,
        targetPinId: targetPin.id,
        targetName: targetPin.name || 'Alvo',
        targetIsPlayer: Boolean(
          targetPin.type === 'player' || (targetPin.type === 'npc' && targetPin.roleTag === 'player')
        ),
        targetAc,
        hit,
        isCrit,
        isFumble,
        damageAmount: dmgVal,
        damageType: parsedDmg.damageType || '',
        status: hit ? (dmgVal > 0 ? 'pending' : 'accepted') : 'rejected',
        appliedDamage: 0,
        appliedMode: null,
        tempAbsorbed: 0
      };

      if (hit) {
        showToast(
          state.role === 'gm'
            ? 'ACERTOU ' + attackResolution.targetName + ' (' + mainRes.total + ' vs CA ' + targetAc + ')'
            : 'ACERTOU ' + attackResolution.targetName + '!'
        );
      } else {
        showToast(
          state.role === 'gm'
            ? 'ERROU ' + attackResolution.targetName + ' (' + mainRes.total + ' vs CA ' + targetAc + ') — dano rejeitado.'
            : 'ERROU ' + attackResolution.targetName + ' — dano rejeitado.'
        );
      }
    }
  }

  const primary = mainRes || dmgRes;
  const secondaryDmg = mainRes && dmgRes ? dmgRes : null;
  const includeDmgDice3D = Boolean(secondaryDmg && (!attackResolution || attackResolution.hit));
  const visual = [
    ...(primary.visualDice || []),
    ...(includeDmgDice3D ? secondaryDmg.visualDice || [] : [])
  ];

  const entry = {
    id: `roll_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    kind: 'roll',
    speaker: sp.name,
    color: sp.color,
    label: macro.name || primary.formula,
    formula: primary.formula,
    total: primary.total,
    terms: primary.terms,
    visualDice: visual,
    hasCrit: primary.hasCrit,
    hasFumble: primary.hasFumble,
    damageResult: secondaryDmg,
    damageText: !secondaryDmg && mainRes && parsedDmg.note ? parsedDmg.note : '',
    attackResolution,
    secret: Boolean(secret && state.role === 'gm'),
    time: nowTimeStr()
  };

  appendEntry(entry, { broadcast: true, animate3d: true });
  return entry;
}

export function openChatDrawer() {
  const drawer = document.getElementById('chat-drawer');
  if (!drawer) return;
  chatState.isOpen = true;
  chatState.unreadCount = 0;
  drawer.classList.remove('collapsed');
  syncUnreadBadge();
  const toggleBtn = document.getElementById('btn-toggle-chat');
  if (toggleBtn) {
    toggleBtn.querySelector('.chat-toggle-arrow').innerHTML = getUiIcon('chevronRight', 14);
  }
}

export function initChat() {
  if (chatState.initialized) return;
  const drawer = document.getElementById('chat-drawer');
  if (!drawer) return;
  chatState.initialized = true;

  drawer.innerHTML = `
    <button type="button" id="btn-toggle-chat" class="chat-edge-toggle glass" title="Abrir/Fechar Chat e Dados 3D">
      ${getUiIcon('chat', 16)}
      <span class="chat-toggle-arrow">${getUiIcon('chevronLeft', 14)}</span>
      <span id="chat-unread-badge" class="chat-unread-badge hidden">0</span>
    </button>

    <div class="chat-panel-inner">
      <div class="chat-panel-header">
        <div class="chat-panel-title">
          ${getUiIcon('d20', 16)}
          <strong>Chat & Dados 3D</strong>
        </div>
        <div class="chat-header-actions">
          <button type="button" class="mini-btn" id="chat-btn-clear" title="Limpar histórico local">${getUiIcon('trash', 13)}</button>
          <button type="button" class="mini-btn" id="chat-btn-close" title="Recolher barra">${getUiIcon('chevronRight', 14)}</button>
        </div>
      </div>

      <div class="chat-filter-bar" role="tablist">
        <button type="button" class="chat-filter-btn active" data-filter="all">Todos</button>
        <button type="button" class="chat-filter-btn" data-filter="roll">Rolagens</button>
        <button type="button" class="chat-filter-btn" data-filter="msg">Chat</button>
      </div>

      <div id="chat-feed-list" class="chat-feed-list"></div>

      <!-- BANDEJA DE DADOS 3D -->
      <div class="dice-tray-section" id="dice-tray-section">
        <button type="button" class="dice-tray-header" id="btn-toggle-tray" aria-expanded="true" title="Clique para minimizar ou expandir a bandeja de dados">
          <span class="dice-tray-title">${getUiIcon('d20', 13)} Bandeja de Dados 3D</span>
          <span class="dice-tray-header-right">
            <span class="dice-tray-preview" id="dice-tray-preview">1D20</span>
            <span class="dice-tray-min-pill" id="dice-tray-min-pill">
              ${getUiIcon('minus', 11)}<span>Minimizar</span>
            </span>
          </span>
        </button>

        <div class="dice-tray-body" id="dice-tray-body">
          <div id="dice-3d-stage" class="dice-3d-stage">
            <span class="dice-stage-hint">Clique em um dado abaixo para rolar em 3D</span>
          </div>

          <div class="dice-controls-row">
            <div class="dice-stepper">
              <span class="dice-ctrl-lbl">Qtd</span>
              <div class="dice-step-box">
                <button type="button" class="mini-btn" id="tray-qty-minus">${getUiIcon('minus', 11)}</button>
                <input type="number" id="tray-qty-input" min="1" max="20" value="1" />
                <button type="button" class="mini-btn" id="tray-qty-plus">${getUiIcon('plus', 11)}</button>
              </div>
            </div>

            <div class="dice-stepper">
              <span class="dice-ctrl-lbl">Mod</span>
              <div class="dice-step-box">
                <button type="button" class="mini-btn" id="tray-mod-minus">${getUiIcon('minus', 11)}</button>
                <input type="number" id="tray-mod-input" min="-99" max="99" value="0" />
                <button type="button" class="mini-btn" id="tray-mod-plus">${getUiIcon('plus', 11)}</button>
              </div>
            </div>
          </div>

          <div class="dice-adv-row">
            <button type="button" class="dice-adv-btn active" data-adv="normal">Normal</button>
            <button type="button" class="dice-adv-btn" data-adv="adv">Vantagem</button>
            <button type="button" class="dice-adv-btn" data-adv="dis">Desvantagem</button>
          </div>

          <label class="chat-secret-row" id="chat-secret-wrap">
            <input type="checkbox" id="chat-secret-check" />
            <span>Rolar oculto (visível apenas para o Mestre)</span>
          </label>

          <div class="dice-grid-8" id="dice-tray-buttons">
            ${TRAY_DICE.map(
              (s) => `<button type="button" class="dice-pick-btn" data-sides="${s}" title="Rolar D${s}">
                        <span class="dice-pick-tag">D${s}</span>
                      </button>`
            ).join('')}
          </div>
        </div>
      </div>

      <!-- INPUT DE CHAT & DADOS LIVRES -->
      <form id="chat-input-form" class="chat-input-form" autocomplete="off">
        <input
          type="text"
          id="chat-text-input"
          class="modal-input"
          placeholder="Mensagem ou dado (ex: 3d100+5, /r 4d6kh3)"
          maxlength="320"
        />
        <button type="submit" class="btn btn-primary btn-sm chat-send-btn" title="Enviar / Rolar">
          ${getUiIcon('send', 14)}
        </button>
      </form>
    </div>
  `;

  const toggleDrawer = () => {
    chatState.isOpen = !chatState.isOpen;
    drawer.classList.toggle('collapsed', !chatState.isOpen);
    if (chatState.isOpen) chatState.unreadCount = 0;
    syncUnreadBadge();
    const arrow = document.querySelector('#btn-toggle-chat .chat-toggle-arrow');
    if (arrow) arrow.innerHTML = getUiIcon(chatState.isOpen ? 'chevronRight' : 'chevronLeft', 14);
  };

  document.getElementById('btn-toggle-chat').onclick = toggleDrawer;
  document.getElementById('chat-btn-close').onclick = toggleDrawer;

  document.getElementById('chat-btn-clear').onclick = () => {
    chatState.entries = [];
    const stack = document.getElementById('gm-dmg-approval-stack');
    if (stack) stack.innerHTML = '';
    renderChatFeed();
  };

  drawer.querySelectorAll('.chat-filter-btn').forEach((btn) => {
    btn.onclick = () => {
      chatState.filter = btn.dataset.filter;
      drawer.querySelectorAll('.chat-filter-btn').forEach((b) => b.classList.toggle('active', b === btn));
      renderChatFeed();
    };
  });

  const trayBody = document.getElementById('dice-tray-body');
  const trayToggleBtn = document.getElementById('btn-toggle-tray');
  const trayMinPill = document.getElementById('dice-tray-min-pill');
  trayToggleBtn.onclick = () => {
    chatState.trayOpen = !chatState.trayOpen;
    trayBody.classList.toggle('hidden', !chatState.trayOpen);
    trayToggleBtn.setAttribute('aria-expanded', String(chatState.trayOpen));
    if (trayMinPill) {
      trayMinPill.innerHTML = chatState.trayOpen
        ? getUiIcon('minus', 11) + '<span>Minimizar</span>'
        : getUiIcon('plus', 11) + '<span>Expandir</span>';
    }
  };

  const qtyInp = document.getElementById('tray-qty-input');
  const modInp = document.getElementById('tray-mod-input');
  const previewEl = document.getElementById('dice-tray-preview');

  const syncTrayPreview = () => {
    qtyInp.value = String(chatState.qty);
    modInp.value = String(chatState.mod);
    const modTxt = chatState.mod === 0 ? '' : fmtSigned(chatState.mod);
    const advTxt = chatState.advMode === 'adv' ? ' (V)' : chatState.advMode === 'dis' ? ' (D)' : '';
    previewEl.textContent = `${chatState.qty}D•${modTxt}${advTxt}`;
  };

  document.getElementById('tray-qty-minus').onclick = () => {
    chatState.qty = Math.max(1, chatState.qty - 1);
    syncTrayPreview();
  };
  document.getElementById('tray-qty-plus').onclick = () => {
    chatState.qty = Math.min(20, chatState.qty + 1);
    syncTrayPreview();
  };
  qtyInp.oninput = () => {
    chatState.qty = Math.max(1, Math.min(20, Math.floor(Number(qtyInp.value) || 1)));
    syncTrayPreview();
  };

  document.getElementById('tray-mod-minus').onclick = () => {
    chatState.mod = Math.max(-99, chatState.mod - 1);
    syncTrayPreview();
  };
  document.getElementById('tray-mod-plus').onclick = () => {
    chatState.mod = Math.min(99, chatState.mod + 1);
    syncTrayPreview();
  };
  modInp.oninput = () => {
    chatState.mod = Math.max(-99, Math.min(99, Math.trunc(Number(modInp.value) || 0)));
    syncTrayPreview();
  };

  drawer.querySelectorAll('.dice-adv-btn').forEach((btn) => {
    btn.onclick = () => {
      chatState.advMode = btn.dataset.adv;
      drawer.querySelectorAll('.dice-adv-btn').forEach((b) => b.classList.toggle('active', b === btn));
      syncTrayPreview();
    };
  });

  const secretChk = document.getElementById('chat-secret-check');
  secretChk.onchange = () => {
    chatState.secretMode = secretChk.checked && state.role === 'gm';
  };
  syncGmSecretControls();

  drawer.querySelectorAll('.dice-pick-btn').forEach((btn) => {
    btn.onclick = () => {
      const sides = Number(btn.dataset.sides);
      const sp = getDefaultSpeaker();
      const modStr = chatState.mod === 0 ? '' : fmtSigned(chatState.mod);

      if (sides === 20 && chatState.qty === 1 && chatState.advMode !== 'normal') {
        rollD20ToChat({
          speaker: sp.name,
          color: sp.color,
          label: 'Rolagem D20' + modStr,
          bonus: chatState.mod,
          advMode: chatState.advMode,
          secret: chatState.secretMode
        });
      } else {
        const formula = chatState.qty + 'd' + sides + modStr;
        rollFormulaToChat({
          speaker: sp.name,
          color: sp.color,
          label: 'Bandeja (' + formula.toUpperCase() + ')',
          formula,
          secret: chatState.secretMode
        });
      }
    };
  });

  const chatForm = document.getElementById('chat-input-form');
  const chatInput = document.getElementById('chat-text-input');
  const cmdRegex = new RegExp('^/(r|roll|rolar|gm|s)\\s+(.+)$', 'i');
  const splitLabelRegex = new RegExp('\\s+#\\s*|\\s+-\\s+');

  chatForm.onsubmit = (e) => {
    e.preventDefault();
    const raw = chatInput.value.trim();
    if (!raw) return;
    chatInput.value = '';

    const sp = getDefaultSpeaker();
    let isSecretCmd = false;
    let formulaCandidate = null;
    let customLabel = '';

    const cmdMatch = cmdRegex.exec(raw);
    if (cmdMatch) {
      const cmd = cmdMatch[1].toLowerCase();
      isSecretCmd = (cmd === 'gm' || cmd === 's') && state.role === 'gm';
      const rest = cmdMatch[2].trim();
      const parts = rest.split(splitLabelRegex);
      formulaCandidate = parts[0].trim();
      customLabel = parts[1] ? parts[1].trim() : '';
    } else if (PURE_DICE_REGEX.test(raw)) {
      formulaCandidate = raw;
    }

    if (formulaCandidate) {
      const rolled = rollFormulaToChat({
        speaker: sp.name,
        color: sp.color,
        label: customLabel || 'Rolagem (' + formulaCandidate.toUpperCase() + ')',
        formula: formulaCandidate,
        secret: isSecretCmd || chatState.secretMode
      });
      if (rolled) return;
    }

    appendEntry(
      {
        id: 'msg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        kind: 'msg',
        speaker: sp.name,
        color: sp.color,
        text: raw,
        secret: false,
        time: nowTimeStr()
      },
      { broadcast: true, animate3d: false }
    );
  };

  window.addEventListener('vtt:chat-incoming', (ev) => {
    const entry = ev.detail?.entry;
    if (!entry) return;
    appendEntry(entry, { broadcast: false, animate3d: entry.kind === 'roll' });
  });

    window.addEventListener('vtt:chat-resolve-incoming', (ev) => {
    const d = ev.detail || {};
    const entry = chatState.entries.find((e) => e.id === d.entryId);
    if (!entry?.attackResolution) return;
    entry.attackResolution.status = d.status;
      if (state.role === 'gm' || entry.attackResolution.targetIsPlayer) {
      entry.attackResolution.appliedDamage = d.appliedDamage ?? entry.attackResolution.damageAmount ?? 0;
      entry.attackResolution.appliedMode = d.appliedMode || 'full';
      entry.attackResolution.tempAbsorbed = d.tempAbsorbed || 0;
    } else {
      entry.attackResolution.appliedDamage = entry.attackResolution.damageAmount ?? 0;
      entry.attackResolution.appliedMode = 'full';
      entry.attackResolution.tempAbsorbed = 0;
    }
    dismissGmDamageCard(d.entryId);
    renderChatFeed();
  });

  window.addEventListener('vtt:legacy-roll', (ev) => {
    const d = ev.detail || {};
    appendEntry(
      {
        id: `roll_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        kind: 'roll',
        speaker: d.speaker || 'Mesa',
        color: d.color || '#d4a64f',
        label: d.label || 'Rolagem',
        legacyText: d.detailText || d.text || '',
        secret: Boolean(d.secret && state.role === 'gm'),
        time: nowTimeStr()
      },
      { broadcast: true, animate3d: false }
    );
  });

  const roleObserver = new MutationObserver(syncGmSecretControls);
  roleObserver.observe(document.body, { attributes: true, attributeFilter: ['data-role'] });

  syncTrayPreview();
  renderChatFeed();

  setTimeout(() => {
    preloadDice3D();
  }, 1200);
}
// FIM DO CHAT.JS
