/**
 * Motor de Iluminação, Escuridão (Normal / Escuro Total / Breu),
 * Áreas Parciais, Equipamentos Soltos no Chão, Paredes/Portas/Janelas,
 * Raycasting 2D (sombras e feixes) e Visão no Escuro D&D 5e (2014).
 */

import {
  state,
  getActiveScene,
  getSceneById,
  updatePin,
  normalizeSceneLighting,
  updateActiveLighting,
  addActiveLightingZone,
  removeActiveLightingZone,
  clearActiveLightingZones,
  addActiveLightingWall,
  setActiveLightingWalls,
  updateActiveLightingWall,
  removeActiveLightingWall,
  clearActiveLightingWalls,
  addDroppedLight,
  updateDroppedLight,
  removeDroppedLight,
  isPinHiddenForRole
} from '../core/state.js';
import { getMediaRecord } from '../core/storage.js';
import {
  getItemLightConfig,
  getCatalogItemImageId,
  formatLightLabel,
  ensureEquipmentMap,
  equipItemToBodySlot,
  unequipItemFromBody
} from './catalog.js';
import { resolvePinDarkvision } from './players.js';
import { showToast, showModalConfirm } from './ui.js';

const OFFSCREEN_SCALE = 0.75;
const FACING_ANGLES_DEG = { right: 0, front: 90, left: 180, back: 270 };

let offCanvas = null;
let offCtx = null;
let gmPreviewAsPlayer = false;
let drawSession = null; // { tool: 'rect'|'poly', sceneId, board, pointerId, startWorld, curWorld, points: [] }
let wallSession = null; // { tool: 'wall'|'door'|'window'|'erase', sceneId, board, pointerId, anchorWorld, startWorld, curWorld, rawClickWorld, snapPoint, hitWallId, hoverWallId }
let wallSnapEnabled = true;
let escBound = false;

const droppedLightImgCache = new Map();
window.addEventListener('vtt:media-arrived', (e) => {
  if (e.detail?.id) droppedLightImgCache.delete(e.detail.id);
});
window.addEventListener('vtt:catalog-image-updated', (e) => {
  if (e.detail?.mediaId) droppedLightImgCache.delete(e.detail.mediaId);
});

export function isItemEquippedInHand(pin, item) {
  if (!pin?.equipment || !item?.id) return false;
  return pin.equipment.rightHand === item.id || pin.equipment.leftHand === item.id;
}

function getCachedDropImage(mediaId, onReady) {
  if (!mediaId) return null;
  const cached = droppedLightImgCache.get(mediaId);
  if (cached) return cached.status === 'ready' ? cached.img : null;

  droppedLightImgCache.set(mediaId, { status: 'loading', img: null });
  getMediaRecord(mediaId)
    .then((rec) => {
      if (!rec?.blob) return droppedLightImgCache.set(mediaId, { status: 'error', img: null });
      const url = URL.createObjectURL(rec.blob);
      const img = new Image();
      img.onload = () => {
        droppedLightImgCache.set(mediaId, { status: 'ready', img });
        if (onReady) onReady();
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        droppedLightImgCache.set(mediaId, { status: 'error', img: null });
      };
      img.src = url;
    })
    .catch(() => droppedLightImgCache.set(mediaId, { status: 'error', img: null }));
  return null;
}

function ensureOffscreen(viewW, viewH) {
  const tw = Math.max(1, Math.round(viewW * OFFSCREEN_SCALE));
  const th = Math.max(1, Math.round(viewH * OFFSCREEN_SCALE));
  if (!offCanvas) {
    offCanvas = document.createElement('canvas');
    offCtx = offCanvas.getContext('2d');
  }
  if (offCanvas.width !== tw || offCanvas.height !== th) {
    offCanvas.width = tw;
    offCanvas.height = th;
  }
  return { canvas: offCanvas, ctx: offCtx, w: tw, h: th };
}

function hexToRgba(hex, alpha) {
  const clean = String(hex || '#ffa940').replace('#', '');
  const full =
    clean.length === 3
      ? clean.split('').map((c) => c + c).join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (!Number.isFinite(num)) return `rgba(255, 169, 64, ${alpha})`;
  return `rgba(${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}, ${alpha})`;
}

function getPxPerMeter(scene) {
  const cell = Math.max(24, Number(scene?.grid?.size) || 70);
  const cellMeters = Math.max(0.25, Number(scene?.grid?.cellMeters) || 1.5);
  return { cell, pxPerMeter: cell / cellMeters };
}

function getEffectiveRole() {
  return state.role === 'gm' && !gmPreviewAsPlayer ? 'gm' : 'player';
}

export function getGmPreviewAsPlayer() {
  return gmPreviewAsPlayer;
}

export function setGmPreviewAsPlayer(enabled, board = null) {
  gmPreviewAsPlayer = Boolean(enabled);
  if (board) board.requestRender();
}

// ========================================================
// GEOMETRIA DE ZONAS PARCIAIS (RETÂNGULO & POLÍGONO)
// ========================================================
function isPointInRect(x, y, z) {
  return x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h;
}

function isPointInPoly(x, y, pts) {
  if (!Array.isArray(pts) || pts.length < 3) return false;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function isPointInAnyLightingZone(x, y, zones) {
  if (!Array.isArray(zones) || zones.length === 0) return false;
  for (const z of zones) {
    if (!z) continue;
    if (z.type === 'rect' && isPointInRect(x, y, z)) return true;
    if (z.type === 'poly' && isPointInPoly(x, y, z.points)) return true;
  }
  return false;
}

function traceZonePath(ctx, zone) {
  if (!zone) return;
  if (zone.type === 'rect') {
    ctx.rect(zone.x, zone.y, zone.w, zone.h);
  } else if (zone.type === 'poly' && Array.isArray(zone.points) && zone.points.length >= 3) {
    ctx.moveTo(zone.points[0].x, zone.points[0].y);
    for (let i = 1; i < zone.points.length; i++) {
      ctx.lineTo(zone.points[i].x, zone.points[i].y);
    }
    ctx.closePath();
  }
}

function getZoneLabelAnchor(zone) {
  if (zone.type === 'rect') {
    return { x: zone.x + 8, y: zone.y + 14 };
  }
  if (zone.type === 'poly' && zone.points?.length) {
    let sx = 0;
    let sy = 0;
    zone.points.forEach((p) => {
      sx += p.x;
      sy += p.y;
    });
    return { x: sx / zone.points.length, y: sy / zone.points.length };
  }
  return { x: 20, y: 20 };
}

// ========================================================
// COLETA DE FONTES DE LUZ E VISÃO NO ESCURO
// ========================================================
export function collectSceneLightSources(scene, effectiveRole) {
  const sources = [];
  if (!scene) return sources;
  const { pxPerMeter } = getPxPerMeter(scene);

  // 1. Itens luminosos acesos E equipados em uma das mãos de personagens/NPCs
  for (const pin of scene.pins || []) {
    if (pin.type !== 'npc' && pin.type !== 'player') continue;
    if (effectiveRole !== 'gm' && isPinHiddenForRole(pin, effectiveRole)) continue;
    const items = Array.isArray(pin.bag?.items) ? pin.bag.items : [];
    if (!items.length) continue;

    for (const it of items) {
      if (!it?.lit) continue;
      if (!isItemEquippedInHand(pin, it)) continue;
      const cfg = getItemLightConfig(it);
      if (!cfg) continue;

      let bright = cfg.bright;
      let dim = cfg.dim;
      let shape = cfg.shape;
      let angleDeg = cfg.angle || 60;

      if (it.hooded && cfg.hoodedDim > 0) {
        bright = 0;
        dim = cfg.hoodedDim;
        shape = 'circle';
        angleDeg = 360;
      }

      const totalMeters = bright + dim;
      if (totalMeters <= 0) continue;

      const dirDeg = Number.isFinite(Number(pin.lightAngle))
        ? Number(pin.lightAngle)
        : (FACING_ANGLES_DEG[pin.facing] ?? 90);

      sources.push({
        pinId: pin.id,
        itemId: it.id,
        x: pin.x,
        y: pin.y,
        brightPx: bright * pxPerMeter,
        totalPx: totalMeters * pxPerMeter,
        shape,
        angleRad: (angleDeg * Math.PI) / 180,
        dirRad: (dirDeg * Math.PI) / 180,
        color: cfg.color || '#ffa940',
        flicker: Boolean(cfg.flicker)
      });
    }
  }

    // 1.5. Magias de luz ativas nos tokens (Luz, Luz do Dia, Chama Contínua, etc.)
  for (const pin of scene.pins || []) {
    if (pin.type !== 'npc' && pin.type !== 'player') continue;
    if (effectiveRole !== 'gm' && isPinHiddenForRole(pin, effectiveRole)) continue;
    const spLight = pin.spellLight;
    if (!spLight || typeof spLight !== 'object') continue;

    const bright = Math.max(0, Number(spLight.bright) || 0);
    const dim = Math.max(0, Number(spLight.dim) || 0);
    const totalMeters = bright + dim;
    if (totalMeters <= 0) continue;

    const shape = spLight.shape === 'cone' ? 'cone' : 'circle';
    const angleDeg = shape === 'cone' ? Math.max(15, Math.min(180, Number(spLight.angle) || 60)) : 360;
    const dirDeg = Number.isFinite(Number(pin.lightAngle))
      ? Number(pin.lightAngle)
      : (FACING_ANGLES_DEG[pin.facing] ?? 90);

    sources.push({
      pinId: pin.id,
      spellLightId: spLight.spellId || 'spell_light',
      x: pin.x,
      y: pin.y,
      brightPx: bright * pxPerMeter,
      totalPx: totalMeters * pxPerMeter,
      shape,
      angleRad: (angleDeg * Math.PI) / 180,
      dirRad: (dirDeg * Math.PI) / 180,
      color: spLight.color || '#fff4c2',
      flicker: Boolean(spLight.flicker)
    });
  }

  // 2. Equipamentos de luz soltos no chão do cenário
  for (const drop of scene.droppedLights || []) {
    if (!drop?.lit) continue;
    const cfg = getItemLightConfig(drop) || getItemLightConfig(drop.itemSnapshot);
    if (!cfg) continue;

    let bright = cfg.bright;
    let dim = cfg.dim;
    let shape = cfg.shape;
    let angleDeg = cfg.angle || 60;

    if (drop.hooded && cfg.hoodedDim > 0) {
      bright = 0;
      dim = cfg.hoodedDim;
      shape = 'circle';
      angleDeg = 360;
    }

    const totalMeters = bright + dim;
    if (totalMeters <= 0) continue;

    const dirDeg = Number.isFinite(Number(drop.angle)) ? Number(drop.angle) : 90;

    sources.push({
      dropId: drop.id,
      x: drop.x,
      y: drop.y,
      brightPx: bright * pxPerMeter,
      totalPx: totalMeters * pxPerMeter,
      shape,
      angleRad: (angleDeg * Math.PI) / 180,
      dirRad: (dirDeg * Math.PI) / 180,
      color: cfg.color || '#ffa940',
      flicker: Boolean(cfg.flicker)
    });
  }

  return sources;
}

function getDarkvisionViewerPins(scene, effectiveRole) {
  const chars = (scene?.pins || []).filter((p) => p.type === 'player' || p.type === 'npc');
  if (!chars.length) return [];

  if (effectiveRole === 'gm') {
    return chars.filter((p) => p.type === 'player' || p.roleTag === 'player');
  }

  if (state.role !== 'gm') {
    if (!state.activePlayerPinId) return [];
    const own = chars.find((p) => p.id === state.activePlayerPinId);
    return own ? [own] : [];
  }

  if (state.selectedPinId) {
    const sel = chars.find((p) => p.id === state.selectedPinId);
    if (sel) return [sel];
  }
  if (state.activePlayerPinId) {
    const own = chars.find((p) => p.id === state.activePlayerPinId);
    if (own) return [own];
  }
  return chars.filter((p) => p.type === 'player' || p.roleTag === 'player');
}

export function collectDarkvisionSources(scene, effectiveRole) {
  const result = [];
  const viewers = getDarkvisionViewerPins(scene, effectiveRole);
  if (!viewers.length) return result;
  const { pxPerMeter } = getPxPerMeter(scene);

  for (const pin of viewers) {
    const dv = resolvePinDarkvision(pin);
    if (dv.enabled && dv.range > 0) {
      result.push({
        pinId: pin.id,
        x: pin.x,
        y: pin.y,
        rangeMeters: dv.range,
        radiusPx: dv.range * pxPerMeter
      });
    }
  }
  return result;
}

export function hasAnimatedLights(scene) {
  const lighting = normalizeSceneLighting(scene?.lighting);
  if (lighting.mode === 'normal') return false;
  if (lighting.scope === 'partial' && lighting.zones.length === 0) return false;
  const sources = collectSceneLightSources(scene, getEffectiveRole());
  return sources.some((s) => s.flicker);
}

// ========================================================
// VISIBILIDADE NO ESCURO / PAREDES (BLOQUEIA CLIQUES CEGOS)
// ========================================================
function isPointInsideLightSource(wx, wy, src, cell) {
  const dx = wx - src.x;
  const dy = wy - src.y;
  const dist = Math.hypot(dx, dy);
  if (dist > src.totalPx) return false;
  if (src.shape !== 'cone') return true;
  if (dist <= cell * 0.5) return true;

  const ang = Math.atan2(dy, dx);
  let diff = ang - src.dirRad;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return Math.abs(diff) <= src.angleRad / 2 + 0.04;
}

export function isPointVisibleToPlayer(worldX, worldY, scene, excludeWallId = null) {
  if (state.role === 'gm') return true;
  const lighting = normalizeSceneLighting(scene?.lighting);
  if (lighting.mode === 'normal') return true;

  if (lighting.scope === 'partial') {
    if (!isPointInAnyLightingZone(worldX, worldY, lighting.zones)) return true;
  }

  const { cell } = getPxPerMeter(scene);
  const blockers = getLightBlockingWalls(scene);
  const lights = collectSceneLightSources(scene, 'player');
  for (const src of lights) {
    if (
      isPointInsideLightSource(worldX, worldY, src, cell) &&
      hasLineOfSight(src.x, src.y, worldX, worldY, blockers, excludeWallId)
    ) {
      return true;
    }
  }

  if (lighting.mode !== 'pitch') {
    const dvs = collectDarkvisionSources(scene, 'player');
    for (const dv of dvs) {
      if (
        Math.hypot(worldX - dv.x, worldY - dv.y) <= dv.radiusPx &&
        hasLineOfSight(dv.x, dv.y, worldX, worldY, blockers, excludeWallId)
      ) {
        return true;
      }
    }
  }

  return false;
}

// ========================================================
// RECORTE DO GRID E RENDERIZAÇÃO DA ESCURIDÃO / LUZES
// ========================================================
function cutRadialLight(ctx, x, y, r, innerStop, innerAlpha, midAlpha) {
  if (r <= 1) return;
  const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
  grad.addColorStop(0, `rgba(0,0,0,${innerAlpha})`);
  if (innerStop > 0.02 && innerStop < 0.96) {
    grad.addColorStop(innerStop, `rgba(0,0,0,${innerAlpha})`);
    grad.addColorStop(innerStop + (1 - innerStop) * 0.45, `rgba(0,0,0,${midAlpha})`);
  } else {
    grad.addColorStop(0.55, `rgba(0,0,0,${midAlpha})`);
  }
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
}

function traceLitAreasPath(ctx, lights, dvs, cell) {
  ctx.beginPath();
  for (const dv of dvs) {
    ctx.moveTo(dv.x + dv.radiusPx, dv.y);
    ctx.arc(dv.x, dv.y, dv.radiusPx, 0, Math.PI * 2);
  }
  for (const src of lights) {
    if (src.shape === 'cone') {
      const selfR = cell * 0.55;
      ctx.moveTo(src.x + selfR, src.y);
      ctx.arc(src.x, src.y, selfR, 0, Math.PI * 2);
      const half = src.angleRad / 2;
      ctx.moveTo(src.x, src.y);
      ctx.arc(src.x, src.y, src.totalPx, src.dirRad - half, src.dirRad + half);
      ctx.closePath();
    } else {
      ctx.moveTo(src.x + src.totalPx, src.y);
      ctx.arc(src.x, src.y, src.totalPx, 0, Math.PI * 2);
    }
  }
}

export function drawPlayerAwareGrid(ctx, scene, drawFn) {
  if (!scene || typeof drawFn !== 'function') return;
  const lighting = normalizeSceneLighting(scene.lighting);
  const effectiveRole = getEffectiveRole();

  if (effectiveRole === 'gm' || lighting.mode === 'normal') {
    drawFn();
    return;
  }

  const { cell } = getPxPerMeter(scene);
  const lights = collectSceneLightSources(scene, effectiveRole);
  const dvs = lighting.mode === 'pitch' ? [] : collectDarkvisionSources(scene, effectiveRole);
  const hasAnyLit = lights.length > 0 || dvs.length > 0;

  if (lighting.scope === 'full') {
    if (!hasAnyLit) return;
    ctx.save();
    traceLitAreasPath(ctx, lights, dvs, cell);
    ctx.clip();
    drawFn();
    ctx.restore();
    return;
  }

  if (!lighting.zones.length) {
    drawFn();
    return;
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, scene.width, scene.height);
  for (const z of lighting.zones) traceZonePath(ctx, z);
  ctx.clip('evenodd');
  drawFn();
  ctx.restore();

  if (hasAnyLit) {
    ctx.save();
    ctx.beginPath();
    for (const z of lighting.zones) traceZonePath(ctx, z);
    ctx.clip();
    traceLitAreasPath(ctx, lights, dvs, cell);
    ctx.clip();
    drawFn();
    ctx.restore();
  }
}

export function drawSceneLighting(ctx, board, scene, timeMs = 0) {
  if (!scene || !board) return;
  const lighting = normalizeSceneLighting(scene.lighting);
  const effectiveRole = getEffectiveRole();
  const isGmView = effectiveRole === 'gm';
  const { cell } = getPxPerMeter(scene);
  const t = timeMs / 1000;

  const hasDarkness =
    lighting.mode !== 'normal' &&
    (lighting.scope === 'full' || lighting.zones.length > 0);

  const lights = hasDarkness ? collectSceneLightSources(scene, effectiveRole) : [];
  const dvs =
    hasDarkness && lighting.mode !== 'pitch'
      ? collectDarkvisionSources(scene, effectiveRole)
      : [];

  const blockers = hasDarkness ? getLightBlockingWalls(scene) : [];
  const wallsSig = blockers.length > 0 ? getWallsSignature(scene, blockers) : '';

  // 1. Camada de Escuridão com recortes de luz e sombras de parede (Offscreen Canvas)
  if (hasDarkness) {
    const { canvas: off, ctx: octx, w: ow, h: oh } = ensureOffscreen(board.viewW, board.viewH);
    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.globalCompositeOperation = 'source-over';
    octx.clearRect(0, 0, ow, oh);

    octx.save();
    octx.setTransform(
      OFFSCREEN_SCALE * board.camera.zoom,
      0,
      0,
      OFFSCREEN_SCALE * board.camera.zoom,
      OFFSCREEN_SCALE * board.camera.x,
      OFFSCREEN_SCALE * board.camera.y
    );

    octx.beginPath();
    octx.rect(-2, -2, scene.width + 4, scene.height + 4);
    octx.clip();

    if (lighting.scope === 'partial') {
      octx.beginPath();
      for (const z of lighting.zones) traceZonePath(octx, z);
      octx.clip();
    }

    let darkFill;
    if (lighting.mode === 'pitch') {
      darkFill = isGmView ? 'rgba(2, 4, 12, 0.56)' : 'rgba(0, 0, 0, 1)';
    } else {
      darkFill = isGmView ? 'rgba(6, 11, 24, 0.36)' : 'rgba(2, 4, 10, 1)';
    }

    octx.fillStyle = darkFill;
    octx.fillRect(-2, -2, scene.width + 4, scene.height + 4);

    octx.globalCompositeOperation = 'destination-out';

    // 1A. Visão no Escuro
    const dvCut = isGmView ? 0.65 : 0.74;
    for (const dv of dvs) {
      const visPoly =
        blockers.length > 0
          ? getCachedVisibilityPolygon(dv.x, dv.y, dv.radiusPx + 16, blockers, wallsSig)
          : null;
      octx.save();
      if (visPoly && visPoly.length >= 3) {
        tracePolygonPath(octx, visPoly);
        octx.clip();
      }
      cutRadialLight(octx, dv.x, dv.y, dv.radiusPx, 0.76, dvCut, dvCut * 0.48);
      octx.beginPath();
      octx.arc(dv.x, dv.y, dv.radiusPx, 0, Math.PI * 2);
      octx.fill();
      octx.restore();
    }

    // 1B. Micro-halo de segurança no próprio personagem (também barrado por paredes)
    if (!isGmView) {
      const selfViewers = getDarkvisionViewerPins(scene, effectiveRole);
      const haloR = cell * 0.65;
      for (const p of selfViewers) {
        const visPoly =
          blockers.length > 0
            ? getCachedVisibilityPolygon(p.x, p.y, haloR + 16, blockers, wallsSig)
            : null;
        octx.save();
        if (visPoly && visPoly.length >= 3) {
          tracePolygonPath(octx, visPoly);
          octx.clip();
        }
        cutRadialLight(octx, p.x, p.y, haloR, 0.4, 0.55, 0.22);
        octx.beginPath();
        octx.arc(p.x, p.y, haloR, 0, Math.PI * 2);
        octx.fill();
        octx.restore();
      }
    }

    // 1C. Fontes de Luz Física (Tocha, Lâmpada, Lanternas, Velas, Soltas no chão)
    for (const src of lights) {
      const phase = (src.x * 0.017 + src.y * 0.013) % (Math.PI * 2);
      const flick = src.flicker
        ? 1 + Math.sin(t * 7.2 + phase) * 0.022 + Math.sin(t * 13.7 + phase * 1.6) * 0.012
        : 1;
      const totalR = src.totalPx * flick;
      const brightR = Math.min(totalR, src.brightPx * flick);
      const brightStop = totalR > 0 ? Math.min(0.94, (brightR / totalR) * 0.92) : 0;

      const visPoly =
        blockers.length > 0
          ? getCachedVisibilityPolygon(src.x, src.y, src.totalPx * 1.08 + 20, blockers, wallsSig)
          : null;

      octx.save();
      if (visPoly && visPoly.length >= 3) {
        tracePolygonPath(octx, visPoly);
        octx.clip();
      }

      if (src.shape === 'cone') {
        const selfR = cell * 0.55;
        cutRadialLight(octx, src.x, src.y, selfR, 0.4, 0.9, 0.4);
        octx.beginPath();
        octx.arc(src.x, src.y, selfR, 0, Math.PI * 2);
        octx.fill();

        const half = src.angleRad / 2;
        cutRadialLight(
          octx,
          src.x,
          src.y,
          totalR,
          brightStop,
          brightR > 0 ? 1.0 : 0.62,
          0.56
        );
        octx.beginPath();
        octx.moveTo(src.x, src.y);
        octx.arc(src.x, src.y, totalR, src.dirRad - half, src.dirRad + half);
        octx.closePath();
        octx.fill();
      } else {
        cutRadialLight(
          octx,
          src.x,
          src.y,
          totalR,
          brightStop,
          brightR > 0 ? 1.0 : 0.62,
          0.56
        );
        octx.beginPath();
        octx.arc(src.x, src.y, totalR, 0, Math.PI * 2);
        octx.fill();
      }

      octx.restore();
    }

    octx.restore();

    ctx.save();
    ctx.drawImage(off, 0, 0, board.viewW, board.viewH);
    ctx.restore();
  }

  // 2. Brilhos sutis, tom frio da Visão no Escuro, paredes GM e ícones de portas/janelas
  const hasOpenings = (lighting.walls || []).some((w) => w.type === 'door' || w.type === 'window');
  const needsWorldOverlay =
    hasDarkness ||
    hasOpenings ||
    (isGmView && lighting.scope === 'partial' && lighting.zones.length > 0) ||
    (isGmView && lighting.walls.length > 0) ||
    Boolean(drawSession) ||
    Boolean(wallSession);

  if (!needsWorldOverlay) return;

  ctx.save();
  ctx.translate(board.camera.x, board.camera.y);
  ctx.scale(board.camera.zoom, board.camera.zoom);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, scene.width, scene.height);
  ctx.clip();

  if (hasDarkness) {
    if (!isGmView && dvs.length > 0) {
      for (const dv of dvs) {
        const visPoly =
          blockers.length > 0
            ? getCachedVisibilityPolygon(dv.x, dv.y, dv.radiusPx + 16, blockers, wallsSig)
            : null;
        ctx.save();
        if (visPoly && visPoly.length >= 3) {
          tracePolygonPath(ctx, visPoly);
          ctx.clip();
        }
        const g = ctx.createRadialGradient(dv.x, dv.y, 0, dv.x, dv.y, dv.radiusPx);
        g.addColorStop(0, 'rgba(148, 178, 214, 0.09)');
        g.addColorStop(0.8, 'rgba(120, 150, 190, 0.06)');
        g.addColorStop(1, 'rgba(120, 150, 190, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(dv.x, dv.y, dv.radiusPx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    for (const src of lights) {
      if (src.brightPx <= 0 && src.totalPx <= 0) continue;
      const glowR = src.brightPx > 0 ? src.brightPx : src.totalPx * 0.7;
      const visPoly =
        blockers.length > 0
          ? getCachedVisibilityPolygon(src.x, src.y, src.totalPx * 1.08 + 20, blockers, wallsSig)
          : null;
      ctx.save();
      if (visPoly && visPoly.length >= 3) {
        tracePolygonPath(ctx, visPoly);
        ctx.clip();
      }
      const g = ctx.createRadialGradient(src.x, src.y, 0, src.x, src.y, glowR);
      g.addColorStop(0, hexToRgba(src.color, 0.16));
      g.addColorStop(0.65, hexToRgba(src.color, 0.06));
      g.addColorStop(1, hexToRgba(src.color, 0));
      ctx.fillStyle = g;

      ctx.beginPath();
      if (src.shape === 'cone') {
        const half = src.angleRad / 2;
        ctx.moveTo(src.x, src.y);
        ctx.arc(src.x, src.y, glowR, src.dirRad - half, src.dirRad + half);
        ctx.closePath();
      } else {
        ctx.arc(src.x, src.y, glowR, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.restore();
    }

    if (isGmView) {
      const invZ = 1 / Math.max(0.25, board.camera.zoom);
      for (const src of lights) {
        const visPoly =
          blockers.length > 0
            ? getCachedVisibilityPolygon(src.x, src.y, src.totalPx * 1.08 + 20, blockers, wallsSig)
            : null;
        ctx.save();
        if (visPoly && visPoly.length >= 3) {
          tracePolygonPath(ctx, visPoly);
          ctx.clip();
        }
        ctx.strokeStyle = hexToRgba(src.color, 0.35);
        ctx.lineWidth = Math.max(1, 1.3 * invZ);
        ctx.setLineDash([6 * invZ, 5 * invZ]);
        ctx.beginPath();
        if (src.shape === 'cone') {
          const half = src.angleRad / 2;
          ctx.moveTo(src.x, src.y);
          ctx.arc(src.x, src.y, src.totalPx, src.dirRad - half, src.dirRad + half);
          ctx.closePath();
        } else {
          ctx.arc(src.x, src.y, src.totalPx, 0, Math.PI * 2);
        }
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // Contorno das Áreas Parciais (Mestre)
  if (isGmView && lighting.scope === 'partial' && lighting.zones.length > 0) {
    const invZ = 1 / Math.max(0.25, board.camera.zoom);
    lighting.zones.forEach((z, idx) => {
      ctx.save();
      ctx.beginPath();
      traceZonePath(ctx, z);
      if (lighting.mode === 'normal') {
        ctx.fillStyle = 'rgba(99, 102, 241, 0.12)';
        ctx.fill();
      }
      ctx.strokeStyle = lighting.mode === 'pitch' ? '#a855f7' : '#818cf8';
      ctx.lineWidth = Math.max(1.2, 1.8 * invZ);
      ctx.setLineDash([7 * invZ, 5 * invZ]);
      ctx.stroke();

      const anchor = getZoneLabelAnchor(z);
      ctx.setLineDash([]);
      ctx.font = `700 ${Math.max(10, 11 * invZ)}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = 'rgba(226, 232, 240, 0.9)';
      ctx.fillText(z.name || `Área ${idx + 1}`, anchor.x, anchor.y);
      ctx.restore();
    });
  }

  // Prévia ao vivo de Retângulo / Polígono (Área Parcial)
  if (drawSession && drawSession.sceneId === scene.id) {
    const invZ = 1 / Math.max(0.25, board.camera.zoom);
    ctx.save();
    ctx.strokeStyle = '#fbbf24';
    ctx.fillStyle = 'rgba(251, 191, 36, 0.18)';
    ctx.lineWidth = Math.max(1.4, 2 * invZ);
    ctx.setLineDash([6 * invZ, 4 * invZ]);

    if (drawSession.tool === 'rect' && drawSession.startWorld && drawSession.curWorld) {
      const rx = Math.min(drawSession.startWorld.x, drawSession.curWorld.x);
      const ry = Math.min(drawSession.startWorld.y, drawSession.curWorld.y);
      const rw = Math.abs(drawSession.curWorld.x - drawSession.startWorld.x);
      const rh = Math.abs(drawSession.curWorld.y - drawSession.startWorld.y);
      ctx.beginPath();
      ctx.rect(rx, ry, rw, rh);
      ctx.fill();
      ctx.stroke();
    } else if (drawSession.tool === 'poly' && drawSession.points.length > 0) {
      ctx.beginPath();
      ctx.moveTo(drawSession.points[0].x, drawSession.points[0].y);
      for (let i = 1; i < drawSession.points.length; i++) {
        ctx.lineTo(drawSession.points[i].x, drawSession.points[i].y);
      }
      if (drawSession.curWorld) {
        ctx.lineTo(drawSession.curWorld.x, drawSession.curWorld.y);
      }
      if (drawSession.points.length >= 3) ctx.fill();
      ctx.stroke();

      ctx.setLineDash([]);
      drawSession.points.forEach((pt, idx) => {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(4, 5 * invZ), 0, Math.PI * 2);
        ctx.fillStyle = idx === 0 ? '#10b981' : '#fbbf24';
        ctx.fill();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = Math.max(1, 1.4 * invZ);
        ctx.stroke();
      });
    }
    ctx.restore();
  }

  // Paredes, Portas, Janelas e prévia ao vivo (Mestre)
  if (isGmView) {
    drawGmWallsOverlay(ctx, board, scene, lighting);
  }

  ctx.restore(); // fim clip scene

  // Ícones interativos de Portas e Janelas
  if (hasOpenings) {
    drawInteractiveOpenings(ctx, board, scene, lighting, isGmView);
  }

  ctx.restore(); // fim transform câmera
}

// ========================================================
// FERRAMENTAS DE DESENHO DE ÁREA PARCIAL (MESTRE)
// ========================================================
function getOrCreateDrawBanner() {
  let el = document.getElementById('light-draw-banner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'light-draw-banner';
    el.className = 'pcat-place-banner light-draw-banner glass hidden';
    const stage = document.querySelector('.board-stage') || document.body;
    stage.appendChild(el);
  }
  return el;
}

function updateDrawBanner() {
  const banner = getOrCreateDrawBanner();
  if (!drawSession) {
    if (!wallSession) {
      banner.classList.add('hidden');
      banner.innerHTML = '';
    }
    return;
  }

  if (drawSession.tool === 'rect') {
    banner.innerHTML =
      '<span class="pcat-place-dot" style="background:#a855f7"></span>' +
      '<span class="pcat-place-text">Clique e arraste no mapa para marcar a <strong>Área Escura (Retângulo)</strong></span>' +
      '<button type="button" class="btn btn-danger-ghost btn-sm" id="ld-cancel">Cancelar</button>';
  } else {
    const ptsCount = drawSession.points.length;
    banner.innerHTML =
      '<span class="pcat-place-dot" style="background:#a855f7"></span>' +
      '<span class="pcat-place-text">Toque nos cantos do <strong>Polígono</strong> (' + ptsCount + ' ponto' + (ptsCount === 1 ? '' : 's') + ')</span>' +
      (ptsCount > 0 ? '<button type="button" class="btn btn-secondary btn-sm" id="ld-undo">Desfazer</button>' : '') +
      (ptsCount >= 3 ? '<button type="button" class="btn btn-primary btn-sm" id="ld-finish">Fechar Área</button>' : '') +
      '<button type="button" class="btn btn-danger-ghost btn-sm" id="ld-cancel">Cancelar</button>';
  }

  banner.classList.remove('hidden');

  const cancelBtn = banner.querySelector('#ld-cancel');
  if (cancelBtn) {
    cancelBtn.onclick = () => {
      cancelLightingDrawing();
      showToast('Desenho de área cancelado.');
    };
  }
  const undoBtn = banner.querySelector('#ld-undo');
  if (undoBtn) {
    undoBtn.onclick = () => {
      if (drawSession && drawSession.points.length > 0) {
        drawSession.points.pop();
        updateDrawBanner();
        drawSession.board?.requestRender();
      }
    };
  }
  const finishBtn = banner.querySelector('#ld-finish');
  if (finishBtn) {
    finishBtn.onclick = () => finishPolygonZone();
  }
}

export function cancelLightingDrawing() {
  const b = drawSession?.board;
  drawSession = null;
  if (b?.canvas && !wallSession) b.canvas.classList.remove('placing-pin');
  const banner = document.getElementById('light-draw-banner');
  if (banner && !wallSession) {
    banner.classList.add('hidden');
    banner.innerHTML = '';
  }
  if (b) b.requestRender();
}

function finalizeNewZone(zonePayload, board) {
  const scene = getActiveScene();
  if (!scene) return;
  const cur = normalizeSceneLighting(scene.lighting);
  if (cur.scope !== 'partial') {
    updateActiveLighting({ scope: 'partial' });
  }
  const autoDark = cur.mode === 'normal';
  if (autoDark) {
    updateActiveLighting({ mode: 'dark', scope: 'partial' });
  }
  addActiveLightingZone(zonePayload);
  cancelLightingDrawing();
  if (board) board.requestRender();
  showToast(
    autoDark
      ? 'Área escura criada (modo Escuro Total ativado)!'
      : 'Área escura adicionada ao mapa parcial!'
  );
}

function finishPolygonZone() {
  if (!drawSession || drawSession.tool !== 'poly') return;
  if (drawSession.points.length < 3) {
    showToast('Marque pelo menos 3 pontos para fechar a área.', 'error');
    return;
  }
  const pts = drawSession.points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
  const b = drawSession.board;
  finalizeNewZone({ type: 'poly', points: pts }, b);
}

function ensureLightingKeysBound() {
  if (escBound) return;
  escBound = true;
  window.addEventListener('keydown', (e) => {
    if (drawSession) {
      if (e.key === 'Escape') {
        cancelLightingDrawing();
        showToast('Desenho de área cancelado.');
      } else if (e.key === 'Enter' && drawSession.tool === 'poly' && drawSession.points.length >= 3) {
        finishPolygonZone();
      }
      return;
    }
    if (wallSession) {
      if (e.key === 'Escape') {
        cancelWallDrawing();
        showToast('Modo de paredes encerrado.');
      } else if (e.key === 'Enter' && wallSession.tool === 'wall' && wallSession.anchorWorld) {
        wallSession.anchorWorld = null;
        updateWallBanner();
        wallSession.board?.requestRender();
      }
    }
  });
}

export function startLightingZoneDrawing(tool, board) {
  const scene = getActiveScene();
  if (!scene || !board || state.role !== 'gm') return;

  if (drawSession && drawSession.tool === tool) {
    cancelLightingDrawing();
    return;
  }

  if (normalizeSceneLighting(scene.lighting).scope !== 'partial') {
    updateActiveLighting({ scope: 'partial' });
  }

  cancelWallDrawing();
  board.setPlacementMode(null);
  drawSession = {
    tool: tool === 'poly' ? 'poly' : 'rect',
    sceneId: scene.id,
    board,
    pointerId: null,
    startWorld: null,
    curWorld: null,
    points: []
  };
  board.canvas.classList.add('placing-pin');
  updateDrawBanner();
  board.requestRender();
  ensureLightingKeysBound();
}

export function handleLightingPointerDown(e, worldPos, board) {
  if (handleWallPointerDown(e, worldPos, board)) return true;
  if (!drawSession) return false;
  const scene = getActiveScene();
  if (!scene || drawSession.sceneId !== scene.id || state.role !== 'gm') {
    cancelLightingDrawing();
    return false;
  }

  const clamped = {
    x: Math.max(0, Math.min(scene.width, worldPos.x)),
    y: Math.max(0, Math.min(scene.height, worldPos.y))
  };

  if (drawSession.tool === 'rect') {
    drawSession.pointerId = e.pointerId;
    drawSession.startWorld = clamped;
    drawSession.curWorld = clamped;
    board.canvas.setPointerCapture?.(e.pointerId);
    board.requestRender();
    return true;
  }

  if (drawSession.tool === 'poly') {
    if (drawSession.points.length >= 3) {
      const first = drawSession.points[0];
      const screenDist =
        Math.hypot(clamped.x - first.x, clamped.y - first.y) * board.camera.zoom;
      if (screenDist <= 18) {
        finishPolygonZone();
        return true;
      }
    }
    drawSession.points.push(clamped);
    drawSession.curWorld = clamped;
    updateDrawBanner();
    board.requestRender();
    return true;
  }

  return false;
}

export function handleLightingPointerMove(e, worldPos, board) {
  if (handleWallPointerMove(e, worldPos, board)) return true;
  if (!drawSession) return false;
  const scene = getActiveScene();
  if (!scene || drawSession.sceneId !== scene.id) return false;

  const clamped = {
    x: Math.max(0, Math.min(scene.width, worldPos.x)),
    y: Math.max(0, Math.min(scene.height, worldPos.y))
  };

  if (drawSession.tool === 'rect') {
    if (drawSession.pointerId === e.pointerId && drawSession.startWorld) {
      drawSession.curWorld = clamped;
      board.requestRender();
    }
    return true;
  }

  if (drawSession.tool === 'poly') {
    drawSession.curWorld = clamped;
    if (drawSession.points.length > 0) board.requestRender();
    return false;
  }

  return false;
}

export function handleLightingPointerUp(e, worldPos, board) {
  if (handleWallPointerUp(e, worldPos, board)) return true;
  if (!drawSession) return false;
  if (drawSession.tool !== 'rect' || drawSession.pointerId !== e.pointerId) return false;

  const scene = getActiveScene();
  const start = drawSession.startWorld;
  const end = scene
    ? {
        x: Math.max(0, Math.min(scene.width, worldPos.x)),
        y: Math.max(0, Math.min(scene.height, worldPos.y))
      }
    : drawSession.curWorld;

  drawSession.pointerId = null;
  if (!start || !end) return true;

  const x = Math.round(Math.min(start.x, end.x));
  const y = Math.round(Math.min(start.y, end.y));
  const w = Math.round(Math.abs(end.x - start.x));
  const h = Math.round(Math.abs(end.y - start.y));

  if (w < 14 || h < 14) {
    drawSession.startWorld = null;
    drawSession.curWorld = null;
    board.requestRender();
    showToast('Arraste um pouco mais para criar a área escura.');
    return true;
  }

  finalizeNewZone({ type: 'rect', x, y, w, h }, board);
  return true;
}

// ========================================================
// PAINEL DE ILUMINAÇÃO NA BARRA LATERAL DO MESTRE
// ========================================================
export function bindLightingSidebar(board) {
  const sec = document.getElementById('sidebar-lighting-section');
  if (!sec) return;

  sec.querySelectorAll('[data-light-mode]').forEach((btn) => {
    btn.onclick = () => {
      updateActiveLighting({ mode: btn.dataset.lightMode });
      board.requestRender();
    };
  });

  sec.querySelectorAll('[data-light-scope]').forEach((btn) => {
    btn.onclick = () => {
      const nextScope = btn.dataset.lightScope;
      if (nextScope !== 'partial') cancelLightingDrawing();
      updateActiveLighting({ scope: nextScope });
      board.requestRender();
    };
  });

  const btnRect = document.getElementById('btn-light-draw-rect');
  if (btnRect) btnRect.onclick = () => startLightingZoneDrawing('rect', board);

  const btnPoly = document.getElementById('btn-light-draw-poly');
  if (btnPoly) btnPoly.onclick = () => startLightingZoneDrawing('poly', board);

  const btnClear = document.getElementById('btn-light-clear-zones');
  if (btnClear) {
    btnClear.onclick = () => {
      cancelLightingDrawing();
      clearActiveLightingZones();
      board.requestRender();
      showToast('Áreas parciais removidas.');
    };
  }

  const chkPreview = document.getElementById('chk-light-gm-preview');
  if (chkPreview) {
    chkPreview.checked = gmPreviewAsPlayer;
    chkPreview.onchange = () => {
      setGmPreviewAsPlayer(chkPreview.checked, board);
    };
  }

  bindWallSidebarControls(board);
}

export function syncLightingSidebar(board) {
  const scene = getActiveScene();
  if (!scene) return;

  if (drawSession && (drawSession.sceneId !== scene.id || state.role !== 'gm')) {
    cancelLightingDrawing();
  }
  if (wallSession && (wallSession.sceneId !== scene.id || state.role !== 'gm')) {
    cancelWallDrawing();
  }

  const sec = document.getElementById('sidebar-lighting-section');
  if (!sec) return;

  const lighting = normalizeSceneLighting(scene.lighting);

  sec.querySelectorAll('[data-light-mode]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.lightMode === lighting.mode);
  });

  sec.querySelectorAll('[data-light-scope]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.lightScope === lighting.scope);
  });

  const partialBox = document.getElementById('light-partial-controls');
  if (partialBox) {
    partialBox.classList.toggle('hidden', lighting.scope !== 'partial');
  }

  const btnRect = document.getElementById('btn-light-draw-rect');
  const btnPoly = document.getElementById('btn-light-draw-poly');
  if (btnRect) btnRect.classList.toggle('is-drawing', drawSession?.tool === 'rect');
  if (btnPoly) btnPoly.classList.toggle('is-drawing', drawSession?.tool === 'poly');

  const zonesList = document.getElementById('light-zones-list');
  const clearBtn = document.getElementById('btn-light-clear-zones');
  if (clearBtn) clearBtn.classList.toggle('hidden', lighting.zones.length === 0);

  if (zonesList) {
    zonesList.innerHTML = '';
    if (!lighting.zones.length) {
      zonesList.innerHTML =
        '<p class="hint-text" style="margin:0;">Nenhuma área marcada. Use Retângulo ou Polígono acima.</p>';
    } else {
      lighting.zones.forEach((z, idx) => {
        const row = document.createElement('div');
        row.className = 'light-zone-row';
        const kindLbl = z.type === 'poly' ? 'Polígono' : 'Retângulo';
        row.innerHTML =
          '<span class="light-zone-name"></span>' +
          '<span class="light-zone-kind">' + kindLbl + '</span>' +
          '<button type="button" class="mini-btn" title="Remover área">✕</button>';
        row.querySelector('.light-zone-name').textContent = z.name || `Área ${idx + 1}`;
        row.querySelector('.mini-btn').onclick = () => {
          removeActiveLightingZone(z.id);
          board?.requestRender();
        };
        zonesList.appendChild(row);
      });
    }
  }

  const chkPreview = document.getElementById('chk-light-gm-preview');
  if (chkPreview) chkPreview.checked = gmPreviewAsPlayer;

  const statusEl = document.getElementById('light-active-sources-hint');
  if (statusEl) {
    const activeLights = collectSceneLightSources(scene, 'gm');
    statusEl.textContent =
      activeLights.length > 0
        ? `${activeLights.length} fonte${activeLights.length === 1 ? '' : 's'} de luz acesa${activeLights.length === 1 ? '' : 's'} neste mapa.`
        : 'Nenhuma tocha ou lanterna acesa neste mapa.';
  }

  syncWallSidebarUI(lighting);
}

// ========================================================
// EQUIPAMENTOS DE LUZ SOLTOS NO CENÁRIO (DESENHO, SOLTAR E PEGAR)
// ========================================================
export function hitTestDroppedLight(worldX, worldY, scene) {
  const drops = scene?.droppedLights || [];
  if (!drops.length) return null;
  const { cell } = getPxPerMeter(scene);
  const hitR = Math.max(14, cell * 0.34);

  for (let i = drops.length - 1; i >= 0; i--) {
    const d = drops[i];
    if (Math.hypot(worldX - d.x, worldY - d.y) <= hitR) return d;
  }
  return null;
}

export function drawDroppedLights(ctx, scene, _zoom, role, timeMs = 0, onImageReady = null) {
  const drops = scene?.droppedLights || [];
  if (!drops.length) return;
  const { cell } = getPxPerMeter(scene);
  const r = Math.max(10, cell * 0.24);
  const t = timeMs / 1000;

  for (const drop of drops) {
    const cfg = getItemLightConfig(drop) || getItemLightConfig(drop.itemSnapshot);
    const color = cfg?.color || '#ffa940';
    const isLit = Boolean(drop.lit);
    const cx = drop.x;
    const cy = drop.y;

    ctx.save();

    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 0.85, r * 0.85, r * 0.34, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.fill();

    if (isLit) {
      const flick = cfg?.flicker ? 1 + Math.sin(t * 8.5 + cx * 0.03) * 0.09 : 1;
      const haloR = r * 1.95 * flick;
      const g = ctx.createRadialGradient(cx, cy, r * 0.15, cx, cy, haloR);
      g.addColorStop(0, hexToRgba(color, 0.65));
      g.addColorStop(0.55, hexToRgba(color, 0.24));
      g.addColorStop(1, hexToRgba(color, 0));
      ctx.beginPath();
      ctx.arc(cx, cy, haloR, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();
    }

    const mediaId = getCatalogItemImageId(drop) || getCatalogItemImageId(drop.itemSnapshot);
    const img = mediaId ? getCachedDropImage(mediaId, onImageReady) : null;

    if (img) {
      const box = r * 2.1;
      const scale = Math.min(box / img.width, box / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.save();
      if (isLit) {
        ctx.shadowColor = color;
        ctx.shadowBlur = r * 0.7;
      }
      ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
      ctx.restore();
    } else {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = isLit ? 'rgba(30, 22, 10, 0.92)' : 'rgba(15, 20, 30, 0.88)';
      ctx.fill();
      ctx.lineWidth = Math.max(1.2, r * 0.14);
      ctx.strokeStyle = isLit ? color : '#64748b';
      ctx.stroke();

      ctx.save();
      ctx.translate(cx, cy);
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.58);
      ctx.bezierCurveTo(r * 0.45, -r * 0.08, r * 0.42, r * 0.52, 0, r * 0.56);
      ctx.bezierCurveTo(-r * 0.42, r * 0.52, -r * 0.45, -r * 0.08, 0, -r * 0.58);
      ctx.fillStyle = isLit ? color : '#94a3b8';
      ctx.fill();
      ctx.restore();
    }

    if (drop.name) {
      const fs = Math.max(8, cell * 0.13);
      ctx.font = `600 ${fs}px Inter, system-ui, sans-serif`;
      const lbl = drop.name;
      const tw = ctx.measureText(lbl).width;
      const pw = tw + fs * 1.1;
      const ph = fs * 1.48;
      const px = cx - pw / 2;
      const py = cy + r * 1.05;

      ctx.beginPath();
      ctx.roundRect(px, py, pw, ph, ph / 2);
      ctx.fillStyle = 'rgba(10, 12, 18, 0.84)';
      ctx.fill();
      ctx.strokeStyle = isLit ? hexToRgba(color, 0.7) : 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = Math.max(0.8, cell * 0.015);
      ctx.stroke();

      ctx.fillStyle = isLit ? '#fef3c7' : '#cbd5e1';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lbl, cx, py + ph / 2 + fs * 0.04);
    }

    ctx.restore();
  }
}

export function dropLightItemToScene({ pin, sceneId, item, board = null }) {
  const scene = getSceneById(sceneId);
  if (!scene || !pin || !item) return null;

  const cfg = getItemLightConfig(item);
  if (!cfg) return null;

  if (!isItemEquippedInHand(pin, item)) {
    showToast('Equipe "' + item.name + '" em uma das mãos para soltar no cenário.', 'error');
    return null;
  }

  const wasLit = Boolean(item.lit);
  const wasHooded = Boolean(item.hooded);
  const dirDeg = Number.isFinite(Number(pin.lightAngle))
    ? Number(pin.lightAngle)
    : (FACING_ANGLES_DEG[pin.facing] ?? 90);

  let snapshot;
  try {
    snapshot = JSON.parse(JSON.stringify(item));
  } catch {
    snapshot = { ...item };
  }
  snapshot.qty = 1;
  snapshot.equipped = false;
  snapshot.lit = false;
  snapshot.slotType = 'hand';
  snapshot.hands = snapshot.hands || 1;

  unequipItemFromBody(pin, item.id);
  const qty = Math.max(1, Number(item.qty) || 1);
  if (qty > 1) {
    item.qty = qty - 1;
    item.lit = false;
  } else {
    pin.bag.items = (pin.bag?.items || []).filter((it) => it.id !== item.id);
  }

  updatePin(sceneId, pin.id, {
    bag: pin.bag,
    equipment: pin.equipment
  });

  const { cell } = getPxPerMeter(scene);
  const jitter = ((scene.droppedLights?.length || 0) % 4) * 8;
  const dropX = Math.max(20, Math.min(scene.width - 20, Math.round(pin.x + cell * 0.55 + jitter)));
  const dropY = Math.max(20, Math.min(scene.height - 20, Math.round(pin.y + cell * 0.25 + jitter)));

  const created = addDroppedLight(sceneId, {
    x: dropX,
    y: dropY,
    name: item.name || 'Fonte de Luz',
    catalogId: item.catalogId || null,
    imageId: getCatalogItemImageId(item) || null,
    light: cfg,
    lit: wasLit,
    hooded: wasHooded,
    angle: dirDeg,
    droppedByPinId: pin.id,
    itemSnapshot: snapshot
  });

    if (created) {
    window.dispatchEvent(
      new CustomEvent('vtt:dropped-light-sync', {
        detail: { action: 'add', sceneId, drop: created }
      })
    );
  }
  window.dispatchEvent(new CustomEvent('vtt:bag-updated', { detail: { sceneId, pinId: pin.id } }));
  if (board) board.requestRender();
  showToast(
    '"' + item.name + '" solta no cenário' + (wasLit ? ' (iluminando o local)!' : ' (apagada).')
  );
  return created;
}

let activeDroppedLightClose = null;

function getOrCreateDroppedLightPopover() {
  let el = document.getElementById('dropped-light-popover');
  if (!el) {
    el = document.createElement('div');
    el.id = 'dropped-light-popover';
    el.className = 'dropped-light-popover glass hidden';
    el.setAttribute('aria-hidden', 'true');
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.body.appendChild(el);
  }
  return el;
}

export function openDroppedLightModal({ drop, sceneId, board = null }) {
  if (typeof activeDroppedLightClose === 'function') activeDroppedLightClose();
  const scene = getSceneById(sceneId);
  const pop = getOrCreateDroppedLightPopover();
  if (!scene || !drop || !pop) return;

  const isGM = state.role === 'gm';
  const cfg = getItemLightConfig(drop) || getItemLightConfig(drop.itemSnapshot);
  const chars = (scene.pins || []).filter((p) => p.type === 'player' || p.type === 'npc');

  const defaultReceiver =
    (!isGM && state.activePlayerPinId && chars.find((p) => p.id === state.activePlayerPinId)) ||
    chars.find((p) => p.id === drop.droppedByPinId) ||
    chars.find((p) => p.id === state.selectedPinId) ||
    chars[0] ||
    null;

  const positionNearDrop = (live) => {
    const rect = board?.canvas?.getBoundingClientRect();
    const screenPt = board?.worldToScreen ? board.worldToScreen(live.x, live.y) : { x: 240, y: 200 };
    const anchorX = (rect ? rect.left : 0) + screenPt.x;
    const anchorY = (rect ? rect.top : 0) + screenPt.y;
    const w = pop.offsetWidth || 256;
    const h = pop.offsetHeight || 140;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, Math.round(anchorX - w / 2)));
    let top = Math.round(anchorY - h - 22);
    if (top < 62) top = Math.min(window.innerHeight - h - 8, Math.round(anchorY + 22));
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
  };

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
    if (activeDroppedLightClose === close) activeDroppedLightClose = null;
  };
  activeDroppedLightClose = close;

  const render = () => {
    const live = getSceneById(sceneId)?.droppedLights?.find((d) => d.id === drop.id);
    if (!live) {
      close();
      return;
    }

    const isLit = Boolean(live.lit);
    const rangeTxt = cfg ? formatLightLabel(cfg) : 'Luz';
    const isCone = cfg?.shape === 'cone';
    const hasHood = Boolean(cfg?.hoodedDim);

    const gmPickerHtml =
      isGM && chars.length > 0
        ? '<label class="field" style="gap:3px;">' +
            '<span style="font-size:10.5px;">Pegar para:</span>' +
            '<select class="modal-select" id="dl-receiver-sel">' +
              chars
                .map(
                  (c) =>
                    '<option value="' +
                    c.id +
                    '"' +
                    (defaultReceiver && defaultReceiver.id === c.id ? ' selected' : '') +
                    '>' +
                    (c.name || 'Personagem') +
                    '</option>'
                )
                .join('') +
            '</select>' +
          '</label>'
        : '';

    pop.innerHTML =
      '<div class="dl-pop-head">' +
        '<div class="dl-pop-title">' +
          '<strong id="dl-title"></strong>' +
          '<div class="pin-badges">' +
            '<span class="mini-badge">' + rangeTxt + '</span>' +
            '<span class="mini-badge ' + (isLit ? 'badge-ally' : '') + '">' + (isLit ? 'Acesa' : 'Apagada') + '</span>' +
          '</div>' +
        '</div>' +
        '<button type="button" class="mini-btn" id="dl-close" title="Fechar">✕</button>' +
      '</div>' +

      '<div class="dl-pop-actions">' +
        '<button type="button" class="btn ' + (isLit ? 'btn-secondary' : 'btn-primary') + ' btn-sm" id="dl-toggle-lit">' +
          (isLit ? 'Apagar' : 'Acender') +
        '</button>' +
        (isCone
          ? '<button type="button" class="btn btn-secondary btn-sm" id="dl-rotate">↻ 45°</button>'
          : '') +
        (hasHood && isLit
          ? '<button type="button" class="btn btn-secondary btn-sm" id="dl-hood">' + (live.hooded ? 'Capuz ↑' : 'Capuz ↓') + '</button>'
          : '') +
        '<button type="button" class="btn btn-primary btn-sm" id="dl-pickup">Pegar</button>' +
        (isGM ? '<button type="button" class="btn btn-danger-ghost btn-sm" id="dl-delete">Excluir</button>' : '') +
      '</div>' +

      gmPickerHtml;

    pop.querySelector('#dl-title').textContent = live.name || 'Fonte de Luz';
    pop.classList.remove('hidden');
    pop.setAttribute('aria-hidden', 'false');
    positionNearDrop(live);

    pop.querySelector('#dl-close').onclick = close;

        pop.querySelector('#dl-toggle-lit').onclick = () => {
      const nextLit = !live.lit;
      updateDroppedLight(sceneId, live.id, { lit: nextLit });
      window.dispatchEvent(
        new CustomEvent('vtt:dropped-light-sync', {
          detail: { action: 'update', sceneId, dropId: live.id, patch: { lit: nextLit } }
        })
      );
      if (board) board.requestRender();
      render();
    };

    const rotBtn = pop.querySelector('#dl-rotate');
    if (rotBtn) {
      rotBtn.onclick = () => {
        const cur = Number.isFinite(Number(live.angle)) ? Number(live.angle) : 90;
        const nextAngle = (cur + 45) % 360;
        updateDroppedLight(sceneId, live.id, { angle: nextAngle });
        window.dispatchEvent(
          new CustomEvent('vtt:dropped-light-sync', {
            detail: { action: 'update', sceneId, dropId: live.id, patch: { angle: nextAngle } }
          })
        );
        if (board) board.requestRender();
      };
    }

    const hoodBtn = pop.querySelector('#dl-hood');
    if (hoodBtn) {
      hoodBtn.onclick = () => {
        const nextHooded = !live.hooded;
        updateDroppedLight(sceneId, live.id, { hooded: nextHooded });
        window.dispatchEvent(
          new CustomEvent('vtt:dropped-light-sync', {
            detail: { action: 'update', sceneId, dropId: live.id, patch: { hooded: nextHooded } }
          })
        );
        if (board) board.requestRender();
        render();
      };
    }

    const delBtn = pop.querySelector('#dl-delete');
    if (delBtn) {
      delBtn.onclick = () => {
        removeDroppedLight(sceneId, live.id);
        close();
        if (board) board.requestRender();
        showToast('"' + live.name + '" removida do cenário.');
      };
    }

    pop.querySelector('#dl-pickup').onclick = () => {
      const receiverId = isGM
        ? pop.querySelector('#dl-receiver-sel')?.value
        : state.activePlayerPinId;
      const targetPin = (getSceneById(sceneId)?.pins || []).find((p) => p.id === receiverId);

      if (!targetPin) {
        showToast(
          isGM
            ? 'Nenhum personagem neste mapa para pegar o item.'
            : 'Assuma seu personagem antes de pegar o item do chão.',
          'error'
        );
        return;
      }

      if (!targetPin.bag) {
        targetPin.bag = { coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [] };
      }
      if (!Array.isArray(targetPin.bag.items)) targetPin.bag.items = [];
      const eq = ensureEquipmentMap(targetPin);

      const snap = live.itemSnapshot
        ? JSON.parse(JSON.stringify(live.itemSnapshot))
        : {
            name: live.name || 'Fonte de Luz',
            catalogId: live.catalogId || null,
            imageId: live.imageId || null,
            category: 'gear',
            slotType: 'hand',
            hands: 1,
            light: cfg
          };

      const restored = {
        ...snap,
        id: 'item_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        qty: 1,
        slotType: 'hand',
        hands: snap.hands || 1,
        light: cfg || snap.light || null,
        hooded: Boolean(live.hooded),
        lit: false,
        equipped: false
      };

      const freeHand = !eq.rightHand ? 'rightHand' : !eq.leftHand ? 'leftHand' : null;
      targetPin.bag.items.push(restored);

      let msg;
      if (freeHand) {
        const res = equipItemToBodySlot(targetPin, restored.id, freeHand);
        if (res?.ok) {
          restored.lit = Boolean(live.lit);
          msg =
            '"' +
            restored.name +
            '" pega na ' +
            (freeHand === 'rightHand' ? 'Mão Direita' : 'Mão Esquerda') +
            (restored.lit ? ' (acesa)!' : '.');
        } else {
          msg = '"' + restored.name + '" guardada na mochila.';
        }
      } else {
        msg =
          '"' +
          restored.name +
          '" guardada na mochila' +
          (live.lit ? ' (apagada, pois as duas mãos estão ocupadas).' : '.');
      }

      updatePin(sceneId, targetPin.id, {
        bag: targetPin.bag,
        equipment: targetPin.equipment
      });
      removeDroppedLight(sceneId, live.id);
      window.dispatchEvent(
        new CustomEvent('vtt:dropped-light-sync', {
          detail: { action: 'remove', sceneId, dropId: live.id, dropName: live.name || 'Fonte de Luz' }
        })
      );
      window.dispatchEvent(
        new CustomEvent('vtt:bag-updated', { detail: { sceneId, pinId: targetPin.id } })
      );
      close();
      if (board) board.requestRender();
      showToast(msg);
    };
  };

  render();

  setTimeout(() => {
    if (activeDroppedLightClose === close) {
      window.addEventListener('pointerdown', onOutsideDown);
      window.addEventListener('keydown', onKeyDown);
    }
  }, 0);
}

// ========================================================
// PAREDES, PORTAS E JANELAS — DESENHO, IMÃ, AUTO-CORTE E COLISÃO
// ========================================================
function pointToSegmentInfo(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) {
    return { dist: Math.hypot(px - x1, py - y1), t: 0, x: x1, y: y1, len: 0 };
  }
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return { dist: Math.hypot(px - cx, py - cy), t, x: cx, y: cy, len: Math.sqrt(lenSq) };
}

function findSnapPoint(worldPos, scene, zoom) {
  if (!wallSnapEnabled || !scene) return null;
  const walls = normalizeSceneLighting(scene.lighting).walls;
  const maxDist = 14 / Math.max(0.25, zoom || 1);
  let best = null;
  let bestDist = maxDist;

  for (const w of walls) {
    const d1 = Math.hypot(worldPos.x - w.x1, worldPos.y - w.y1);
    if (d1 < bestDist) {
      bestDist = d1;
      best = { x: w.x1, y: w.y1 };
    }
    const d2 = Math.hypot(worldPos.x - w.x2, worldPos.y - w.y2);
    if (d2 < bestDist) {
      bestDist = d2;
      best = { x: w.x2, y: w.y2 };
    }
  }
  return best;
}

function findClosestWall(worldPos, walls, maxWorldDist, onlyType = null) {
  let best = null;
  let bestInfo = null;
  let bestDist = maxWorldDist;

  for (const w of walls || []) {
    if (onlyType && w.type !== onlyType) continue;
    const info = pointToSegmentInfo(worldPos.x, worldPos.y, w.x1, w.y1, w.x2, w.y2);
    if (info.dist < bestDist) {
      bestDist = info.dist;
      best = w;
      bestInfo = info;
    }
  }
  return best ? { wall: best, info: bestInfo } : null;
}

function splitWallWithOpening(scene, wallId, clickWorld, openingType) {
  const lighting = normalizeSceneLighting(scene.lighting);
  const idx = lighting.walls.findIndex((w) => w.id === wallId);
  if (idx < 0) return false;

  const target = lighting.walls[idx];
  const info = pointToSegmentInfo(
    clickWorld.x,
    clickWorld.y,
    target.x1,
    target.y1,
    target.x2,
    target.y2
  );
  if (info.len < 12) return false;

  const { cell } = getPxPerMeter(scene);
  const ux = (target.x2 - target.x1) / info.len;
  const uy = (target.y2 - target.y1) / info.len;

  const openWidth = Math.min(cell, info.len * 0.92);
  const half = openWidth / 2;
  const projDist = info.t * info.len;
  const centerDist = Math.max(half, Math.min(info.len - half, projDist));
  const d1 = centerDist - half;
  const d2 = centerDist + half;

  const p1x = Math.round(target.x1 + ux * d1);
  const p1y = Math.round(target.y1 + uy * d1);
  const p2x = Math.round(target.x1 + ux * d2);
  const p2y = Math.round(target.y1 + uy * d2);

  const pieces = [];
  if (d1 > 8) {
    pieces.push({
      id: `lw_${Date.now()}_a_${Math.random().toString(36).slice(2, 5)}`,
      type: 'wall',
      x1: target.x1,
      y1: target.y1,
      x2: p1x,
      y2: p1y,
      open: false,
      locked: false
    });
  }

  pieces.push({
    id: `lw_${Date.now()}_o_${Math.random().toString(36).slice(2, 5)}`,
    type: openingType,
    x1: d1 > 8 ? p1x : target.x1,
    y1: d1 > 8 ? p1y : target.y1,
    x2: info.len - d2 > 8 ? p2x : target.x2,
    y2: info.len - d2 > 8 ? p2y : target.y2,
    open: false,
    locked: false
  });

  if (info.len - d2 > 8) {
    pieces.push({
      id: `lw_${Date.now()}_b_${Math.random().toString(36).slice(2, 5)}`,
      type: 'wall',
      x1: p2x,
      y1: p2y,
      x2: target.x2,
      y2: target.y2,
      open: false,
      locked: false
    });
  }

  const nextWalls = [...lighting.walls];
  nextWalls.splice(idx, 1, ...pieces);
  setActiveLightingWalls(nextWalls);
  return true;
}

function updateWallBanner() {
  const banner = getOrCreateDrawBanner();
  if (!wallSession) {
    if (!drawSession) {
      banner.classList.add('hidden');
      banner.innerHTML = '';
    }
    return;
  }

  const tool = wallSession.tool;
  const dotColor =
    tool === 'wall'
      ? '#f97316'
      : tool === 'door'
      ? '#eab308'
      : tool === 'window'
      ? '#38bdf8'
      : '#ef4444';

  if (tool === 'wall') {
    const hasAnchor = Boolean(wallSession.anchorWorld);
    banner.innerHTML =
      '<span class="pcat-place-dot" style="background:' + dotColor + '"></span>' +
      '<span class="pcat-place-text">' +
        (hasAnchor
          ? 'Clique no próximo ponto para continuar a <strong>Parede</strong>'
          : 'Clique no mapa para iniciar uma <strong>Parede</strong>') +
      '</span>' +
      (hasAnchor ? '<button type="button" class="btn btn-secondary btn-sm" id="lw-break">Nova Linha</button>' : '') +
      '<button type="button" class="btn btn-primary btn-sm" id="lw-done">Concluir</button>';
  } else if (tool === 'door' || tool === 'window') {
    const lbl = tool === 'door' ? 'Porta' : 'Janela';
    banner.innerHTML =
      '<span class="pcat-place-dot" style="background:' + dotColor + '"></span>' +
      '<span class="pcat-place-text">Clique sobre uma parede para cortar uma <strong>' + lbl + '</strong> (ou arraste livre)</span>' +
      '<button type="button" class="btn btn-primary btn-sm" id="lw-done">Concluir</button>';
  } else {
    banner.innerHTML =
      '<span class="pcat-place-dot" style="background:' + dotColor + '"></span>' +
      '<span class="pcat-place-text">Clique em qualquer <strong>Parede, Porta ou Janela</strong> para apagar</span>' +
      '<button type="button" class="btn btn-primary btn-sm" id="lw-done">Concluir</button>';
  }

  banner.classList.remove('hidden');

  const breakBtn = banner.querySelector('#lw-break');
  if (breakBtn) {
    breakBtn.onclick = () => {
      if (wallSession) {
        wallSession.anchorWorld = null;
        updateWallBanner();
        wallSession.board?.requestRender();
      }
    };
  }
  const doneBtn = banner.querySelector('#lw-done');
  if (doneBtn) {
    doneBtn.onclick = () => cancelWallDrawing();
  }
}

export function cancelWallDrawing() {
  const b = wallSession?.board;
  wallSession = null;
  if (b?.canvas && !drawSession) b.canvas.classList.remove('placing-pin');
  const banner = document.getElementById('light-draw-banner');
  if (banner && !drawSession) {
    banner.classList.add('hidden');
    banner.innerHTML = '';
  }
  const sc = getActiveScene();
  if (sc) syncWallSidebarUI(normalizeSceneLighting(sc.lighting));
  if (b) b.requestRender();
}

export function startWallDrawing(tool, board) {
  const scene = getActiveScene();
  if (!scene || !board || state.role !== 'gm') return;

  if (wallSession && wallSession.tool === tool) {
    cancelWallDrawing();
    return;
  }

  cancelLightingDrawing();
  board.setPlacementMode(null);

  wallSession = {
    tool,
    sceneId: scene.id,
    board,
    pointerId: null,
    anchorWorld: null,
    startWorld: null,
    curWorld: null,
    rawClickWorld: null,
    snapPoint: null,
    hitWallId: null,
    hoverWallId: null
  };

  board.canvas.classList.add('placing-pin');
  updateWallBanner();
  syncWallSidebarUI(normalizeSceneLighting(scene.lighting));
  board.requestRender();
  ensureLightingKeysBound();
}

function handleWallPointerDown(e, worldPos, board) {
  if (!wallSession) return false;
  const scene = getActiveScene();
  if (!scene || wallSession.sceneId !== scene.id || state.role !== 'gm') {
    cancelWallDrawing();
    return false;
  }

  const clamped = {
    x: Math.max(0, Math.min(scene.width, worldPos.x)),
    y: Math.max(0, Math.min(scene.height, worldPos.y))
  };
  const lighting = normalizeSceneLighting(scene.lighting);

  if (wallSession.tool === 'erase') {
    const hit = findClosestWall(clamped, lighting.walls, 15 / Math.max(0.25, board.camera.zoom));
    if (hit) {
      removeActiveLightingWall(hit.wall.id);
      wallSession.hoverWallId = null;
      board.requestRender();
      showToast('Segmento removido.');
    }
    return true;
  }

  const snap = findSnapPoint(clamped, scene, board.camera.zoom);
  const pt = snap || clamped;

  if (wallSession.tool === 'wall') {
    if (!wallSession.anchorWorld) {
      wallSession.anchorWorld = pt;
      wallSession.curWorld = pt;
      wallSession.snapPoint = snap;
      updateWallBanner();
      board.requestRender();
      return true;
    }

    const dist = Math.hypot(pt.x - wallSession.anchorWorld.x, pt.y - wallSession.anchorWorld.y);
    if (dist >= 6) {
      addActiveLightingWall({
        type: 'wall',
        x1: wallSession.anchorWorld.x,
        y1: wallSession.anchorWorld.y,
        x2: pt.x,
        y2: pt.y
      });
      wallSession.anchorWorld = pt;
      wallSession.curWorld = pt;
      wallSession.snapPoint = snap;
      updateWallBanner();
      board.requestRender();
    }
    return true;
  }

  if (wallSession.tool === 'door' || wallSession.tool === 'window') {
    const hitWall = findClosestWall(
      clamped,
      lighting.walls,
      16 / Math.max(0.25, board.camera.zoom),
      'wall'
    );
    wallSession.pointerId = e.pointerId;
    wallSession.startWorld = snap || clamped;
    wallSession.curWorld = snap || clamped;
    wallSession.rawClickWorld = clamped;
    wallSession.hitWallId = hitWall ? hitWall.wall.id : null;
    board.canvas.setPointerCapture?.(e.pointerId);
    board.requestRender();
    return true;
  }

  return false;
}

function handleWallPointerMove(e, worldPos, board) {
  if (!wallSession) return false;
  const scene = getActiveScene();
  if (!scene || wallSession.sceneId !== scene.id) return false;

  const clamped = {
    x: Math.max(0, Math.min(scene.width, worldPos.x)),
    y: Math.max(0, Math.min(scene.height, worldPos.y))
  };
  const lighting = normalizeSceneLighting(scene.lighting);

  if (wallSession.tool === 'erase') {
    const hit = findClosestWall(clamped, lighting.walls, 15 / Math.max(0.25, board.camera.zoom));
    const nextHover = hit ? hit.wall.id : null;
    if (nextHover !== wallSession.hoverWallId) {
      wallSession.hoverWallId = nextHover;
      board.requestRender();
    }
    return false;
  }

  const snap = findSnapPoint(clamped, scene, board.camera.zoom);
  wallSession.snapPoint = snap;
  wallSession.curWorld = snap || clamped;

  if (wallSession.tool === 'wall') {
    board.requestRender();
    return false;
  }

  if (wallSession.tool === 'door' || wallSession.tool === 'window') {
    if (wallSession.pointerId === e.pointerId) {
      board.requestRender();
      return true;
    }
    board.requestRender();
    return false;
  }

  return false;
}

function handleWallPointerUp(e, worldPos, board) {
  if (!wallSession) return false;
  if (wallSession.tool !== 'door' && wallSession.tool !== 'window') return false;
  if (wallSession.pointerId !== e.pointerId) return false;

  const scene = getActiveScene();
  const start = wallSession.startWorld;
  const rawClick = wallSession.rawClickWorld || start;
  const hitWallId = wallSession.hitWallId;

  const clamped = scene
    ? {
        x: Math.max(0, Math.min(scene.width, worldPos.x)),
        y: Math.max(0, Math.min(scene.height, worldPos.y))
      }
    : wallSession.curWorld;

  const snap = scene ? findSnapPoint(clamped, scene, board.camera.zoom) : null;
  const end = snap || clamped;

  wallSession.pointerId = null;
  wallSession.startWorld = null;
  wallSession.hitWallId = null;
  wallSession.rawClickWorld = null;

  if (!scene || !start || !end) {
    board.requestRender();
    return true;
  }

  const screenDrag = Math.hypot(end.x - start.x, end.y - start.y) * board.camera.zoom;
  const lbl = wallSession.tool === 'door' ? 'Porta' : 'Janela';

  if (screenDrag < 12 && hitWallId) {
    const ok = splitWallWithOpening(scene, hitWallId, rawClick, wallSession.tool);
    if (ok) {
      showToast(lbl + ' inserida na parede!');
    }
  } else if (screenDrag >= 12) {
    addActiveLightingWall({
      type: wallSession.tool,
      x1: start.x,
      y1: start.y,
      x2: end.x,
      y2: end.y,
      open: false,
      locked: false
    });
    showToast(lbl + ' criada!');
  } else {
    showToast('Clique sobre uma parede existente ou arraste para desenhar a ' + lbl.toLowerCase() + '.');
  }

  board.requestRender();
  return true;
}

function drawGmWallsOverlay(ctx, board, scene, lighting) {
  const walls = lighting.walls || [];
  const invZ = 1 / Math.max(0.25, board.camera.zoom);
  const lineW = Math.max(2, 3.2 * invZ);

  for (const w of walls) {
    const isEraseHover = wallSession?.tool === 'erase' && wallSession.hoverWallId === w.id;
    const strokeCol = isEraseHover
      ? '#ef4444'
      : w.type === 'door'
      ? '#eab308'
      : w.type === 'window'
      ? '#38bdf8'
      : '#f97316';

    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = isEraseHover ? lineW * 1.6 : lineW;
    if (isEraseHover) {
      ctx.shadowColor = '#ef4444';
      ctx.shadowBlur = 8 * invZ;
    }
    if ((w.type === 'door' || w.type === 'window') && w.open) {
      ctx.setLineDash([6 * invZ, 5 * invZ]);
      ctx.globalAlpha = 0.65;
    }
    ctx.beginPath();
    ctx.moveTo(w.x1, w.y1);
    ctx.lineTo(w.x2, w.y2);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.shadowBlur = 0;
    const dotR = Math.max(2.6, 3.4 * invZ);
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = Math.max(1, 1.4 * invZ);
    for (const [px, py] of [[w.x1, w.y1], [w.x2, w.y2]]) {
      ctx.beginPath();
      ctx.arc(px, py, dotR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  if (wallSession && wallSession.sceneId === scene.id) {
    const tool = wallSession.tool;
    const prevCol =
      tool === 'door' ? '#eab308' : tool === 'window' ? '#38bdf8' : '#f97316';

    const pStart = tool === 'wall' ? wallSession.anchorWorld : wallSession.startWorld;
    const pEnd = wallSession.curWorld;

    if (pStart && pEnd) {
      ctx.save();
      ctx.strokeStyle = prevCol;
      ctx.lineWidth = lineW;
      ctx.setLineDash([6 * invZ, 4 * invZ]);
      ctx.beginPath();
      ctx.moveTo(pStart.x, pStart.y);
      ctx.lineTo(pEnd.x, pEnd.y);
      ctx.stroke();
      ctx.restore();
    }

    if (wallSession.snapPoint && tool !== 'erase') {
      ctx.save();
      ctx.beginPath();
      ctx.arc(wallSession.snapPoint.x, wallSession.snapPoint.y, Math.max(6, 7.5 * invZ), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(16, 185, 129, 0.28)';
      ctx.fill();
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = Math.max(1.5, 2 * invZ);
      ctx.stroke();
      ctx.restore();
    }
  }
}

// ========================================================
// BLOQUEIO DE MOVIMENTO EM PAREDES E PORTAS/JANELAS FECHADAS
// ========================================================
function segmentIntersectT(ax, ay, bx, by, cx, cy, dx, dy) {
  const rx = bx - ax;
  const ry = by - ay;
  const sx = dx - cx;
  const sy = dy - cy;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-8) return null;
  const qpx = cx - ax;
  const qpy = cy - ay;
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * ry - qpy * rx) / denom;
  if (t >= 0 && t <= 1 && u >= -0.002 && u <= 1.002) {
    return t;
  }
  return null;
}

function getBlockingWalls(scene) {
  const lighting = normalizeSceneLighting(scene?.lighting);
  if (!lighting.blockMovement || !lighting.walls.length) return [];
  return lighting.walls.filter((w) => w.type === 'wall' || !w.open);
}

function findFirstBlockingHit(ax, ay, bx, by, blockers) {
  let minT = Infinity;
  let hitWall = null;
  for (const w of blockers) {
    const t = segmentIntersectT(ax, ay, bx, by, w.x1, w.y1, w.x2, w.y2);
    if (t !== null && t < minT) {
      minT = t;
      hitWall = w;
    }
  }
  return hitWall ? { t: minT, wall: hitWall } : null;
}

export function constrainMovementByWalls(scene, fromX, fromY, toX, toY) {
  if (state.role === 'gm' || !scene) {
    return { x: toX, y: toY, blocked: false };
  }

  const blockers = getBlockingWalls(scene);
  if (!blockers.length) {
    return { x: toX, y: toY, blocked: false };
  }

  const dx = toX - fromX;
  const dy = toY - fromY;
  const moveDist = Math.hypot(dx, dy);
  if (moveDist < 0.01) {
    return { x: fromX, y: fromY, blocked: false };
  }

  const pad = 4;
  const hit = findFirstBlockingHit(fromX, fromY, toX, toY, blockers);

  if (!hit) {
    for (const w of blockers) {
      const dTo = pointToSegmentInfo(toX, toY, w.x1, w.y1, w.x2, w.y2).dist;
      if (dTo < pad) {
        const dFrom = pointToSegmentInfo(fromX, fromY, w.x1, w.y1, w.x2, w.y2).dist;
        if (dTo < dFrom) {
          return { x: fromX, y: fromY, blocked: true };
        }
      }
    }
    return { x: toX, y: toY, blocked: false };
  }

  const safeT = Math.max(0, hit.t - pad / moveDist);
  const stopX = fromX + dx * safeT;
  const stopY = fromY + dy * safeT;

  const wx = hit.wall.x2 - hit.wall.x1;
  const wy = hit.wall.y2 - hit.wall.y1;
  const wLen = Math.hypot(wx, wy);
  if (wLen > 1) {
    const tx = wx / wLen;
    const ty = wy / wLen;
    const remX = toX - stopX;
    const remY = toY - stopY;
    const proj = remX * tx + remY * ty;
    const slideX = Math.max(0, Math.min(scene.width, stopX + tx * proj));
    const slideY = Math.max(0, Math.min(scene.height, stopY + ty * proj));

    const slideHit = findFirstBlockingHit(stopX, stopY, slideX, slideY, blockers);
    if (!slideHit) {
      const tooClose = blockers.some((w) => {
        const dSlide = pointToSegmentInfo(slideX, slideY, w.x1, w.y1, w.x2, w.y2).dist;
        const dStop = pointToSegmentInfo(stopX, stopY, w.x1, w.y1, w.x2, w.y2).dist;
        return dSlide < pad * 0.8 && dSlide < dStop;
      });
      if (!tooClose) {
        return { x: slideX, y: slideY, blocked: true };
      }
    }
  }

  return { x: stopX, y: stopY, blocked: true };
}

function bindWallSidebarControls(board) {
  const submenu = document.getElementById('light-walls-submenu');
  if (!submenu) return;

  submenu.querySelectorAll('[data-wall-tool]').forEach((btn) => {
    btn.onclick = () => startWallDrawing(btn.dataset.wallTool, board);
  });

  const chkSnap = document.getElementById('chk-wall-snap');
  if (chkSnap) {
    chkSnap.checked = wallSnapEnabled;
    chkSnap.onchange = () => {
      wallSnapEnabled = chkSnap.checked;
    };
  }

  const chkBlock = document.getElementById('chk-wall-block-move');
  if (chkBlock) {
    chkBlock.onchange = () => {
      updateActiveLighting({ blockMovement: chkBlock.checked });
      showToast(
        chkBlock.checked
          ? 'Bloqueio de passagem em paredes e portas fechadas ativado.'
          : 'Passagem livre em paredes ativada.'
      );
    };
  }

  const btnClear = document.getElementById('btn-light-clear-walls');
  if (btnClear) {
    btnClear.onclick = async () => {
      const ok = await showModalConfirm({
        title: 'Limpar Paredes do Mapa',
        message: 'Remover todas as paredes, portas e janelas deste mapa?',
        confirmText: 'Limpar Tudo'
      });
      if (ok) {
        cancelWallDrawing();
        clearActiveLightingWalls();
        board.requestRender();
        showToast('Paredes removidas deste mapa.');
      }
    };
  }
}

function syncWallSidebarUI(lighting) {
  const submenu = document.getElementById('light-walls-submenu');
  if (!submenu || !lighting) return;

  const countEl = document.getElementById('light-walls-count');
  if (countEl) countEl.textContent = String((lighting.walls || []).length);

  submenu.querySelectorAll('[data-wall-tool]').forEach((btn) => {
    btn.classList.toggle('is-drawing', wallSession?.tool === btn.dataset.wallTool);
  });

  const chkSnap = document.getElementById('chk-wall-snap');
  if (chkSnap) chkSnap.checked = wallSnapEnabled;

  const chkBlock = document.getElementById('chk-wall-block-move');
  if (chkBlock) chkBlock.checked = lighting.blockMovement !== false;

  const btnClear = document.getElementById('btn-light-clear-walls');
  if (btnClear) btnClear.classList.toggle('hidden', (lighting.walls || []).length === 0);
}

// ========================================================
// RAYCASTING 2D (SOMBRAS EM PAREDES & FEIXES EM PORTAS/JANELAS)
// ========================================================
let cachedWallsSig = '';
const visPolyCache = new Map();

function getLightBlockingWalls(scene) {
  const lighting = normalizeSceneLighting(scene?.lighting);
  if (!lighting.walls.length) return [];
  return lighting.walls.filter((w) => w.type === 'wall' || !w.open);
}

function getWallsSignature(scene, blockers) {
  if (!blockers.length) return '';
  let sig = (scene?.id || '') + '|' + blockers.length + '|';
  for (let i = 0; i < blockers.length; i++) {
    const w = blockers[i];
    sig += w.x1 + ',' + w.y1 + ',' + w.x2 + ',' + w.y2 + ';';
  }
  return sig;
}

function tracePolygonPath(ctx, poly) {
  ctx.beginPath();
  ctx.moveTo(poly[0].x, poly[0].y);
  for (let i = 1; i < poly.length; i++) {
    ctx.lineTo(poly[i].x, poly[i].y);
  }
  ctx.closePath();
}

function hasLineOfSight(ax, ay, bx, by, blockers, excludeWallId = null) {
  if (!blockers || !blockers.length) return true;
  const rx = bx - ax;
  const ry = by - ay;
  for (let i = 0; i < blockers.length; i++) {
    const w = blockers[i];
    if (excludeWallId && w.id === excludeWallId) continue;
    const sx = w.x2 - w.x1;
    const sy = w.y2 - w.y1;
    const denom = rx * sy - ry * sx;
    if (Math.abs(denom) < 1e-8) continue;
    const qpx = w.x1 - ax;
    const qpy = w.y1 - ay;
    const t = (qpx * sy - qpy * sx) / denom;
    const u = (qpx * ry - qpy * rx) / denom;
    if (t > 0.002 && t < 0.998 && u >= -0.001 && u <= 1.001) {
      return false;
    }
  }
  return true;
}

function getSegmentCrossingPoint(a, b) {
  const rx = a.x2 - a.x1;
  const ry = a.y2 - a.y1;
  const sx = b.x2 - b.x1;
  const sy = b.y2 - b.y1;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-7) return null;
  const qpx = b.x1 - a.x1;
  const qpy = b.y1 - a.y1;
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * ry - qpy * rx) / denom;
  if (t > 0.001 && t < 0.999 && u > 0.001 && u < 0.999) {
    return { x: a.x1 + t * rx, y: a.y1 + t * ry };
  }
  return null;
}

function normalizeAngleRad(a) {
  const twoPi = Math.PI * 2;
  let r = (a + Math.PI) % twoPi;
  if (r < 0) r += twoPi;
  return r - Math.PI;
}

function computeVisibilityPolygon(ox, oy, radius, blockers) {
  const pad = Math.max(32, radius + 18);
  const minX = ox - pad;
  const maxX = ox + pad;
  const minY = oy - pad;
  const maxY = oy + pad;

  const localSegs = [];
  for (let i = 0; i < blockers.length; i++) {
    const w = blockers[i];
    if (
      Math.max(w.x1, w.x2) < minX ||
      Math.min(w.x1, w.x2) > maxX ||
      Math.max(w.y1, w.y2) < minY ||
      Math.min(w.y1, w.y2) > maxY
    ) {
      continue;
    }
    localSegs.push(w);
  }

  if (localSegs.length === 0) return null;

  const boxSegs = [
    { x1: minX, y1: minY, x2: maxX, y2: minY },
    { x1: maxX, y1: minY, x2: maxX, y2: maxY },
    { x1: maxX, y1: maxY, x2: minX, y2: maxY },
    { x1: minX, y1: maxY, x2: minX, y2: minY }
  ];
  const allSegs = localSegs.concat(boxSegs);

  const uniquePts = [];
  const seenKey = new Set();
  const pushPt = (x, y) => {
    const k = Math.round(x * 2) + '_' + Math.round(y * 2);
    if (seenKey.has(k)) return;
    seenKey.add(k);
    uniquePts.push({ x, y });
  };

  for (let i = 0; i < allSegs.length; i++) {
    pushPt(allSegs[i].x1, allSegs[i].y1);
    pushPt(allSegs[i].x2, allSegs[i].y2);
  }

  for (let i = 0; i < localSegs.length; i++) {
    for (let j = i + 1; j < allSegs.length; j++) {
      const cross = getSegmentCrossingPoint(localSegs[i], allSegs[j]);
      if (cross) pushPt(cross.x, cross.y);
    }
  }

  const angles = [];
  const EPS = 0.00018;
  for (let i = 0; i < uniquePts.length; i++) {
    const base = Math.atan2(uniquePts[i].y - oy, uniquePts[i].x - ox);
    angles.push(normalizeAngleRad(base - EPS));
    angles.push(normalizeAngleRad(base));
    angles.push(normalizeAngleRad(base + EPS));
  }
  angles.sort((a, b) => a - b);

  const poly = [];
  const segCount = allSegs.length;

  for (let i = 0; i < angles.length; i++) {
    const ang = angles[i];
    if (i > 0 && ang - angles[i - 1] < 1e-6) continue;
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    let minT = Infinity;

    for (let j = 0; j < segCount; j++) {
      const s = allSegs[j];
      const sx = s.x2 - s.x1;
      const sy = s.y2 - s.y1;
      const denom = dx * sy - dy * sx;
      if (Math.abs(denom) < 1e-9) continue;
      const qpx = s.x1 - ox;
      const qpy = s.y1 - oy;
      const t = (qpx * sy - qpy * sx) / denom;
      if (t < 0.001 || t >= minT) continue;
      const u = (qpx * dy - qpy * dx) / denom;
      if (u >= -0.0001 && u <= 1.0001) {
        minT = t;
      }
    }

    if (minT < Infinity) {
      poly.push({ x: ox + dx * minT, y: oy + dy * minT });
    }
  }

  return poly.length >= 3 ? poly : null;
}

function getCachedVisibilityPolygon(ox, oy, radius, blockers, wallsSig) {
  if (!blockers.length) return null;
  if (wallsSig !== cachedWallsSig) {
    cachedWallsSig = wallsSig;
    visPolyCache.clear();
  }
  const key =
    Math.round(ox * 2) + '_' + Math.round(oy * 2) + '_' + Math.ceil(radius / 12) * 12;
  if (visPolyCache.has(key)) return visPolyCache.get(key);

  const poly = computeVisibilityPolygon(ox, oy, radius, blockers);
  if (visPolyCache.size > 140) visPolyCache.clear();
  visPolyCache.set(key, poly);
  return poly;
}

// ========================================================
// PORTAS E JANELAS INTERATIVAS NO MAPA (FEIXES DE LUZ)
// ========================================================
function isOpeningVisibleForView(opening, scene, isGmView) {
  if (isGmView) return true;
  const lighting = normalizeSceneLighting(scene?.lighting);
  if (lighting.mode === 'normal') return true;

  const mx = (opening.x1 + opening.x2) / 2;
  const my = (opening.y1 + opening.y2) / 2;
  if (lighting.scope === 'partial' && !isPointInAnyLightingZone(mx, my, lighting.zones)) {
    return true;
  }

  const { cell } = getPxPerMeter(scene);
  const blockers = getLightBlockingWalls(scene);
  const lights = collectSceneLightSources(scene, 'player');
  for (const src of lights) {
    if (
      isPointInsideLightSource(mx, my, src, cell) &&
      hasLineOfSight(src.x, src.y, mx, my, blockers, opening.id)
    ) {
      return true;
    }
  }

  if (lighting.mode !== 'pitch') {
    const dvs = collectDarkvisionSources(scene, 'player');
    for (const dv of dvs) {
      if (
        Math.hypot(mx - dv.x, my - dv.y) <= dv.radiusPx &&
        hasLineOfSight(dv.x, dv.y, mx, my, blockers, opening.id)
      ) {
        return true;
      }
    }
  }

  return false;
}

function drawInteractiveOpenings(ctx, board, scene, lighting, isGmView) {
  const openings = (lighting.walls || []).filter(
    (w) => w.type === 'door' || w.type === 'window'
  );
  if (!openings.length) return;

  const invZ = 1 / Math.max(0.3, board.camera.zoom);
  const badgeR = Math.max(9, Math.min(16, 11.5 * invZ));

  for (const w of openings) {
    if (!isOpeningVisibleForView(w, scene, isGmView)) continue;

    const mx = (w.x1 + w.x2) / 2;
    const my = (w.y1 + w.y2) / 2;
    const isDoor = w.type === 'door';
    const isOpen = Boolean(w.open);
    const isLocked = Boolean(w.locked);
    const accent = isOpen ? '#10b981' : isDoor ? '#eab308' : '#38bdf8';

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 5 * invZ;

    ctx.beginPath();
    ctx.arc(mx, my, badgeR, 0, Math.PI * 2);
    ctx.fillStyle = isOpen ? 'rgba(6, 52, 39, 0.92)' : 'rgba(15, 23, 42, 0.92)';
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.lineWidth = Math.max(1.4, 1.8 * invZ);
    ctx.strokeStyle = isLocked ? '#ef4444' : accent;
    ctx.stroke();

    const s = badgeR * 0.52;
    ctx.strokeStyle = '#f8fafc';
    ctx.fillStyle = '#f8fafc';
    ctx.lineWidth = Math.max(1.1, 1.45 * invZ);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (isDoor) {
      if (isOpen) {
        ctx.beginPath();
        ctx.moveTo(mx - s * 0.85, my + s);
        ctx.lineTo(mx - s * 0.85, my - s);
        ctx.lineTo(mx + s * 0.85, my - s);
        ctx.lineTo(mx + s * 0.85, my + s);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(mx - s * 0.85, my - s);
        ctx.lineTo(mx + s * 0.2, my - s * 0.45);
        ctx.lineTo(mx + s * 0.2, my + s * 0.65);
        ctx.lineTo(mx - s * 0.85, my + s);
        ctx.stroke();
      } else {
        ctx.strokeRect(mx - s * 0.72, my - s, s * 1.44, s * 2);
        ctx.beginPath();
        ctx.arc(mx + s * 0.35, my + s * 0.05, Math.max(1, s * 0.17), 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.strokeRect(mx - s * 0.9, my - s * 0.8, s * 1.8, s * 1.6);
      if (!isOpen) {
        ctx.beginPath();
        ctx.moveTo(mx, my - s * 0.8);
        ctx.lineTo(mx, my + s * 0.8);
        ctx.moveTo(mx - s * 0.9, my);
        ctx.lineTo(mx + s * 0.9, my);
        ctx.stroke();
      } else {
        ctx.strokeStyle = '#7dd3fc';
        ctx.beginPath();
        ctx.moveTo(mx - s * 0.42, my - s * 0.35);
        ctx.lineTo(mx + s * 0.42, my + s * 0.35);
        ctx.moveTo(mx - s * 0.42, my + s * 0.35);
        ctx.lineTo(mx + s * 0.42, my - s * 0.35);
        ctx.stroke();
      }
    }

    if (isLocked) {
      const lr = badgeR * 0.44;
      const lx = mx + badgeR * 0.72;
      const ly = my - badgeR * 0.72;
      ctx.beginPath();
      ctx.arc(lx, ly, lr, 0, Math.PI * 2);
      ctx.fillStyle = '#ef4444';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(0.8, 1 * invZ);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(0.9, 1.1 * invZ);
      ctx.strokeRect(lx - lr * 0.38, ly - lr * 0.05, lr * 0.76, lr * 0.56);
      ctx.beginPath();
      ctx.arc(lx, ly - lr * 0.08, lr * 0.25, Math.PI, 0);
      ctx.stroke();
    }

    ctx.restore();
  }
}

export function hitTestLightingOpening(worldX, worldY, scene, zoom) {
  if (!scene) return null;
  const lighting = normalizeSceneLighting(scene.lighting);
  const openings = (lighting.walls || []).filter(
    (w) => w.type === 'door' || w.type === 'window'
  );
  if (!openings.length) return null;

  const isGmView = getEffectiveRole() === 'gm';
  const invZ = 1 / Math.max(0.3, zoom || 1);
  const hitR = Math.max(13, Math.min(22, 16 * invZ));

  for (let i = openings.length - 1; i >= 0; i--) {
    const w = openings[i];
    if (!isOpeningVisibleForView(w, scene, isGmView)) continue;
    const mx = (w.x1 + w.x2) / 2;
    const my = (w.y1 + w.y2) / 2;
    if (Math.hypot(worldX - mx, worldY - my) <= hitR) {
      return w;
    }
  }
  return null;
}

let activeOpeningPopoverClose = null;

function closeWallOpeningPopover() {
  if (typeof activeOpeningPopoverClose === 'function') {
    activeOpeningPopoverClose();
  }
}

export function handleLightingOpeningClick(opening, scene, board, shiftKey = false) {
  if (!opening || !scene) return;
  const lbl = opening.type === 'door' ? 'Porta' : 'Janela';

    if (state.role !== 'gm') {
    if (opening.locked) {
      showToast(lbl + ' trancada.', 'error');
      return;
    }
    const nextOpen = !opening.open;
    updateActiveLightingWall(opening.id, { open: nextOpen });
    window.dispatchEvent(
      new CustomEvent('vtt:opening-toggled', {
        detail: { sceneId: scene.id, wallId: opening.id, open: nextOpen }
      })
    );
    if (board) board.requestRender();
    showToast(lbl + (nextOpen ? ' aberta!' : ' fechada.'));
    return;
  }

  if (shiftKey) {
    closeWallOpeningPopover();
    const nextOpen = !opening.open;
    updateActiveLightingWall(opening.id, {
      open: nextOpen,
      ...(nextOpen ? { locked: false } : {})
    });
    if (board) board.requestRender();
    showToast(lbl + (nextOpen ? ' aberta!' : ' fechada.'));
    return;
  }

  openWallOpeningPopover({ opening, sceneId: scene.id, board });
}

function getOrCreateOpeningPopoverEl() {
  let el = document.getElementById('wall-opening-popover');
  if (!el) {
    el = document.createElement('div');
    el.id = 'wall-opening-popover';
    el.className = 'wall-opening-popover glass hidden';
    el.setAttribute('aria-hidden', 'true');
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.body.appendChild(el);
  }
  return el;
}

function openWallOpeningPopover({ opening, sceneId, board }) {
  closeWallOpeningPopover();
  const pop = getOrCreateOpeningPopoverEl();

  const TRASH_SVG =
    '<svg class="ui-svg-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>';

  const positionNearOpening = (live) => {
    const mx = (live.x1 + live.x2) / 2;
    const my = (live.y1 + live.y2) / 2;
    const rect = board?.canvas?.getBoundingClientRect();
    const screenPt = board?.worldToScreen ? board.worldToScreen(mx, my) : { x: 200, y: 200 };
    const anchorX = (rect ? rect.left : 0) + screenPt.x;
    const anchorY = (rect ? rect.top : 0) + screenPt.y;

    const w = pop.offsetWidth || 206;
    const h = pop.offsetHeight || 72;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, Math.round(anchorX - w / 2)));
    let top = Math.round(anchorY - h - 18);
    if (top < 62) top = Math.min(window.innerHeight - h - 8, Math.round(anchorY + 18));

    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
  };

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
    if (activeOpeningPopoverClose === close) activeOpeningPopoverClose = null;
  };
  activeOpeningPopoverClose = close;

  const render = () => {
    const scene = getSceneById(sceneId);
    const live = normalizeSceneLighting(scene?.lighting).walls.find((w) => w.id === opening.id);
    if (!live || state.role !== 'gm') {
      close();
      return;
    }

    const lbl = live.type === 'door' ? 'Porta' : 'Janela';
    const isOpen = Boolean(live.open);
    const isLocked = Boolean(live.locked);
    const statusTxt = isLocked ? 'Trancada' : isOpen ? 'Aberta' : 'Fechada';
    const statusCls = isLocked ? 'is-locked' : isOpen ? 'is-open' : 'is-closed';

    pop.innerHTML =
      '<div class="wo-pop-head">' +
        '<div class="wo-pop-title">' +
          '<strong>' + lbl + '</strong>' +
          '<span class="wo-pop-status ' + statusCls + '">' + statusTxt + '</span>' +
        '</div>' +
        '<button type="button" class="mini-btn wo-pop-x" id="wo-close" title="Fechar">✕</button>' +
      '</div>' +
      '<div class="wo-pop-actions">' +
        '<button type="button" class="btn ' + (isOpen ? 'btn-secondary' : 'btn-primary') + ' btn-sm" id="wo-toggle-open">' +
          (isOpen ? 'Fechar' : 'Abrir') +
        '</button>' +
        '<button type="button" class="btn ' + (isLocked ? 'btn-danger-ghost' : 'btn-secondary') + ' btn-sm" id="wo-toggle-lock">' +
          (isLocked ? 'Destrancar' : 'Trancar') +
        '</button>' +
        '<button type="button" class="mini-btn wo-pop-del" id="wo-delete" title="Excluir ' + lbl.toLowerCase() + '">' +
          TRASH_SVG +
        '</button>' +
      '</div>';

    pop.classList.remove('hidden');
    pop.setAttribute('aria-hidden', 'false');
    positionNearOpening(live);

    pop.querySelector('#wo-close').onclick = close;

    pop.querySelector('#wo-toggle-open').onclick = () => {
      const nextOpen = !live.open;
      updateActiveLightingWall(live.id, {
        open: nextOpen,
        ...(nextOpen ? { locked: false } : {})
      });
      if (board) board.requestRender();
      render();
    };

    pop.querySelector('#wo-toggle-lock').onclick = () => {
      const nextLocked = !live.locked;
      updateActiveLightingWall(live.id, {
        locked: nextLocked,
        ...(nextLocked ? { open: false } : {})
      });
      if (board) board.requestRender();
      render();
    };

    pop.querySelector('#wo-delete').onclick = () => {
      removeActiveLightingWall(live.id);
      close();
      if (board) board.requestRender();
      showToast(lbl + ' removida.');
    };
  };

  render();

  setTimeout(() => {
    if (activeOpeningPopoverClose === close) {
      window.addEventListener('pointerdown', onOutsideDown);
      window.addEventListener('keydown', onKeyDown);
    }
  }, 0);
}
// FIM DO LIGHTING.JS
