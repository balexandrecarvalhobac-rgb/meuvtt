/**
 * Módulo de Pin Personagem / NPC / Inimigo.
 * Inclui tamanhos D&D 5e (escala 1,5m), 4 sprites direcionais, barra de vida,
 * Ficha D&D 5e completa e Inventário (Corpo Humano + Catálogo) idênticos aos jogadores,
 * HUD flutuante do Mestre, combate por ordem e Recrutar Aliado.
 */

import {
  state,
  getSceneById,
  getActiveScene,
  addNpcPin,
  updatePin,
  removePin,
  adjustPinHp,
  togglePinCombat,
  getPinCombatIndex,
  setSelectedPin,
  canPinBeHidden,
  isPinHiddenForRole,
  togglePinHidden,
  isOwnPlayerPin,
  getCombatTarget,
  getTargetsOnPin,
  toggleCombatTarget
} from '../core/state.js';

const TARGET_ICON_SVG =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="7"></circle>' +
    '<line x1="12" y1="2" x2="12" y2="6"></line>' +
    '<line x1="12" y1="18" x2="12" y2="22"></line>' +
    '<line x1="2" y1="12" x2="6" y2="12"></line>' +
    '<line x1="18" y1="12" x2="22" y2="12"></line>' +
  '</svg>';

function getMyTargetMeta() {
  if (state.role === 'gm') {
    return { color: '#ef4444', label: 'Mestre' };
  }
  const sc = getActiveScene();
  const mine = sc?.pins?.find((p) => p.id === state.activePlayerPinId);
  if (mine) {
    return { color: mine.color || '#38bdf8', label: mine.name || 'Jogador' };
  }
  const nick = (localStorage.getItem('vtt_net_nick') || 'Jogador').trim() || 'Jogador';
  return { color: '#38bdf8', label: nick };
}
import { compressImage, formatBytes } from '../core/media.js';
import { saveMediaRecord, getMediaRecord } from '../core/storage.js';
import { showToast, showModalConfirm, showModalPrompt } from './ui.js';
import { attachColorPicker } from './colorpicker.js';
import { drawPinIconMedallion, renderIconPicker, getIconMarkup, getDefaultIconForPin, getUiIcon } from './icons.js';
import { rollMacroToChat } from './chat.js';
import { mountDamageAffinitiesPanel } from './dnd5e.js';
import { togglePinInCombatWithInitiative, renderCombatTrackerHud } from './combat.js';
import {
  mountDnd5eSheet,
  mountInventoryAndBody,
  createDefaultDnd5eSheet,
  acquireFloatingPopupRoot,
  setupPopupWindowBehavior
} from './players.js';
import {
  getItemLightConfig,
  formatLightLabel,
  isItemEquipped,
  equipItemToBodySlot,
  getPreferredSlotForItem,
  canItemAttack,
  computeItemAttackStats,
  triggerEquippedItemAttack,
  isHealingConsumableItem,
  useHealingConsumableItem
} from './catalog.js';

import { dropLightItemToScene } from './lighting.js';
import {
  mountGrimoireTab,
  isPinSpellcaster,
  ensureSpellbookData,
  getSpellById,
  castSpellFromData,
  getPinCircleSlotStatus
} from './spells.js';

const FLOAT_FLAME_SVG =
  '<svg class="ui-svg-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M12 2c.5 4-3 6.2-3 10a5 5 0 0 0 10 0c0-3.2-2.2-5.6-3.5-7-.2 1.6-1 2.7-2 3.2.2-2.1-.3-4.3-1.5-6.2z"/>' +
  '</svg>';
export const DND_SIZES = {
  tiny:       { label: 'Miúdo (0,75m)',  baseCells: 0.5, cellsW: 0.55, cellsH: 1.0 },
  small:      { label: 'Pequeno (1,5m)', baseCells: 1.0, cellsW: 0.85, cellsH: 1.45 },
  medium:     { label: 'Médio (1,5m)',   baseCells: 1.0, cellsW: 1.0,  cellsH: 2.0 },
  large:      { label: 'Grande (3m)',    baseCells: 2.0, cellsW: 2.0,  cellsH: 2.7 },
  huge:       { label: 'Enorme (4,5m)',  baseCells: 3.0, cellsW: 3.0,  cellsH: 3.6 },
  gargantuan: { label: 'Imenso (6m+)',   baseCells: 4.0, cellsW: 4.0,  cellsH: 4.6 }
};

export const ROLE_TAG_LABELS = {
  enemy: 'Inimigo',
  npc: 'NPC / Aliado',
  player: 'Jogador'
};

const spriteCache = new Map();
window.addEventListener('vtt:media-arrived', (e) => {
  if (e.detail?.id) spriteCache.delete(e.detail.id);
});
const leaderMotion = new Map(); // pinId -> { ux, uy }

function deepCloneSafe(obj, fallback) {
  if (!obj) return fallback;
  try {
    return JSON.parse(JSON.stringify(obj));
  } catch {
    return fallback;
  }
}

function getCachedSprite(imageId, onReady) {
  if (!imageId) return null;
  const entry = spriteCache.get(imageId);
  if (entry) return entry.status === 'ready' ? entry.img : null;

  spriteCache.set(imageId, { status: 'loading', img: null });
  getMediaRecord(imageId)
    .then((rec) => {
      if (!rec?.blob) return spriteCache.set(imageId, { status: 'error', img: null });
      const url = URL.createObjectURL(rec.blob);
      const img = new Image();
      img.onload = () => {
        spriteCache.set(imageId, { status: 'ready', img });
        if (onReady) onReady();
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        spriteCache.set(imageId, { status: 'error', img: null });
      };
      img.src = url;
    })
    .catch(() => spriteCache.set(imageId, { status: 'error', img: null }));
  return null;
}

export function getNpcDimensions(pin, grid) {
  const cell = Math.max(24, grid?.size || 70);
  const spec = DND_SIZES[pin.sizeKey] || DND_SIZES.medium;
  const gridType = grid?.type || 'square-flat';
  const isIso = gridType === 'square-iso' || gridType === 'hex-iso';
  const isHex = gridType === 'hex-flat' || gridType === 'hex-iso';

  const cellRadiusFactor = isHex ? 0.433 : 0.48;
  const baseRx = cell * spec.baseCells * cellRadiusFactor;
  const baseRy = isIso ? baseRx * 0.5 : baseRx;

  return {
    w: cell * spec.cellsW,
    h: cell * spec.cellsH,
    baseRx,
    baseRy,
    cell
  };
}

export function updatePinFacing(pin, dx, dy) {
  const dist = Math.hypot(dx, dy);
  if (dist < 1.2) return;
  if (Math.abs(dx) >= Math.abs(dy)) {
    pin.facing = dx >= 0 ? 'right' : 'left';
  } else {
    pin.facing = dy >= 0 ? 'front' : 'back';
  }
  if (pin.type === 'player' || pin.roleTag === 'player') {
    leaderMotion.set(pin.id, { ux: dx / dist, uy: dy / dist });
  }
}

export function hasActiveFollowers(scene) {
  return Boolean(scene?.pins?.some((p) => p.type === 'npc' && p.recruited));
}

/**
 * Faz aliados recrutados seguirem suavemente atrás do pin de Jogador.
 */
export function updateNpcFollowers(scene, dtSec) {
  if (!scene?.pins?.length) return false;
  const players = scene.pins.filter((p) => p.type === 'player' || (p.type === 'npc' && p.roleTag === 'player'));
  const followers = scene.pins.filter((p) => p.type === 'npc' && p.recruited && p.roleTag !== 'player');
  if (!players.length || !followers.length) return false;

  const leader =
    players.find((p) => p.id === state.lastMovedPlayerId) || players[0];
  const dir = leaderMotion.get(leader.id) || { ux: 1, uy: 0 };
  const cell = Math.max(30, scene.grid?.size || 70);
  const alpha = 1 - Math.exp(-9 * Math.min(0.08, Math.max(0.008, dtSec)));

  let movedAny = false;
  let anchorX = leader.x;
  let anchorY = leader.y;

  followers.forEach((ally, idx) => {
    const spacing = cell * (idx === 0 ? 1.15 : 1.0);
    const targetX = Math.max(20, Math.min(scene.width - 20, anchorX - dir.ux * spacing));
    const targetY = Math.max(20, Math.min(scene.height - 20, anchorY - dir.uy * spacing));

    const dx = targetX - ally.x;
    const dy = targetY - ally.y;
    const dist = Math.hypot(dx, dy);

    if (dist > 1.5) {
      const stepX = dx * alpha;
      const stepY = dy * alpha;
      ally.x += stepX;
      ally.y += stepY;
      updatePinFacing(ally, stepX, stepY);
      movedAny = true;
    }

    anchorX = ally.x;
    anchorY = ally.y;
  });

  return movedAny;
}

export function hitTestNpcPin(worldX, worldY, scene) {
  const pins = (scene?.pins || []).filter((p) => p.type === 'npc' || p.type === 'player');
  for (let i = pins.length - 1; i >= 0; i--) {
    const pin = pins[i];
    if (isPinHiddenForRole(pin, state.role)) continue;
    const { w, h, baseRx, baseRy } = getNpcDimensions(pin, scene.grid);
    const halfW = Math.max(w / 2, baseRx);
    const padX = Math.max(8, halfW * 0.12);
    const left = pin.x - halfW - padX;
    const right = pin.x + halfW + padX;
    const top = Math.min(pin.y - h, pin.y - baseRy) - 10;
    const bottom = pin.y + baseRy + 8;

    if (worldX >= left && worldX <= right && worldY >= top && worldY <= bottom) {
      return pin;
    }
  }
  return null;
}

function resolveSpriteForFacing(pin, onReady) {
  const sp = pin.sprites || {};
  const facing = pin.facing || 'front';

  if (sp[facing]) {
    return { img: getCachedSprite(sp[facing], onReady), flipX: false };
  }
  if (facing === 'left' && sp.right) {
    return { img: getCachedSprite(sp.right, onReady), flipX: true };
  }
  if (facing === 'right' && sp.left) {
    return { img: getCachedSprite(sp.left, onReady), flipX: true };
  }
  const fallbackId = sp.front || sp.right || sp.left || sp.back || null;
  return { img: fallbackId ? getCachedSprite(fallbackId, onReady) : null, flipX: false };
}

function getDisplayCombatPos(scene, pin, role) {
  if (!scene || !pin || !Array.isArray(state.combat?.order)) return 0;
  let visibleRank = 0;
  for (const entry of state.combat.order) {
    if (entry.sceneId !== scene.id) continue;
    const p = (scene.pins || []).find((x) => x.id === entry.pinId);
    if (!p) continue;
    if (role !== 'gm' && isPinHiddenForRole(p, role)) continue;
    visibleRank += 1;
    if (p.id === pin.id) return visibleRank;
  }
  return 0;
}

export function drawNpcPins(ctx, scene, _zoom, role, onImageReady) {
  const pins = (scene?.pins || []).filter((p) => p.type === 'npc' || p.type === 'player');
  if (!pins.length) return;

  const sorted = [...pins].sort((a, b) => a.y - b.y);

  for (const pin of sorted) {
    if (isPinHiddenForRole(pin, role)) continue;
    const { w, h, baseRx, baseRy, cell } = getNpcDimensions(pin, scene.grid);
    const color = pin.color || '#ef4444';
    const canSeeDetails = role === 'gm' || isOwnPlayerPin(pin);
    const isSelected = canSeeDetails && state.selectedPinId === pin.id;
    const combatPos = getPinCombatIndex(scene.id, pin.id);
    const isCurrentTurn =
      combatPos > 0 && state.combat.turnIndex === combatPos - 1;
    const isHiddenGM = role === 'gm' && canPinBeHidden(pin) && Boolean(pin.hidden);

    ctx.save();
    if (isHiddenGM) ctx.globalAlpha = 0.42;

    // 1. Base circular no piso
    ctx.beginPath();
    ctx.ellipse(pin.x, pin.y, baseRx, baseRy, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(8, 12, 20, 0.34)';
    ctx.fill();

    ctx.save();
    ctx.globalAlpha = isSelected || isCurrentTurn ? 0.26 : 0.14;
    ctx.fillStyle = isCurrentTurn ? '#facc15' : color;
    ctx.fill();
    ctx.restore();

    ctx.lineWidth = Math.max(1.4, cell * (isSelected || isCurrentTurn ? 0.044 : 0.03));
    ctx.strokeStyle = isCurrentTurn ? '#facc15' : color;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(pin.x, pin.y, baseRx * 0.84, baseRy * 0.84, 0, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(0.8, cell * 0.015);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
    ctx.stroke();

    // 2. Sprite direcional OU medalhão exclusivo de RPG
    const { img, flipX } = resolveSpriteForFacing(pin, onImageReady);
    let visualTopY = pin.y - baseRy;

    if (img) {
      const ratio = img.width / img.height;
      let drawH = h;
      let drawW = drawH * ratio;
      if (drawW > w * 1.35) {
        drawW = w * 1.35;
        drawH = drawW / ratio;
      }

      ctx.save();
      ctx.translate(pin.x, pin.y);
      if (flipX) ctx.scale(-1, 1);
      ctx.drawImage(img, -drawW / 2, -drawH, drawW, drawH);
      ctx.restore();
      visualTopY = Math.min(pin.y - drawH, pin.y - baseRy);
    } else {
      const medR = Math.min(baseRx * 0.86, h * 0.44);
      const medY = pin.y - medR * 1.02;
      drawPinIconMedallion(ctx, {
        x: pin.x,
        y: medY,
        radius: medR,
        color: isCurrentTurn ? '#facc15' : color,
        iconId: pin.iconId || getDefaultIconForPin(pin),
        glow: isSelected || isCurrentTurn,
        onReady: onImageReady
      });
      visualTopY = Math.min(medY - medR, pin.y - baseRy);
    }

    // 3. Barra de vida
    const maxHp = Math.max(1, Number(pin.maxHp) || 1);
    const curHp = Math.max(0, Math.min(maxHp, Number(pin.hp) ?? maxHp));
    const rawRatio = curHp / maxHp;
    const visualRatio = Math.max(0.1, rawRatio);

    const barW = Math.max(cell * 0.72, Math.min(Math.max(w, baseRx * 2) * 1.02, cell * 2.4));
    const barH = cell * 0.16;
    const barX = pin.x - barW / 2;
    const barY = visualTopY - barH - cell * 0.1;

    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, barH, barH / 2);
    ctx.fillStyle = 'rgba(8, 10, 14, 0.86)';
    ctx.fill();

    let barColor = '#22c55e';
    if (curHp === 0) barColor = '#991b1b';
    else if (rawRatio <= 0.3) barColor = '#ef4444';
    else if (rawRatio <= 0.6) barColor = '#eab308';

    const inset = Math.max(0.8, barH * 0.1);
    ctx.beginPath();
    ctx.roundRect(barX + inset, barY + inset, (barW - inset * 2) * visualRatio, barH - inset * 2, (barH - inset * 2) / 2);
    ctx.fillStyle = barColor;
    ctx.fill();

    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, barH, barH / 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = Math.max(0.8, cell * 0.016);
    ctx.stroke();

    if (canSeeDetails) {
      const hpFont = barH * 0.76;
      ctx.font = '700 ' + hpFont + 'px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(curHp + '/' + maxHp, pin.x, barY + barH / 2 + hpFont * 0.04);
    }

        const displayCombatPos = combatPos > 0 ? getDisplayCombatPos(scene, pin, role) : 0;
    if (displayCombatPos > 0) {
      const br = cell * 0.15;
      const bx = barX + barW + br * 0.85;
      const by = barY + barH / 2;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fillStyle = isCurrentTurn ? '#d4a64f' : '#1e293b';
      ctx.fill();
      ctx.strokeStyle = isCurrentTurn ? '#fef08a' : '#f8fafc';
      ctx.lineWidth = Math.max(0.9, cell * 0.02);
      ctx.stroke();

      ctx.font = '800 ' + (br * 0.92) + 'px Inter, sans-serif';
      ctx.fillStyle = isCurrentTurn ? '#09090b' : '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('#' + displayCombatPos, bx, by + br * 0.04);
    }
        // 3.5. Estrela dourada em cima do token que está na vez do turno
    if (isCurrentTurn) {
      const starR = Math.max(8, cell * 0.22);
      const starInner = starR * 0.44;
      const sx = pin.x;
      const sy = barY - starR - cell * 0.12;

      ctx.save();
      ctx.shadowColor = 'rgba(250, 204, 21, 0.9)';
      ctx.shadowBlur = Math.max(8, cell * 0.2);
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const ang = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 === 0 ? starR : starInner;
        const pxStar = sx + Math.cos(ang) * r;
        const pyStar = sy + Math.sin(ang) * r;
        if (i === 0) ctx.moveTo(pxStar, pyStar);
        else ctx.lineTo(pxStar, pyStar);
      }
      ctx.closePath();
      ctx.fillStyle = '#facc15';
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = Math.max(1.2, cell * 0.025);
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.restore();
    }

        // 3.6. Retícula visual de Mira no token alvo
    const pinTargets = getTargetsOnPin(scene.id, pin.id);
    if (pinTargets.length > 0) {
      const tCol = pinTargets[0].color || '#ef4444';
      const retRx = baseRx * 1.24;
      const retRy = baseRy * 1.24;
      const tick = Math.max(5, cell * 0.16);

      ctx.save();
      ctx.shadowColor = tCol;
      ctx.shadowBlur = Math.max(6, cell * 0.16);
      ctx.strokeStyle = tCol;
      ctx.lineWidth = Math.max(1.8, cell * 0.036);

      ctx.beginPath();
      ctx.setLineDash([cell * 0.12, cell * 0.08]);
      ctx.ellipse(pin.x, pin.y, retRx, retRy, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(pin.x - retRx - tick * 0.4, pin.y);
      ctx.lineTo(pin.x - retRx + tick * 0.7, pin.y);
      ctx.moveTo(pin.x + retRx - tick * 0.7, pin.y);
      ctx.lineTo(pin.x + retRx + tick * 0.4, pin.y);
      ctx.moveTo(pin.x, pin.y - retRy - tick * 0.4);
      ctx.lineTo(pin.x, pin.y - retRy + tick * 0.7);
      ctx.moveTo(pin.x, pin.y + retRy - tick * 0.7);
      ctx.lineTo(pin.x, pin.y + retRy + tick * 0.4);
      ctx.stroke();

      // Etiqueta discreta "ALVO" acima/à esquerda da barra de vida
      const tagFs = Math.max(8, cell * 0.13);
      ctx.font = '800 ' + tagFs + 'px Inter, system-ui, sans-serif';
      const tTxt = pinTargets.length > 1 ? 'ALVO ×' + pinTargets.length : 'ALVO';
      const tW = ctx.measureText(tTxt).width + tagFs * 1.1;
      const tH = tagFs * 1.5;
      const tX = barX - tW - cell * 0.08;
      const tY = barY + (barH - tH) / 2;

      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.roundRect(tX, tY, tW, tH, tH / 2);
      ctx.fillStyle = 'rgba(15, 18, 26, 0.92)';
      ctx.fill();
      ctx.strokeStyle = tCol;
      ctx.lineWidth = Math.max(1, cell * 0.02);
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tTxt, tX + tW / 2, tY + tH / 2 + tagFs * 0.04);
      ctx.restore();
    }

    // 4. Nome abaixo da base
    const displayName = (pin.recruited ? '★ ' : '') + (pin.name || 'Criatura');
    const fs = cell * 0.17;
    ctx.font = '600 ' + fs + 'px Inter, system-ui, sans-serif';
    const tw = ctx.measureText(displayName).width;
    const pw = tw + fs * 1.25;
    const ph = fs * 1.6;
    const px = pin.x - pw / 2;
    const py = pin.y + baseRy + cell * 0.08;

    ctx.beginPath();
    ctx.roundRect(px, py, pw, ph, ph / 2);
    ctx.fillStyle = 'rgba(10, 12, 18, 0.86)';
    ctx.fill();
    ctx.strokeStyle = pin.recruited ? '#34d399' : color;
    ctx.lineWidth = Math.max(0.8, cell * 0.018);
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(displayName, pin.x, py + ph / 2 + fs * 0.04);

    if (isHiddenGM) {
      ctx.save();
      ctx.globalAlpha = 0.92;
      ctx.setLineDash([cell * 0.09, cell * 0.06]);
      ctx.beginPath();
      ctx.ellipse(pin.x, pin.y, baseRx * 1.12, baseRy * 1.12, 0, 0, Math.PI * 2);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = Math.max(1.2, cell * 0.028);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }
}

export function rollDiceFormula(formula) {
  const clean = (formula || '').replace(/\s+/g, '').toLowerCase();
  if (!clean) return null;

  const tokens = clean.match(/[+-]?[^+-]+/g);
  if (!tokens) return null;

  let total = 0;
  const parts = [];

  for (const tok of tokens) {
    const sign = tok.startsWith('-') ? -1 : 1;
    const body = tok.replace(/^[+-]/, '');
    const diceMatch = body.match(/^(\d*)d(\d+)$/);

    if (diceMatch) {
      const count = Math.min(50, Math.max(1, Number(diceMatch[1]) || 1));
      const sides = Math.min(1000, Math.max(2, Number(diceMatch[2])));
      const rolls = [];
      let sub = 0;
      for (let i = 0; i < count; i++) {
        const r = 1 + Math.floor(Math.random() * sides);
        rolls.push(r);
        sub += r;
      }
      total += sign * sub;
      parts.push((sign < 0 ? '-' : '') + '[' + rolls.join('+') + ']');
    } else if (/^\d+$/.test(body)) {
      const val = Number(body);
      total += sign * val;
      parts.push((sign < 0 ? '-' : '+') + val);
    }
  }

  return { total, detail: parts.join(' ') };
}

export function triggerMacroRoll(pinName, macro) {
  const atk = rollDiceFormula(macro.formula);
  const dmg = macro.damage ? rollDiceFormula(macro.damage) : null;

  if (!atk && !dmg) {
    showToast(pinName + ' usou ' + macro.name + '.');
    return;
  }

  const pieces = [];
  if (atk) pieces.push('Rolagem: ' + atk.total + ' (' + atk.detail + ')');
  if (dmg) pieces.push('Dano/Efeito: ' + dmg.total + ' (' + dmg.detail + ')');
  const msg = pinName + ' • ' + macro.name + ' → ' + pieces.join(' | ');
  window.dispatchEvent(
    new CustomEvent('vtt:legacy-roll', {
      detail: { speaker: pinName, label: macro.name, detailText: pieces.join(' | '), text: msg }
    })
  );
}

/**
 * Posiciona e atualiza a barra flutuante do Mestre em cima do pin selecionado.
 */
export function syncGmPinFloatBar(board) {
  ensureQuickMenuBound(board);
  const bar = document.getElementById('gm-pin-float-bar');
  if (!bar) return;

  const scene = getActiveScene();
  const isGM = state.role === 'gm';
  const rawPin =
    state.selectedPinId && scene
      ? (scene.pins || []).find((p) => p.id === state.selectedPinId)
      : null;

      const isPlayerTargetableNpc =
    !isGM &&
    rawPin &&
    (rawPin.type === 'npc' || rawPin.type === 'player') &&
    !isOwnPlayerPin(rawPin);
  const pin = isGM ? rawPin : isOwnPlayerPin(rawPin) || isPlayerTargetableNpc ? rawPin : null;
  if (!pin) {
    bar.classList.add('hidden');
    bar.dataset.pinId = '';
    return;
  }

  const cell = Math.max(24, scene.grid?.size || 70);
  const isCharacterPin = pin.type === 'npc' || pin.type === 'player';
  let topWorldY;
  if (isCharacterPin) {
    const { h, baseRx, baseRy } = getNpcDimensions(pin, scene.grid);
    const hasSprite = Boolean(pin.sprites && Object.values(pin.sprites).some(Boolean));
    const figTop = hasSprite
      ? Math.min(pin.y - h, pin.y - baseRy)
      : Math.min(pin.y - Math.min(baseRx * 0.86, h * 0.44) * 2.02, pin.y - baseRy);
    topWorldY = figTop - cell * 0.34;
  } else if (pin.type === 'document') {
    topWorldY = pin.y - cell * 0.34;
  } else {
    topWorldY = pin.y - cell * 0.48;
  }

  const topScreen = board.worldToScreen(pin.x, topWorldY);
  const hideable = isGM && canPinBeHidden(pin);
  const isHidden = hideable && Boolean(pin.hidden);
    const combatPos = isCharacterPin && (isGM || isOwnPlayerPin(pin)) ? getPinCombatIndex(scene.id, pin.id) : 0;
  const isTurn = combatPos > 0 && state.combat.turnIndex === combatPos - 1;
  const myTarget = getCombatTarget();
  const isTargetedByMe = Boolean(
    myTarget && myTarget.sceneId === scene.id && myTarget.targetPinId === pin.id
  );
    const macros = isCharacterPin && !isPlayerTargetableNpc && Array.isArray(pin.macros) ? pin.macros : [];
  const macrosSig = macros.map((m) => m.name + '|' + m.formula + '|' + m.damage).join(';');
    const eqHands = pin.equipment || {};
  const handItemIds = new Set([eqHands.rightHand, eqHands.leftHand].filter(Boolean));
  const lightItems =
    isCharacterPin && !isPlayerTargetableNpc && Array.isArray(pin.bag?.items)
      ? pin.bag.items.filter((it) => handItemIds.has(it.id) && Boolean(getItemLightConfig(it)))
      : [];
  const litLightItems = lightItems.filter((it) => Boolean(it.lit));
  const hasLitCone = litLightItems.some((it) => getItemLightConfig(it)?.shape === 'cone');
    const activeSpellLight = isCharacterPin && !isPlayerTargetableNpc && pin.spellLight ? pin.spellLight : null;
  const lightSig =
    lightItems.map((it) => it.id).join(',') + ':' +
    litLightItems.map((it) => it.id + (it.hooded ? 'h' : '')).join(',') + ':' +
    (pin.lightAngle ?? '') + ':' +
    (activeSpellLight ? activeSpellLight.spellId || activeSpellLight.name : '');

  const sig =
    state.role + '|' + (pin.type || 'local') + '|' + (pin.roleTag || '') + '|' +
    (isPlayerTargetableNpc ? 'npc-min' : pin.hp + '/' + pin.maxHp + '/' + pin.ac) + '|' +
    combatPos + '|' + isTurn + '|' + isTargetedByMe + '|' +
    isHidden + '|' + Boolean(pin.isOpen) + '|' + lightSig + '|' + macrosSig;

  if (bar.dataset.pinId !== pin.id || bar.dataset.sig !== sig) {
    bar.dataset.pinId = pin.id;
    bar.dataset.sig = sig;

    const hideBtnHtml = hideable
      ? '<button type="button" class="float-pill ' + (isHidden ? 'float-hidden-on' : '') + '" id="fp-hide-btn" title="' +
          (isHidden ? 'Oculto dos jogadores (clique para mostrar)' : 'Visível para jogadores (clique para ocultar)') + '">' +
          (isHidden ? getUiIcon('eye', 14) + '<span>Mostrar</span>' : getUiIcon('eyeOff', 14) + '<span>Ocultar</span>') +
        '</button>'
      : '';

    const macrosBtnHtml =
      macros.length > 0
        ? '<button type="button" class="float-pill" id="fp-macros-btn" title="Rolar Macros / Ataques">' +
            getUiIcon('d20', 14) + '<span>Macros (' + macros.length + ')</span>' +
          '</button>'
        : '';

            if (isPlayerTargetableNpc) {
      // Visão Jogador clicando em outro Personagem / Aliado / Inimigo: Mirar (para ataques ou curas)
      const isOtherPlayer = pin.type === 'player' || pin.roleTag === 'player';
      bar.innerHTML =
        '<button type="button" class="float-pill ' + (isTargetedByMe ? 'float-target-on' : '') + '" id="fp-target-btn" title="' +
          (isTargetedByMe ? 'Remover mira deste alvo' : 'Marcar como alvo de ataques, magias ou curas') + '">' +
          TARGET_ICON_SVG + '<span>' + (isTargetedByMe ? 'Tirar Mira' : 'Mirar') + '</span>' +
        '</button>' +
        (!isOtherPlayer
          ? '<button type="button" class="float-pill" id="fp-open-btn" title="Ver descrição / recrutar">' +
              getUiIcon('open', 14) + '<span>Ver</span>' +
            '</button>'
          : '') +
        '<button type="button" class="float-btn" id="fp-close-bar-btn" title="Fechar barra">' +
          getUiIcon('close', 13) +
        '</button>';

      bar.querySelector('#fp-target-btn').onclick = (e) => {
        e.stopPropagation();
        const res = toggleCombatTarget(scene.id, pin.id, getMyTargetMeta());
        showToast(res ? 'Alvo marcado: ' + (pin.name || 'Alvo') : 'Mira removida.');
        board.requestRender();
      };
      bar.querySelector('#fp-close-bar-btn').onclick = (e) => {
        e.stopPropagation();
        setSelectedPin(null);
        board.requestRender();
      };
    } else if (isCharacterPin) {
      const targetBtnHtml =
        '<button type="button" class="float-pill ' + (isTargetedByMe ? 'float-target-on' : '') + '" id="fp-target-btn" title="' +
          (isTargetedByMe ? 'Remover mira deste alvo' : 'Marcar como alvo de ataques, magias ou curas') + '">' +
          TARGET_ICON_SVG + '<span>' + (isTargetedByMe ? 'Mirado' : 'Mirar') + '</span>' +
        '</button>';

                        const spellLightBtnHtml = activeSpellLight
        ? '<button type="button" class="float-pill float-light-on" id="fp-spell-light-off" title="Dissipar / apagar luz mágica (' + (activeSpellLight.name || 'Luz') + ')">' +
            '<span>☀ ' + (activeSpellLight.name || 'Luz') + '</span>' +
          '</button>'
        : '';

      const lightBtnHtml =
        spellLightBtnHtml +
        (lightItems.length > 0
          ? '<button type="button" class="float-pill ' + (litLightItems.length > 0 ? 'float-light-on' : '') + '" id="fp-light-btn" title="' +
              (litLightItems.length > 0 ? 'Apagar fonte de luz na mão' : 'Acender ' + lightItems[0].name + ' na mão') + '">' +
              FLOAT_FLAME_SVG + '<span>' + (litLightItems.length > 0 ? 'Acesa' : 'Luz') + '</span>' +
            '</button>' +
            (hasLitCone
              ? '<button type="button" class="float-btn" id="fp-light-rot-btn" title="Girar feixe da lanterna em 45°">↻</button>'
              : '') +
            '<button type="button" class="float-pill" id="fp-light-drop-btn" title="Soltar no chão do cenário (mantém iluminando ao redor)"><span>Soltar</span></button>'
          : '');
      const displayCombatPos = combatPos > 0 ? getDisplayCombatPos(scene, pin, state.role) : 0;
      const combatLabel = displayCombatPos > 0 ? '#' + displayCombatPos : 'Combate';
      const combatBtnHtml =
        '<button type="button" class="float-pill ' + (combatPos > 0 ? 'float-combat-on' : '') + '" id="fp-combat-btn" title="' +
          (combatPos > 0 ? 'Em combate (clique para sair)' : 'Rolar iniciativa e entrar no combate') + '">' +
          getUiIcon('swords', 14) + '<span>' + combatLabel + '</span>' +
        '</button>';

        const rightControlsHtml = isGM
        ? '<button type="button" class="float-btn" id="fp-open-btn" title="Abrir perfil / sprites / editar">' +
            getUiIcon('settings', 14) +
          '</button>'
        : '<button type="button" class="float-btn" id="fp-close-bar-btn" title="Fechar barra">' +
            getUiIcon('close', 13) +
          '</button>';
      bar.innerHTML =
        '<div id="fp-macros-tray" class="fp-macros-tray glass hidden"></div>' +
        '<div class="float-group">' +
          '<button type="button" class="float-btn" id="fp-hp-minus" title="Tirar 1 de vida">' + getUiIcon('minus', 13) + '</button>' +
          '<button type="button" class="float-pill float-hp" id="fp-hp-custom" title="Clique para somar/subtrair vida">' +
            getUiIcon('heart', 14) + '<span>' + pin.hp + '/' + pin.maxHp + '</span>' +
          '</button>' +
          '<button type="button" class="float-btn" id="fp-hp-plus" title="Acrescentar 1 de vida">' + getUiIcon('plus', 13) + '</button>' +
        '</div>' +
        '<button type="button" class="float-pill float-ac" id="fp-ac-btn" title="Alterar CA">' +
          getUiIcon('shield', 14) + '<span>' + pin.ac + '</span>' +
        '</button>' +
        lightBtnHtml +
        macrosBtnHtml +
        targetBtnHtml +
        combatBtnHtml +
        hideBtnHtml +
        rightControlsHtml;

      const targetBtn = bar.querySelector('#fp-target-btn');
      if (targetBtn) {
        targetBtn.onclick = (e) => {
          e.stopPropagation();
          const res = toggleCombatTarget(scene.id, pin.id, getMyTargetMeta());
          showToast(res ? 'Alvo marcado: ' + (pin.name || 'Personagem') : 'Mira removida.');
          board.requestRender();
        };
      }
      const emitStatsSync = () => {
        const latest = getSceneById(scene.id)?.pins?.find((p) => p.id === pin.id) || pin;
        window.dispatchEvent(
          new CustomEvent('vtt:pin-stats-changed', {
            detail: {
              sceneId: scene.id,
              pinId: latest.id,
              hp: latest.hp,
              maxHp: latest.maxHp,
              ac: latest.ac
            }
          })
        );
        board.requestRender();
      };

      bar.querySelector('#fp-hp-minus').onclick = (e) => {
        e.stopPropagation();
        adjustPinHp(scene.id, pin.id, -1);
        emitStatsSync();
      };
      bar.querySelector('#fp-hp-plus').onclick = (e) => {
        e.stopPropagation();
        adjustPinHp(scene.id, pin.id, 1);
        emitStatsSync();
      };
      bar.querySelector('#fp-hp-custom').onclick = async (e) => {
        e.stopPropagation();
        const val = await showModalPrompt({
          title: 'Ajustar Vida — ' + pin.name,
          message: 'Digite -5 para tirar vida, +5 para curar ou um número exato (ex: 18):',
          defaultValue: '-5',
          confirmText: 'Aplicar'
        });
        if (!val || !val.trim()) return;
        const txt = val.trim();
        if (/^[+-]\d+$/.test(txt)) {
          adjustPinHp(scene.id, pin.id, Number(txt));
          emitStatsSync();
        } else if (/^\d+$/.test(txt)) {
          updatePin(scene.id, pin.id, { hp: Math.max(0, Math.min(pin.maxHp, Number(txt))) });
          emitStatsSync();
        }
      };
      bar.querySelector('#fp-ac-btn').onclick = async (e) => {
        e.stopPropagation();
        const val = await showModalPrompt({
          title: 'Classe de Armadura (CA) — ' + pin.name,
          defaultValue: String(pin.ac ?? 12),
          confirmText: 'Atualizar'
        });
        if (val && /^\d+$/.test(val.trim())) {
          updatePin(scene.id, pin.id, { ac: Number(val.trim()) });
          emitStatsSync();
        }
      };

           const fpSpellLightOff = bar.querySelector('#fp-spell-light-off');
      if (fpSpellLightOff) {
        fpSpellLightOff.onclick = (e) => {
          e.stopPropagation();
          const spName = pin.spellLight?.name || 'Luz mágica';
          updatePin(scene.id, pin.id, { spellLight: null });
          showToast(spName + ' dissipada.');
          board.requestRender();
        };
      }

      const fpLightBtn = bar.querySelector('#fp-light-btn');
      if (fpLightBtn) {
        fpLightBtn.onclick = (e) => {
          e.stopPropagation();
          if (litLightItems.length > 0) {
            litLightItems.forEach((it) => { it.lit = false; });
            updatePin(scene.id, pin.id, { bag: pin.bag, equipment: pin.equipment });
            showToast('Fonte de luz apagada.');
          } else {
            const candidate = lightItems[0];
            if (!candidate) return;
            candidate.lit = true;
            updatePin(scene.id, pin.id, { bag: pin.bag, equipment: pin.equipment });
            showToast('"' + candidate.name + '" acesa (' + formatLightLabel(getItemLightConfig(candidate)) + ')!');
          }
          window.dispatchEvent(new CustomEvent('vtt:bag-updated', { detail: { sceneId: scene.id, pinId: pin.id } }));
          board.requestRender();
        };
      }

      const fpLightRotBtn = bar.querySelector('#fp-light-rot-btn');
      if (fpLightRotBtn) {
        fpLightRotBtn.onclick = (e) => {
          e.stopPropagation();
          const facingDeg = { right: 0, front: 90, left: 180, back: 270 };
          const cur = Number.isFinite(Number(pin.lightAngle))
            ? Number(pin.lightAngle)
            : (facingDeg[pin.facing] ?? 90);
          const next = (cur + 45) % 360;
          updatePin(scene.id, pin.id, { lightAngle: next });
          board.requestRender();
        };
      }

      const fpLightDropBtn = bar.querySelector('#fp-light-drop-btn');
      if (fpLightDropBtn) {
        fpLightDropBtn.onclick = (e) => {
          e.stopPropagation();
          const candidate = litLightItems[0] || lightItems[0];
          if (!candidate) return;
          dropLightItemToScene({ pin, sceneId: scene.id, item: candidate, board });
        };
      }

      const combatBtn = bar.querySelector('#fp-combat-btn');
      if (combatBtn) {
        combatBtn.onclick = (e) => {
          e.stopPropagation();
          togglePinInCombatWithInitiative(scene.id, pin, board);
        };
      }

      const macBtn = bar.querySelector('#fp-macros-btn');
      const macTray = bar.querySelector('#fp-macros-tray');
      if (macBtn && macTray && macros.length > 0) {
        macros.forEach((m) => {
          const item = document.createElement('button');
          item.type = 'button';
          item.className = 'fp-macro-item';
          item.innerHTML = getUiIcon('d20', 13) + '<strong></strong><span></span>';
          item.querySelector('strong').textContent = m.name;
          item.querySelector('span').textContent = [m.formula, m.damage].filter(Boolean).join(' • ');
          item.onclick = (ev) => {
            ev.stopPropagation();
            rollMacroToChat(pin.name, m, { color: pin.color });
            macTray.classList.add('hidden');
            macBtn.classList.remove('float-combat-on');
          };
          macTray.appendChild(item);
        });

        macBtn.onclick = (e) => {
          e.stopPropagation();
          const isOpen = !macTray.classList.toggle('hidden');
          macBtn.classList.toggle('float-combat-on', isOpen);
        };
      }

      const closeBarBtn = bar.querySelector('#fp-close-bar-btn');
      if (closeBarBtn) {
        closeBarBtn.onclick = (e) => {
          e.stopPropagation();
          setSelectedPin(null);
          board.requestRender();
        };
      }

      const npcSheetBtn = bar.querySelector('#fp-npc-sheet-btn');
      if (npcSheetBtn) {
        npcSheetBtn.onclick = (e) => {
          e.stopPropagation();
          window.dispatchEvent(new CustomEvent('vtt:open-npc-sheet', { detail: { pin, sceneId: scene.id } }));
        };
      }
    } else if (!pin.type || pin.type === 'local') {
      bar.innerHTML =
        hideBtnHtml +
        '<button type="button" class="float-pill ' + (pin.isOpen ? 'float-combat-on' : '') + '" id="fp-local-open-toggle" title="Liberar ou fechar entrada dos jogadores">' +
          (pin.isOpen ? getUiIcon('unlock', 14) + '<span>Liberado</span>' : getUiIcon('lock', 14) + '<span>Fechado</span>') +
        '</button>' +
        '<button type="button" class="float-pill" id="fp-open-btn" title="Abrir / Editar Pin Local">' + getUiIcon('open', 14) + '<span>Abrir</span></button>';

      bar.querySelector('#fp-local-open-toggle').onclick = (e) => {
        e.stopPropagation();
        const nextOpen = !pin.isOpen;
        updatePin(scene.id, pin.id, { isOpen: nextOpen });
        showToast(nextOpen ? '"' + pin.name + '" liberado para jogadores!' : '"' + pin.name + '" fechado para jogadores.');
      };
    } else {
      bar.innerHTML =
        hideBtnHtml +
        '<button type="button" class="float-pill" id="fp-open-btn" title="Abrir / Editar Pin">' + getUiIcon('open', 14) + '<span>Abrir</span></button>';
    }

    const hideBtn = bar.querySelector('#fp-hide-btn');
    if (hideBtn) {
      hideBtn.onclick = (e) => {
        e.stopPropagation();
        const nowHidden = togglePinHidden(scene.id, pin.id);
        showToast(nowHidden ? '"' + pin.name + '" oculto dos jogadores.' : '"' + pin.name + '" agora está visível.');
        board.requestRender();
      };
    }

    const openBtn = bar.querySelector('#fp-open-btn');
    if (openBtn) {
      openBtn.onclick = (e) => {
        e.stopPropagation();
        if (pin.type === 'npc' && pin.roleTag !== 'player') {
          openNpcViewer({ pin, sceneId: scene.id, board });
        } else {
          window.dispatchEvent(new CustomEvent('vtt:open-pin', { detail: { pin, sceneId: scene.id } }));
        }
      };
    }
  }

  bar.classList.remove('hidden');
  const menuScale = Math.max(0.55, Math.min(1.35, board.camera.zoom));
  const halfScaledW = ((bar.offsetWidth || 220) * menuScale) / 2;
  const clampedX = Math.max(halfScaledW + 10, Math.min(board.viewW - halfScaledW - 10, topScreen.x));
  const clampedY = Math.max(76, Math.min(board.viewH - 54, topScreen.y - 6 * menuScale));
  bar.style.left = Math.round(clampedX) + 'px';
  bar.style.top = Math.round(clampedY) + 'px';
  bar.style.transform = 'translate(-50%, -100%) scale(' + menuScale.toFixed(3) + ')';
}

async function getSpritePreviewUrl(id) {
  if (!id) return null;
  const rec = await getMediaRecord(id);
  return rec?.blob ? URL.createObjectURL(rec.blob) : null;
}

/**
 * Modal de Visualização / Interação do Pin NPC.
 * Para o Mestre, já traz as subabas: Resumo | Ficha 5e | Inventário (Corpo Humano + Catálogo).
 */
export async function openNpcViewer({ pin, sceneId, board, initialTab = 'overview' }) {
  const root = acquireFloatingPopupRoot();
  const isGM = state.role === 'gm';
  const mainSpriteId = pin.dialogueImageId || pin.sprites?.front || pin.sprites?.right || pin.sprites?.left || pin.sprites?.back;
  const avatarUrl = await getSpritePreviewUrl(mainSpriteId);
  const sizeLabel = DND_SIZES[pin.sizeKey]?.label || 'Médio (1,5m)';
  const combatPos = getPinCombatIndex(sceneId, pin.id);
  const macros = Array.isArray(pin.macros) ? pin.macros : [];
  const pinColor = pin.color || '#ef4444';
  const activeTab = isGM ? initialTab : 'overview';
  let npcSecretRoll = isGM;

  const tabsHtml = isGM
    ? '<div class="modal-tabs modal-tabs-auto" role="tablist">' +
        '<button type="button" class="modal-tab ' + (activeTab === 'overview' ? 'active' : '') + '" data-tab="overview">' + getUiIcon('user', 14) + '<span>Resumo</span></button>' +
        '<button type="button" class="modal-tab ' + (activeTab === 'sheet' ? 'active' : '') + '" data-tab="sheet">' + getUiIcon('fileText', 14) + '<span>Ficha 5e</span></button>' +
        '<button type="button" class="modal-tab ' + (activeTab === 'grimoire' ? 'active' : '') + (isPinSpellcaster(pin) ? '' : ' hidden') + '" data-tab="grimoire" id="npc-v-tab-grimoire">' + getUiIcon('bookOpen', 14) + '<span>Grimório</span></button>' +
        '<button type="button" class="modal-tab ' + (activeTab === 'inventory' ? 'active' : '') + '" data-tab="inventory">' + getUiIcon('backpack', 14) + '<span>Inventário</span></button>' +
        '<button type="button" class="modal-tab ' + (activeTab === 'affinities' ? 'active' : '') + '" data-tab="affinities">' + getUiIcon('shield', 14) + '<span>Resistências</span></button>' +
      '</div>' +
      '<label class="chat-secret-row npc-secret-bar">' +
        '<input type="checkbox" id="npc-v-secret" checked />' +
        '<span>Rolar dados deste NPC ocultos no chat (visível só para o Mestre)</span>' +
      '</label>'
    : '';

  const leftActionsHtml = isGM
    ? '<button type="button" class="btn btn-secondary btn-sm" id="npc-v-edit">Editar</button>' +
      '<button type="button" class="btn ' + (pin.recruitable ? 'btn-primary' : 'btn-secondary') + ' btn-sm" id="npc-v-toggle-recruit">' +
        (pin.recruitable ? '★ Recrutável: ON' : '☆ Recrutável: OFF') +
      '</button>'
    : pin.recruitable && pin.roleTag !== 'player'
    ? '<button type="button" class="btn ' + (pin.recruited ? 'btn-danger-ghost' : 'btn-primary') + ' btn-sm" id="npc-v-recruit-btn">' +
        (pin.recruited ? 'Dispensar Aliado' : '★ Recrutar Aliado') +
      '</button>'
    : '';

  root.innerHTML =
    '<div class="modal-card player-hub-card">' +
      '<div class="pin-viewer-header player-hub-header hub-compact-header" id="pl-hub-drag-handle" title="Arraste para mover a janela">' +
        '<div class="pin-avatar" style="border-color:' + pinColor + '; background:' + pinColor + '22;">' +
          (avatarUrl
            ? '<img src="' + avatarUrl + '" alt="" />'
            : '<span class="pin-avatar-svg" style="color:' + pinColor + '">' + getIconMarkup(pin.iconId || getDefaultIconForPin(pin), 22) + '</span>') +
        '</div>' +
        '<div class="pin-viewer-title">' +
          '<h3></h3>' +
          '<div class="pin-badges">' +
            '<span class="mini-badge">' + (ROLE_TAG_LABELS[pin.roleTag] || 'NPC') + '</span>' +
            '<span class="mini-badge" id="npc-v-class-badge"></span>' +
            '<span class="mini-badge">' + sizeLabel + '</span>' +
            (isGM ? '<span class="mini-badge" id="npc-v-stats-badge">♥ ' + pin.hp + '/' + pin.maxHp + ' • 🛡 CA ' + pin.ac + '</span>' : '') +
            (isGM && combatPos > 0 ? '<span class="mini-badge badge-lock">⚔ Ordem #' + combatPos + '</span>' : '') +
            (pin.recruited ? '<span class="mini-badge badge-ally">★ Aliado Seguindo</span>' : '') +
          '</div>' +
        '</div>' +
        '<div class="player-hub-win-controls">' +
          '<button type="button" class="mini-btn" id="pl-hub-minimize" title="Minimizar / Expandir">' + getUiIcon('minus', 13) + '</button>' +
          '<button type="button" class="mini-btn" id="pl-hub-close-top" title="Fechar">' + getUiIcon('close', 13) + '</button>' +
        '</div>' +
      '</div>' +

      tabsHtml +

      '<div class="modal-scroll-body">' +
        '<div class="tab-pane ' + (activeTab === 'overview' ? 'active' : '') + '" data-pane="overview">' +
          '<div class="pin-description-box" id="npc-view-desc"></div>' +
          (isGM && pin.gmNotes?.trim()
            ? '<div class="gm-secret-box"><strong>Nota Secreta do Mestre</strong><p id="npc-view-gm-notes"></p></div>'
            : '') +
          (macros.length > 0 && (isGM || pin.roleTag === 'player' || pin.recruited)
            ? '<div class="macro-viewer-section"><span class="cp-label">Macros / Habilidades</span><div class="macro-roll-list" id="npc-view-macros"></div></div>'
            : '') +
        '</div>' +
        (isGM
          ? '<div class="tab-pane ' + (activeTab === 'sheet' ? 'active' : '') + '" data-pane="sheet" id="npc-v-sheet-mount"></div>' +
            '<div class="tab-pane ' + (activeTab === 'grimoire' ? 'active' : '') + '" data-pane="grimoire" id="npc-v-grim-mount"></div>' +
            '<div class="tab-pane ' + (activeTab === 'inventory' ? 'active' : '') + '" data-pane="inventory" id="npc-v-inv-mount"></div>' +
            '<div class="tab-pane ' + (activeTab === 'affinities' ? 'active' : '') + '" data-pane="affinities" id="npc-v-aff-mount"></div>'
          : '') +
      '</div>' +

      (leftActionsHtml
        ? '<div class="modal-actions modal-actions-spread">' +
            '<div class="modal-actions-group">' + leftActionsHtml + '</div>' +
            '<button type="button" class="btn btn-secondary btn-sm" id="pl-hub-close">Fechar</button>' +
          '</div>'
        : '') +
    '</div>';

  root.querySelector('.pin-viewer-title h3').textContent = pin.name || 'Criatura';

  const syncHeaderBadges = () => {
    const clsBadge = document.getElementById('npc-v-class-badge');
    if (clsBadge) {
      const cls = pin.sheet?.className?.trim();
      const sub = pin.sheet?.subclassName?.trim();
      if (cls) {
        clsBadge.style.display = '';
        clsBadge.textContent = cls + (sub ? ' (' + sub + ')' : '') + ' • Nv ' + (pin.sheet?.level || 1);
      } else {
        clsBadge.style.display = 'none';
      }
    }
    const statsBadge = document.getElementById('npc-v-stats-badge');
    if (statsBadge) {
      statsBadge.textContent = '♥ ' + pin.hp + '/' + pin.maxHp + ' • 🛡 CA ' + pin.ac;
    }
  };
  syncHeaderBadges();

  const descEl = document.getElementById('npc-view-desc');
  if (pin.description?.trim()) {
    descEl.textContent = pin.description;
  } else {
    descEl.textContent = 'Sem descrição cadastrada.';
    descEl.classList.add('empty');
  }

  const notesEl = document.getElementById('npc-view-gm-notes');
  if (notesEl) notesEl.textContent = pin.gmNotes;

  const macroBox = document.getElementById('npc-view-macros');
  if (macroBox) {
    macros.forEach((m) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'macro-roll-btn';
      btn.innerHTML = '<strong></strong><span></span>';
      btn.querySelector('strong').textContent = '🎲 ' + m.name;
      btn.querySelector('span').textContent = [m.formula, m.damage].filter(Boolean).join(' • ');
      btn.onclick = () => rollMacroToChat(pin.name, m, { color: pin.color, secret: isGM && npcSecretRoll });
      macroBox.appendChild(btn);
    });
  }

  let onStatsEvent = null;
  let onBagUpdated = null;

  if (isGM) {
    root.querySelectorAll('.modal-tab').forEach((tabBtn) => {
      tabBtn.onclick = () => {
        const target = tabBtn.dataset.tab;
        root.querySelectorAll('.modal-tab').forEach((b) => b.classList.toggle('active', b === tabBtn));
        root.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('active', p.dataset.pane === target));
      };
    });

    const secChk = document.getElementById('npc-v-secret');
    if (secChk) {
      secChk.onchange = () => {
        npcSecretRoll = secChk.checked;
      };
    }

        let vGrimHandle = null;
    const syncVGrim = () => {
      const tBtn = document.getElementById('npc-v-tab-grimoire');
      if (!tBtn) return;
      const show = isPinSpellcaster(pin);
      tBtn.classList.toggle('hidden', !show);
      if (!show && tBtn.classList.contains('active')) {
        root.querySelector('[data-tab="sheet"]')?.click();
      }
      if (show) vGrimHandle?.refresh();
    };

    const persistNpc = (extra = {}) => {
      updatePin(sceneId, pin.id, {
        sheet: pin.sheet,
        bag: pin.bag,
        equipment: pin.equipment,
        macros: pin.macros,
        spells: pin.spells,
        spellbook: pin.spellbook,
        ...extra
      });
      syncHeaderBadges();
      syncVGrim();
      if (board) board.requestRender();
    };

    const sheetHandle = mountDnd5eSheet({
      container: document.getElementById('npc-v-sheet-mount'),
      pin,
      sceneId,
      isNpc: true,
      getSecret: () => npcSecretRoll && state.role === 'gm',
      onPersist: (extra) => persistNpc(extra),
      onHeaderRefresh: () => {
        syncHeaderBadges();
        syncVGrim();
      }
    });

    vGrimHandle = mountGrimoireTab({
      container: document.getElementById('npc-v-grim-mount'),
      pin,
      sceneId,
      board,
      getRollMode: () => sheetHandle.getRollMode?.() || 'normal',
      getSecret: () => npcSecretRoll && state.role === 'gm',
      onPersist: (extra) => persistNpc(extra)
    });
    syncVGrim();
    const invHandle = mountInventoryAndBody({
      container: document.getElementById('npc-v-inv-mount'),
      pin,
      sceneId,
      board,
      showDocs: false,
      getRollMode: () => sheetHandle.getRollMode?.() || 'normal',
      getSecret: () => npcSecretRoll && state.role === 'gm',
      onPersist: (extra) => persistNpc(extra),
        onAfterChange: () => {
        sheetHandle.refreshEquippedAttacks?.();
        syncHeaderBadges();
      }
    });

    mountDamageAffinitiesPanel({
      container: document.getElementById('npc-v-aff-mount'),
      pin,
      onPersist: (extra) => persistNpc(extra)
    });

    onStatsEvent = () => {
      sheetHandle.syncExternalStats();
      invHandle.renderBodyDoll();
      syncHeaderBadges();
    };
    onBagUpdated = (ev) => {
      if (ev.detail?.pinId === pin.id) {
        invHandle.renderInventoryAndBody();
        persistNpc();
      }
    };
    window.addEventListener('vtt:remote-sync', onStatsEvent);
    window.addEventListener('vtt:pin-stats-changed', onStatsEvent);
    window.addEventListener('vtt:bag-updated', onBagUpdated);
  }

    root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  const close = setupPopupWindowBehavior({
    root,
    pin,
    board,
    isGM,
    onExtraCleanup: () => {
      if (onStatsEvent) {
        window.removeEventListener('vtt:remote-sync', onStatsEvent);
        window.removeEventListener('vtt:pin-stats-changed', onStatsEvent);
      }
      if (onBagUpdated) {
        window.removeEventListener('vtt:bag-updated', onBagUpdated);
      }
      if (avatarUrl) URL.revokeObjectURL(avatarUrl);
    }
  });

  const editBtn = document.getElementById('npc-v-edit');
  if (editBtn) {
    editBtn.onclick = () => {
      close();
      openNpcEditor({ mode: 'edit', sceneId, pin, board });
    };
  }

  const toggleRecruit = document.getElementById('npc-v-toggle-recruit');
  if (toggleRecruit) {
    toggleRecruit.onclick = () => {
      const next = !pin.recruitable;
      updatePin(sceneId, pin.id, { recruitable: next, ...(next ? {} : { recruited: false }) });
      showToast(next ? '"' + pin.name + '" liberado para recrutamento.' : 'Recrutamento de "' + pin.name + '" desativado.');
      close();
      openNpcViewer({ pin, sceneId, board });
    };
  }

  const recruitBtn = document.getElementById('npc-v-recruit-btn');
  if (recruitBtn) {
    recruitBtn.onclick = () => {
      const next = !pin.recruited;
      updatePin(sceneId, pin.id, { recruited: next });
      showToast(next ? '★ ' + pin.name + ' agora segue o grupo!' : pin.name + ' parou de seguir.');
      close();
      board.requestRender();
    };
  }
}

/**
 * Editor completo do Pin NPC / Inimigo com 3 subabas:
 * 1. Geral & Sprites (+ Recrutar Aliado)
 * 2. Ficha 5e (idêntica à dos jogadores: Classe, Subclasse, Raça, CA Auto, Atributos, Perícias, Vida e Macros)
 * 3. Inventário (Corpo Humano + Catálogo D&D 5e + Moedas + Mochila)
 */
export async function openNpcEditor({ mode = 'create', sceneId, pin = null, position = null, board }) {
  const root = document.getElementById('modal-root');
  const isEdit = mode === 'edit' && Boolean(pin);

  let draftIconId = isEdit ? pin.iconId || getDefaultIconForPin(pin) : 'skull';
  const draftSprites = {
    front: isEdit ? pin.sprites?.front || null : null,
    back: isEdit ? pin.sprites?.back || null : null,
    left: isEdit ? pin.sprites?.left || null : null,
    right: isEdit ? pin.sprites?.right || null : null
  };

  const defaultName = isEdit
    ? pin.name
    : 'Personagem ' + ((getSceneById(sceneId)?.pins?.length || 0) + 1);

  const draftPin = {
    id: isEdit ? pin.id : 'draft_npc_' + Date.now(),
    type: 'npc',
    name: defaultName,
    roleTag: isEdit ? pin.roleTag || 'enemy' : 'enemy',
    sizeKey: isEdit ? pin.sizeKey || 'medium' : 'medium',
    color: isEdit ? pin.color || '#ef4444' : '#ef4444',
    hp: isEdit ? pin.hp ?? 20 : 20,
    maxHp: isEdit ? pin.maxHp ?? 20 : 20,
    ac: isEdit ? pin.ac ?? 10 : 10,
    sheet: deepCloneSafe(isEdit ? pin.sheet : null, createDefaultDnd5eSheet()),
    bag: deepCloneSafe(isEdit ? pin.bag : null, {
      coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
      items: []
    }),
    equipment: deepCloneSafe(isEdit ? pin.equipment : null, undefined),
        macros: deepCloneSafe(isEdit && Array.isArray(pin.macros) ? pin.macros : [], []),
    spells: deepCloneSafe(isEdit && Array.isArray(pin.spells) ? pin.spells : [], []),
    spellbook: deepCloneSafe(isEdit ? pin.spellbook : null, undefined),
    damageAffinities: deepCloneSafe(isEdit ? pin.damageAffinities : null, {})
  };
  ensureSpellbookData(draftPin);

  const tempUrls = [];
  const previewUrls = {
    front: await getSpritePreviewUrl(draftSprites.front),
    back: await getSpritePreviewUrl(draftSprites.back),
    left: await getSpritePreviewUrl(draftSprites.left),
    right: await getSpritePreviewUrl(draftSprites.right)
  };
  Object.values(previewUrls).forEach((u) => u && tempUrls.push(u));

  const sizeOptions = Object.entries(DND_SIZES)
    .map(([key, spec]) => '<option value="' + key + '">' + spec.label + '</option>')
    .join('');

  const spritesHtml = [
    ['front', 'Frente'],
    ['back', 'Costas'],
    ['left', 'Esquerda'],
    ['right', 'Direita']
  ]
    .map(
      ([dir, label]) =>
        '<div class="sprite-slot" data-dir="' + dir + '">' +
          '<div class="sprite-preview" id="sp-prev-' + dir + '"></div>' +
          '<span class="sprite-label">' + label + '</span>' +
          '<div class="sprite-actions">' +
            '<button type="button" class="btn btn-primary btn-sm sp-up-btn" data-dir="' + dir + '">Subir</button>' +
            '<button type="button" class="btn btn-danger-ghost btn-sm sp-clr-btn" data-dir="' + dir + '">✕</button>' +
          '</div>' +
        '</div>'
    )
    .join('');

  root.innerHTML =
    '<div class="modal-card modal-card-wide">' +
      '<h3>' + (isEdit ? 'Editar Pin Personagem / Inimigo' : 'Novo Pin Personagem / Inimigo') + '</h3>' +

        '<div class="modal-tabs modal-tabs-auto" role="tablist">' +
        '<button type="button" class="modal-tab active" data-tab="general">' + getUiIcon('user', 14) + '<span>Geral & Sprites</span></button>' +
        '<button type="button" class="modal-tab" data-tab="sheet">' + getUiIcon('fileText', 14) + '<span>Ficha 5e</span></button>' +
        '<button type="button" class="modal-tab' + (isPinSpellcaster(draftPin) ? '' : ' hidden') + '" data-tab="grimoire" id="npc-ed-tab-grimoire">' + getUiIcon('bookOpen', 14) + '<span>Grimório</span></button>' +
        '<button type="button" class="modal-tab" data-tab="inventory">' + getUiIcon('backpack', 14) + '<span>Inventário</span></button>' +
        '<button type="button" class="modal-tab" data-tab="affinities">' + getUiIcon('shield', 14) + '<span>Resistências</span></button>' +
      '</div>' +

      '<div class="modal-scroll-body">' +
        '<!-- SUBABA 1: Geral & 4 Sprites -->' +
        '<div class="tab-pane active" data-pane="general">' +
          '<label class="field">' +
            '<span>Nome</span>' +
            '<input class="modal-input" id="npc-ed-name" type="text" placeholder="Ex.: Goblin Batedor / Aria" />' +
          '</label>' +

          '<div class="field">' +
            '<span>Ícone Exclusivo (usado quando não houver sprites)</span>' +
            '<div id="npc-ed-icon-picker"></div>' +
          '</div>' +

          '<div class="field-grid-2">' +
            '<label class="field">' +
              '<span>Categoria</span>' +
              '<select id="npc-ed-roletag" class="modal-select">' +
                '<option value="enemy">Inimigo</option>' +
                '<option value="npc">NPC / Aliado</option>' +
                '<option value="player">Jogador (Líder)</option>' +
              '</select>' +
            '</label>' +
            '<label class="field">' +
              '<span>Tamanho (D&D 5e)</span>' +
              '<select id="npc-ed-size" class="modal-select">' + sizeOptions + '</select>' +
            '</label>' +
          '</div>' +

          '<label class="field field-inline">' +
            '<span>Cor do Pin</span>' +
            '<input type="color" id="npc-ed-color" />' +
          '</label>' +

          '<label class="field">' +
            '<span>Descrição (visível aos jogadores)</span>' +
            '<textarea class="modal-textarea" id="npc-ed-desc" rows="2" placeholder="Aparência, postura, detalhes..."></textarea>' +
          '</label>' +

          '<label class="field">' +
            '<span>Nota para o Mestre (oculta dos jogadores)</span>' +
            '<textarea class="modal-textarea" id="npc-ed-notes" rows="2" placeholder="Segredos, táticas, loot..."></textarea>' +
          '</label>' +

          '<div class="media-upload-card">' +
            '<div class="media-upload-info">' +
              '<strong>Recrutar Aliado</strong>' +
              '<span class="hint-text">Quando ativo, jogadores podem clicar no pin para recrutá-lo e fazê-lo seguir o grupo automaticamente.</span>' +
              '<label class="checkbox-row">' +
                '<input type="checkbox" id="npc-ed-recruitable" />' +
                '<span>Permitir que jogadores recrutem este pin</span>' +
              '</label>' +
            '</div>' +
          '</div>' +

          '<div class="field">' +
            '<span>Imagens Direcionais (alternam conforme o movimento)</span>' +
            '<div class="sprite-grid-4">' + spritesHtml + '</div>' +
            '<input type="file" id="npc-sprite-file" accept="image/*" hidden />' +
          '</div>' +
        '</div>' +

        '<!-- SUBABA 2: Ficha 5e (igual à dos jogadores) -->' +
        '<div class="tab-pane" data-pane="sheet" id="npc-ed-sheet-mount"></div>' +

        '<!-- SUBABA 2.5: Grimório (quando classe for mágica) -->' +
        '<div class="tab-pane" data-pane="grimoire" id="npc-ed-grim-mount"></div>' +

          '<!-- SUBABA 3: Inventário & Corpo Humano (igual ao dos jogadores) -->' +
        '<div class="tab-pane" data-pane="inventory" id="npc-ed-inv-mount"></div>' +

        '<!-- SUBABA 4: Resistências & Fraquezas (Só Mestre) -->' +
        '<div class="tab-pane" data-pane="affinities" id="npc-ed-aff-mount"></div>' +
      '</div>' +

      '<div class="modal-actions modal-actions-spread">' +
        '<div>' + (isEdit ? '<button class="btn btn-danger-ghost" id="npc-ed-delete">Excluir</button>' : '') + '</div>' +
        '<div class="modal-actions-group">' +
          '<button class="btn btn-secondary" id="npc-ed-cancel">Cancelar</button>' +
          '<button class="btn btn-primary" id="npc-ed-save">' + (isEdit ? 'Salvar Alterações' : 'Criar Pin') + '</button>' +
        '</div>' +
      '</div>' +
    '</div>';

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  // Controle de subabas
  root.querySelectorAll('.modal-tab').forEach((tabBtn) => {
    tabBtn.onclick = () => {
      const target = tabBtn.dataset.tab;
      root.querySelectorAll('.modal-tab').forEach((b) => b.classList.toggle('active', b === tabBtn));
      root.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('active', p.dataset.pane === target));
    };
  });

  // Valores iniciais de Geral & Sprites
  const nameInput = document.getElementById('npc-ed-name');
  const roleTagSelect = document.getElementById('npc-ed-roletag');
  const sizeSelect = document.getElementById('npc-ed-size');
  const colorInput = document.getElementById('npc-ed-color');
  const descInput = document.getElementById('npc-ed-desc');
  const notesInput = document.getElementById('npc-ed-notes');
  const recruitCheck = document.getElementById('npc-ed-recruitable');

  nameInput.value = draftPin.name;
  roleTagSelect.value = draftPin.roleTag;
  sizeSelect.value = draftPin.sizeKey;
  colorInput.value = draftPin.color;
  attachColorPicker(colorInput);
  renderIconPicker(document.getElementById('npc-ed-icon-picker'), {
    selectedId: draftIconId,
    defaultCategory: 'npc',
    onChange: (id) => (draftIconId = id)
  });
  descInput.value = isEdit ? pin.description || '' : '';
  notesInput.value = isEdit ? pin.gmNotes || '' : '';
  recruitCheck.checked = isEdit ? Boolean(pin.recruitable) : false;

  nameInput.oninput = () => {
    draftPin.name = nameInput.value.trim() || 'Criatura';
  };
  sizeSelect.onchange = () => {
    draftPin.sizeKey = sizeSelect.value;
    sheetHandle.refreshEquippedAttacks?.();
  };
  const syncDraftColor = () => {
    draftPin.color = colorInput.value;
  };
  colorInput.oninput = syncDraftColor;
  colorInput.onchange = syncDraftColor;

  // Monta Ficha 5e e Inventário (Corpo Humano) idênticos aos jogadores sobre o draftPin
    let edGrimHandle = null;
  const syncEdGrim = () => {
    const tBtn = document.getElementById('npc-ed-tab-grimoire');
    if (!tBtn) return;
    const show = isPinSpellcaster(draftPin);
    tBtn.classList.toggle('hidden', !show);
    if (!show && tBtn.classList.contains('active')) {
      root.querySelector('[data-tab="sheet"]')?.click();
    }
    if (show) edGrimHandle?.refresh();
  };

  const sheetHandle = mountDnd5eSheet({
    container: document.getElementById('npc-ed-sheet-mount'),
    pin: draftPin,
    sceneId,
    isNpc: true,
    getSecret: () => state.role === 'gm',
    onPersist: (extra = {}) => {
      Object.assign(draftPin, extra);
      syncEdGrim();
    },
    onHeaderRefresh: syncEdGrim
  });

  edGrimHandle = mountGrimoireTab({
    container: document.getElementById('npc-ed-grim-mount'),
    pin: draftPin,
    sceneId,
    board,
    getRollMode: () => sheetHandle.getRollMode?.() || 'normal',
    getSecret: () => state.role === 'gm',
    onPersist: (extra = {}) => {
      Object.assign(draftPin, extra);
    }
  });
  syncEdGrim();
  const invHandle = mountInventoryAndBody({
    container: document.getElementById('npc-ed-inv-mount'),
    pin: draftPin,
    sceneId,
    board,
    showDocs: false,
    getRollMode: () => sheetHandle.getRollMode?.() || 'normal',
    getSecret: () => state.role === 'gm',
    onPersist: (extra = {}) => {
      Object.assign(draftPin, extra);
    },
        onAfterChange: () => sheetHandle.refreshEquippedAttacks?.()
  });

  mountDamageAffinitiesPanel({
    container: document.getElementById('npc-ed-aff-mount'),
    pin: draftPin,
    onPersist: (extra = {}) => {
      Object.assign(draftPin, extra);
    }
  });

  // Renderização dos 4 slots de sprites
  const renderSprites = () => {
    for (const dir of ['front', 'back', 'left', 'right']) {
      const box = document.getElementById('sp-prev-' + dir);
      if (!box) continue;
      box.innerHTML = previewUrls[dir]
        ? '<img src="' + previewUrls[dir] + '" alt="" />'
        : '<span class="thumb-empty">' + dir.toUpperCase() + '</span>';
    }
  };
  renderSprites();

  const fileInput = document.getElementById('npc-sprite-file');
  let pendingDir = 'front';

  root.querySelectorAll('.sp-up-btn').forEach((btn) => {
    btn.onclick = () => {
      pendingDir = btn.dataset.dir;
      fileInput.click();
    };
  });

  root.querySelectorAll('.sp-clr-btn').forEach((btn) => {
    btn.onclick = () => {
      const dir = btn.dataset.dir;
      draftSprites[dir] = null;
      previewUrls[dir] = null;
      renderSprites();
    };
  });

  fileInput.onchange = async (e) => {
    const file = e.target.files?.[0];
    fileInput.value = '';
    if (!file) return;
    try {
      const media = await compressImage(file, { maxSide: 512, quality: 0.88 });
      await saveMediaRecord(media);
      draftSprites[pendingDir] = media.id;
      spriteCache.delete(media.id);
      const url = URL.createObjectURL(media.blob);
      previewUrls[pendingDir] = url;
      tempUrls.push(url);
      renderSprites();
      showToast('Sprite (' + pendingDir + ') salvo em WebP (' + formatBytes(media.compressedSize) + ').');
    } catch {
      showToast('Erro ao processar sprite.', 'error');
    }
  };

  const close = () => {
    tempUrls.forEach((u) => URL.revokeObjectURL(u));
    root.classList.add('hidden');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
  };

  document.getElementById('npc-ed-cancel').onclick = close;

  const delBtn = document.getElementById('npc-ed-delete');
  if (delBtn) {
    delBtn.onclick = async () => {
      close();
      const ok = await showModalConfirm({
        title: 'Excluir Pin',
        message: 'Deseja remover "' + pin.name + '" deste mapa?',
        confirmText: 'Excluir'
      });
      if (ok) {
        removePin(sceneId, pin.id);
        board.requestRender();
        showToast('"' + pin.name + '" removido.');
      }
    };
  }

  document.getElementById('npc-ed-save').onclick = () => {
    const maxHp = Math.max(1, Number(draftPin.maxHp) || 20);
    const hp = Math.max(0, Math.min(maxHp, Number(draftPin.hp) ?? maxHp));
    const payload = {
      name: nameInput.value.trim() || 'Criatura',
      roleTag: roleTagSelect.value,
      sizeKey: sizeSelect.value,
      color: colorInput.value,
      description: descInput.value.trim(),
      gmNotes: notesInput.value.trim(),
      iconId: draftIconId,
      sprites: { ...draftSprites },
      hp,
      maxHp,
      ac: Math.max(0, Number(draftPin.ac) || 10),
      sheet: draftPin.sheet,
      bag: draftPin.bag,
      equipment: draftPin.equipment,
      macros: (draftPin.macros || []).map((m) => ({ ...m })),
      spells: [...(draftPin.spells || [])],
      spellbook: deepCloneSafe(draftPin.spellbook, undefined),
      damageAffinities: { ...(draftPin.damageAffinities || {}) },
      recruitable: recruitCheck.checked,
      ...(recruitCheck.checked ? {} : { recruited: false }),
      ...(roleTagSelect.value === 'player' ? { hidden: false } : {})
    };

    if (isEdit) {
      updatePin(sceneId, pin.id, payload);
      showToast('"' + payload.name + '" atualizado.');
    } else {
      const created = addNpcPin(sceneId, {
        ...payload,
        x: position?.x ?? 400,
        y: position?.y ?? 300
      });
      if (created) {
      updatePin(sceneId, created.id, {
          sheet: payload.sheet,
          bag: payload.bag,
          equipment: payload.equipment,
          spells: payload.spells,
          spellbook: payload.spellbook,
          damageAffinities: payload.damageAffinities
        });
        setSelectedPin(created.id);
      }
      showToast('"' + payload.name + '" adicionado ao mapa!');
    }

    close();
    board.requestRender();
  };

  nameInput.focus();
  nameInput.select();
}
// ========================================================
// POP-CARD FLUTUANTE DE 5 ATALHOS RÁPIDOS (BOTÃO DIREITO NO TOKEN)
// ========================================================
let activeQuickMenuClose = null;

function getOrCreateQuickMenuPopover() {
  let el = document.getElementById('token-quick-card');
  if (!el) {
    el = document.createElement('div');
    el.id = 'token-quick-card';
    el.className = 'token-quick-card glass hidden';
    el.setAttribute('aria-hidden', 'true');
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    document.body.appendChild(el);
  }
  return el;
}

function collectAvailableQuickActions(pin) {
  const list = [];
  if (!pin) return list;

  // 1. Armas / Itens de ataque equipados
  const bagItems = Array.isArray(pin.bag?.items) ? pin.bag.items : [];
  bagItems.forEach((it) => {
    if (!it || isHealingConsumableItem(it)) return;
    if (isItemEquipped(pin, it) && canItemAttack(it)) {
      const st = computeItemAttackStats(it, pin);
      list.push({
        key: 'weapon:' + it.id,
        kind: 'weapon',
        refId: it.id,
        name: it.name || 'Ataque',
        meta: st.summary || 'Ataque',
        tag: 'Ataque'
      });
    }
  });

  // 2. Macros manuais da ficha
  (Array.isArray(pin.macros) ? pin.macros : []).forEach((m, idx) => {
    const mid = m.id || 'idx_' + idx;
    list.push({
      key: 'macro:' + mid,
      kind: 'macro',
      refId: mid,
      name: m.name || 'Macro',
      meta: [m.formula, m.damage].filter(Boolean).join(' • ') || 'Macro',
      tag: 'Macro'
    });
  });

  // 3. Magias do Grimório
  (Array.isArray(pin.spells) ? pin.spells : []).forEach((sid) => {
    const sp = getSpellById(sid);
    if (!sp) return;
    const slotSt = sp.level > 0 ? getPinCircleSlotStatus(pin, sp.level) : null;
    const locked = Boolean(slotSt && slotSt.tracked && slotSt.remaining <= 0);
    const slotTxt =
      sp.level === 0
        ? 'Truque ∞'
        : slotSt?.tracked
        ? sp.level + 'º (' + slotSt.remaining + '/' + slotSt.max + ')'
        : sp.level + 'º Círculo';
    list.push({
      key: 'spell:' + sp.id,
      kind: 'spell',
      refId: sp.id,
      name: sp.name,
      meta: slotTxt + (sp.formula ? ' • ' + sp.formula : ''),
      tag: 'Magia',
      disabled: locked
    });
  });

  // 4. Poções de Cura disponíveis na mochila
  bagItems.forEach((it) => {
    if (!it || !isHealingConsumableItem(it)) return;
    const qty = Math.max(1, Number(it.qty) || 1);
    list.push({
      key: 'potion:' + it.id,
      kind: 'potion',
      refId: it.id,
      name: it.name || 'Poção',
      meta: (it.damage || 'Cura') + ' • ×' + qty,
      tag: 'Poção'
    });
  });

  return list;
}

function openTokenQuickMenu({ pin, sceneId, board, clientX, clientY }) {
  if (typeof activeQuickMenuClose === 'function') activeQuickMenuClose();
  const pop = getOrCreateQuickMenuPopover();
  if (!pin || !pop) return;

  let editMode = false;

  const onOutsideDown = (e) => {
    if (!pop.contains(e.target)) close();
  };
  const onKeyDown = (e) => {
    if (e.key === 'Escape') close();
  };

  const close = () => {
    window.removeEventListener('pointerdown', onOutsideDown);
    window.removeEventListener('keydown', onKeyDown);
    pop.classList.add('hidden');
    pop.setAttribute('aria-hidden', 'true');
    pop.innerHTML = '';
    if (activeQuickMenuClose === close) activeQuickMenuClose = null;
  };
  activeQuickMenuClose = close;

  const positionCard = () => {
    const w = pop.offsetWidth || 268;
    const h = pop.offsetHeight || 220;
    let left = Math.round(clientX + 10);
    let top = Math.round(clientY - 14);
    if (left + w > window.innerWidth - 8) left = Math.max(8, Math.round(clientX - w - 10));
    if (top + h > window.innerHeight - 8) top = Math.max(62, window.innerHeight - h - 8);
    if (top < 62) top = 62;
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
  };

  const executeQuickAction = (act) => {
    const livePin = getSceneById(sceneId)?.pins?.find((p) => p.id === pin.id) || pin;
    if (act.kind === 'weapon') {
      const item = (livePin.bag?.items || []).find((it) => it.id === act.refId);
      if (item) {
        triggerEquippedItemAttack(livePin, item, { sceneId });
      }
      close();
      return;
    }
    if (act.kind === 'macro') {
      const mac = (livePin.macros || []).find((m, i) => (m.id || 'idx_' + i) === act.refId);
      if (mac) {
        rollMacroToChat(livePin.name, mac, { color: livePin.color, attackerPinId: livePin.id });
      }
      close();
      return;
    }
    if (act.kind === 'spell') {
      const sp = getSpellById(act.refId);
      if (sp) {
        castSpellFromData(sp, {
          pin: livePin,
          sceneId,
          castLevel: sp.level,
          spendSlot: true
        });
      }
      close();
      return;
    }
    if (act.kind === 'potion') {
      const item = (livePin.bag?.items || []).find((it) => it.id === act.refId);
      if (item) {
        useHealingConsumableItem(livePin, item, { sceneId });
        if (board) board.requestRender();
      }
      close();
    }
  };

  const render = () => {
    const livePin = getSceneById(sceneId)?.pins?.find((p) => p.id === pin.id) || pin;
    const available = collectAvailableQuickActions(livePin);
    const availMap = new Map(available.map((a) => [a.key, a]));

    let savedKeys = Array.isArray(livePin.quickSlots)
      ? livePin.quickSlots.filter((k) => availMap.has(k)).slice(0, 5)
      : null;

    // Se o jogador ainda não personalizou, mostra automaticamente os 5 primeiros disponíveis
    const activeActions =
      savedKeys !== null
        ? savedKeys.map((k) => availMap.get(k)).filter(Boolean)
        : available.slice(0, 5);

    const selectedSet = new Set(activeActions.map((a) => a.key));

    let bodyHtml = '';
    if (!available.length) {
      bodyHtml =
        '<p class="hint-text" style="margin:4px 2px;">Nenhum ataque equipado, magia no grimório ou poção na mochila ainda.</p>';
    } else if (!editMode) {
      if (!activeActions.length) {
        bodyHtml =
          '<p class="hint-text" style="margin:4px 2px;">Nenhum atalho fixado. Clique em <strong>Editar</strong> acima para escolher até 5.</p>';
      } else {
        bodyHtml =
          '<div class="tqc-list">' +
            activeActions
              .map(
                (a) =>
                  '<button type="button" class="tqc-item is-' + a.kind + (a.disabled ? ' is-disabled' : '') + '" data-qkey="' + a.key + '"' +
                    (a.disabled ? ' disabled' : '') + '>' +
                    '<div class="tqc-item-main">' +
                      '<strong class="tqc-item-name"></strong>' +
                      '<span class="tqc-item-meta"></span>' +
                    '</div>' +
                    '<span class="tqc-kind-pill is-' + a.kind + '">' + a.tag + '</span>' +
                  '</button>'
              )
              .join('') +
          '</div>';
      }
    } else {
      bodyHtml =
        '<div class="tqc-edit-hint">Escolha até <strong>5 atalhos</strong> (' + selectedSet.size + '/5):</div>' +
        '<div class="tqc-edit-list">' +
          available
            .map((a) => {
              const checked = selectedSet.has(a.key);
              return (
                '<label class="tqc-edit-row' + (checked ? ' is-checked' : '') + '">' +
                  '<input type="checkbox" data-eqkey="' + a.key + '"' + (checked ? ' checked' : '') + ' />' +
                  '<span class="tqc-edit-name"></span>' +
                  '<span class="tqc-kind-pill is-' + a.kind + '">' + a.tag + '</span>' +
                '</label>'
              );
            })
            .join('') +
        '</div>';
    }

    pop.innerHTML =
      '<div class="tqc-head">' +
        '<strong class="tqc-title"></strong>' +
        '<div class="tqc-head-btns">' +
          (available.length
            ? '<button type="button" class="mini-btn" id="tqc-edit-btn">' + (editMode ? 'Pronto' : 'Editar') + '</button>'
            : '') +
          '<button type="button" class="mini-btn" id="tqc-close-btn" title="Fechar">✕</button>' +
        '</div>' +
      '</div>' +
      bodyHtml;

    pop.querySelector('.tqc-title').textContent = (livePin.name || 'Personagem') + ' • Atalhos';

    if (!editMode) {
      activeActions.forEach((a) => {
        const btn = pop.querySelector('[data-qkey="' + a.key + '"]');
        if (!btn) return;
        btn.querySelector('.tqc-item-name').textContent = a.name;
        btn.querySelector('.tqc-item-meta').textContent = a.meta;
        btn.onclick = () => executeQuickAction(a);
      });
    } else {
      available.forEach((a) => {
        const chk = pop.querySelector('[data-eqkey="' + a.key + '"]');
        if (!chk) return;
        chk.closest('label').querySelector('.tqc-edit-name').textContent = a.name;
        chk.onchange = () => {
          const next = new Set(selectedSet);
          if (chk.checked) {
            if (next.size >= 5) {
              chk.checked = false;
              showToast('Limite máximo de 5 atalhos rápidos.', 'error');
              return;
            }
            next.add(a.key);
          } else {
            next.delete(a.key);
          }
          const arr = Array.from(next);
          livePin.quickSlots = arr;
          updatePin(sceneId, livePin.id, { quickSlots: arr });
          render();
        };
      });
    }

    const editBtn = pop.querySelector('#tqc-edit-btn');
    if (editBtn) {
      editBtn.onclick = () => {
        editMode = !editMode;
        render();
      };
    }
    pop.querySelector('#tqc-close-btn').onclick = close;

    pop.classList.remove('hidden');
    pop.setAttribute('aria-hidden', 'false');
    positionCard();
  };

  render();

  setTimeout(() => {
    if (activeQuickMenuClose === close) {
      window.addEventListener('pointerdown', onOutsideDown);
      window.addEventListener('keydown', onKeyDown);
    }
  }, 0);
}

function ensureQuickMenuBound(board) {
  const canvas = board?.canvas;
  if (!canvas || canvas.dataset.quickMenuBound === '1') return;
  canvas.dataset.quickMenuBound = '1';

  canvas.addEventListener('contextmenu', (e) => {
    const scene = getActiveScene();
    if (!scene || !board?.camera) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const wx = (sx - board.camera.x) / board.camera.zoom;
    const wy = (sy - board.camera.y) / board.camera.zoom;

    const hitPin = hitTestNpcPin(wx, wy, scene);
    if (!hitPin) return;

    // Mestre abre em qualquer token; Jogador abre apenas no próprio personagem
    if (state.role !== 'gm' && !isOwnPlayerPin(hitPin)) return;

    e.preventDefault();
    e.stopPropagation();
    openTokenQuickMenu({
      pin: hitPin,
      sceneId: scene.id,
      board,
      clientX: e.clientX,
      clientY: e.clientY
    });
  });
}
// FIM DO NPCS.JS
