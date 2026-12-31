/**
 * Módulo de PINs do VTT (iniciando pelo Pin Local com submapas recursivos).
 * Suporta: cor, imagem customizada do pin (WebP), imagem do mapa interno (WebP),
 * descrição, senha de acesso e 4 efeitos (estático, flutuante, radar, brilhando).
 */

import {
  state,
  getSceneById,
  addLocalPin,
  updatePin,
  removePin,
  updateSceneById,
  selectScene
} from '../core/state.js';
import { compressImage, formatBytes } from '../core/media.js';
import { saveMediaRecord, getMediaRecord } from '../core/storage.js';
import { showToast, showModalConfirm } from './ui.js';

export const PIN_EFFECT_LABELS = {
  static: 'Estático',
  float: 'Flutuante',
  radar: 'Radar',
  glow: 'Brilhando'
};

// Senhas já desbloqueadas pelo jogador nesta sessão
const sessionUnlockedPins = new Set();

// Cache em memória de imagens de pins carregadas do IndexedDB
const pinImageCache = new Map();

export function getPinWorldRadius(zoom) {
  const clampedZoom = Math.max(0.45, Math.min(1.8, zoom || 1));
  return 24 / clampedZoom;
}

export function hasAnimatedPins(scene) {
  return Boolean(
    scene?.pins?.some((p) => p.effect && p.effect !== 'static')
  );
}

function getCachedPinImage(imageId, onReady) {
  if (!imageId) return null;
  const cached = pinImageCache.get(imageId);
  if (cached) {
    return cached.status === 'ready' ? cached.img : null;
  }

  pinImageCache.set(imageId, { status: 'loading', img: null, url: null });

  getMediaRecord(imageId)
    .then((rec) => {
      if (!rec?.blob) {
        pinImageCache.set(imageId, { status: 'error', img: null, url: null });
        return;
      }
      const url = URL.createObjectURL(rec.blob);
      const img = new Image();
      img.onload = () => {
        pinImageCache.set(imageId, { status: 'ready', img, url });
        if (onReady) onReady();
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        pinImageCache.set(imageId, { status: 'error', img: null, url: null });
      };
      img.src = url;
    })
    .catch(() => {
      pinImageCache.set(imageId, { status: 'error', img: null, url: null });
    });

  return null;
}

function hexToRgba(hex, alpha) {
  const clean = (hex || '#7c9cff').replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0');
  const num = parseInt(full, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Verifica qual pin está sob o ponto (worldX, worldY).
 */
export function hitTestPin(worldX, worldY, pins, zoom) {
  if (!Array.isArray(pins) || pins.length === 0) return null;
  const hitR = getPinWorldRadius(zoom) * 1.25;

  for (let i = pins.length - 1; i >= 0; i--) {
    const pin = pins[i];
    const dist = Math.hypot(worldX - pin.x, worldY - pin.y);
    if (dist <= hitR) return pin;
  }
  return null;
}

/**
 * Renderiza todos os pins da cena no Canvas, com seus efeitos visuais.
 */
export function drawPins(ctx, pins, zoom, timeMs, role, onImageReady) {
  if (!Array.isArray(pins) || pins.length === 0) return;

  const r = getPinWorldRadius(zoom);
  const t = timeMs / 1000;

  for (const pin of pins) {
    const color = pin.color || '#7c9cff';
    const effect = pin.effect || 'static';
    const phaseShift = (pin.x * 0.013 + pin.y * 0.017) % (Math.PI * 2);

    // Deslocamento do efeito Flutuante
    const floatWave = Math.sin(t * 2.8 + phaseShift);
    const floatOffset =
      effect === 'float' ? floatWave * (r * 0.26) - r * 0.22 : 0;

    const cx = pin.x;
    const cy = pin.y + floatOffset;

    ctx.save();

    // 1. Sombra no solo
    const shadowScale = effect === 'float' ? 0.85 - floatWave * 0.14 : 1;
    ctx.beginPath();
    ctx.ellipse(
      cx,
      pin.y + r * 0.92,
      r * 0.68 * shadowScale,
      r * 0.25 * shadowScale,
      0,
      0,
      Math.PI * 2
    );
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.fill();

    // 2. Efeito RADAR (duas ondas concêntricas contínuas)
    if (effect === 'radar') {
      for (let k = 0; k < 2; k++) {
        const progress = (t * 0.6 + k * 0.5) % 1;
        const waveR = r * (0.95 + progress * 1.9);
        const alpha = (1 - progress) * 0.8;

        ctx.beginPath();
        ctx.arc(cx, cy, waveR, 0, Math.PI * 2);
        ctx.strokeStyle = hexToRgba(color, alpha);
        ctx.lineWidth = Math.max(1.4, (2.6 / zoom) * (1 - progress * 0.4));
        ctx.stroke();
      }
    }

    // 3. Efeito BRILHANDO (aura luminosa pulsante)
    if (effect === 'glow') {
      const pulse = 0.5 + 0.5 * Math.sin(t * 3.6 + phaseShift);
      const auraR = r * (1.75 + pulse * 0.55);
      const grad = ctx.createRadialGradient(cx, cy, r * 0.4, cx, cy, auraR);
      grad.addColorStop(0, hexToRgba(color, 0.65 + pulse * 0.25));
      grad.addColorStop(0.55, hexToRgba(color, 0.25 + pulse * 0.15));
      grad.addColorStop(1, hexToRgba(color, 0));

      ctx.beginPath();
      ctx.arc(cx, cy, auraR, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
    }

    // 4. Corpo do Pin (Imagem customizada OU marcador estilizado)
    const customImg = pin.imageId
      ? getCachedPinImage(pin.imageId, onImageReady)
      : null;

    if (customImg) {
      ctx.save();
      if (effect === 'glow') {
        ctx.shadowColor = color;
        ctx.shadowBlur = 18 / zoom;
      }

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.clip();

      // Preenche o círculo mantendo proporção (cover)
      const scale = Math.max((r * 2) / customImg.width, (r * 2) / customImg.height);
      const drawW = customImg.width * scale;
      const drawH = customImg.height * scale;
      ctx.drawImage(customImg, cx - drawW / 2, cy - drawH / 2, drawW, drawH);
      ctx.restore();

      // Aro colorido ao redor da imagem do pin
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(2, 3 / zoom);
      ctx.stroke();
    } else {
      ctx.save();
      if (effect === 'glow') {
        ctx.shadowColor = color;
        ctx.shadowBlur = 20 / zoom;
      }

      // Fundo do círculo do pin
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.92, 0, Math.PI * 2);
      ctx.fillStyle = hexToRgba(color, 0.92);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1.5, 2.2 / zoom);
      ctx.stroke();

      // Brilho interno sutil
      const innerGrad = ctx.createRadialGradient(
        cx - r * 0.25,
        cy - r * 0.25,
        r * 0.1,
        cx,
        cy,
        r * 0.9
      );
      innerGrad.addColorStop(0, 'rgba(255, 255, 255, 0.35)');
      innerGrad.addColorStop(1, 'rgba(0, 0, 0, 0.2)');
      ctx.fillStyle = innerGrad;
      ctx.fill();

      // Ícone central de portal / entrada de local
      ctx.beginPath();
      ctx.arc(cx, cy - r * 0.1, r * 0.32, 0, Math.PI * 2);
      ctx.fillStyle = '#0b0e14';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, cy - r * 0.1, r * 0.16, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(cx - r * 0.22, cy + r * 0.22);
      ctx.lineTo(cx, cy + r * 0.52);
      ctx.lineTo(cx + r * 0.22, cy + r * 0.22);
      ctx.closePath();
      ctx.fillStyle = '#0b0e14';
      ctx.fill();
      ctx.restore();
    }

    // 5. Selo de senha (cadeado)
    if (pin.password && pin.password.trim()) {
      const unlocked = role === 'player' && sessionUnlockedPins.has(pin.id);
      const bx = cx + r * 0.76;
      const by = cy - r * 0.72;
      const br = r * 0.4;

      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fillStyle = unlocked ? '#10b981' : '#1e293b';
      ctx.fill();
      ctx.strokeStyle = unlocked ? '#a7f3d0' : '#f8fafc';
      ctx.lineWidth = Math.max(1, 1.5 / zoom);
      ctx.stroke();

      ctx.font = `${Math.round(br * 1.15)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(unlocked ? '🔓' : '🔒', bx, by + br * 0.06);
    }

    // 6. Rótulo com o nome do local
    if (pin.name) {
      const fontSize = Math.max(10, 12 / Math.max(0.55, Math.min(1.6, zoom)));
      ctx.font = `600 ${fontSize}px Inter, system-ui, sans-serif`;
      const textW = ctx.measureText(pin.name).width;
      const padX = fontSize * 0.65;
      const padY = fontSize * 0.35;
      const pillW = textW + padX * 2;
      const pillH = fontSize + padY * 2;
      const pillX = cx - pillW / 2;
      const pillY = pin.y + r * 1.15;

      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, pillH / 2);
      ctx.fillStyle = 'rgba(11, 14, 20, 0.85)';
      ctx.fill();
      ctx.strokeStyle = hexToRgba(color, 0.55);
      ctx.lineWidth = Math.max(1, 1.2 / zoom);
      ctx.stroke();

      ctx.fillStyle = '#f1f5f9';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pin.name, cx, pillY + pillH / 2 + 0.5);
    }

    ctx.restore();
  }
}

async function getPreviewUrl(imageId) {
  if (!imageId) return null;
  const rec = await getMediaRecord(imageId);
  if (!rec?.blob) return null;
  return URL.createObjectURL(rec.blob);
}

/**
 * Card de visualização/entrada no Pin Local (Mestre e Jogador).
 */
export async function openPinViewer({ pin, sceneId, board }) {
  const root = document.getElementById('modal-root');
  const isGM = state.role === 'gm';
  const hasPassword = Boolean(pin.password && pin.password.trim());
  const needsPassword = !isGM && hasPassword && !sessionUnlockedPins.has(pin.id);

  const previewUrl = await getPreviewUrl(pin.imageId);
  const targetScene = getSceneById(pin.targetSceneId);
  const subPinsCount = targetScene?.pins?.length || 0;

  root.innerHTML = `
    <div class="modal-card modal-card-wide">
      <div class="pin-viewer-header">
        <div class="pin-avatar" style="border-color:${pin.color || '#7c9cff'}; background:${pin.color || '#7c9cff'}22;">
          ${
            previewUrl
              ? `<img src="${previewUrl}" alt="" />`
              : `<span class="pin-avatar-dot" style="background:${pin.color || '#7c9cff'}"></span>`
          }
        </div>
        <div class="pin-viewer-title">
          <h3></h3>
          <div class="pin-badges">
            <span class="mini-badge">Pin Local</span>
            <span class="mini-badge">${PIN_EFFECT_LABELS[pin.effect] || 'Estático'}</span>
            ${hasPassword ? `<span class="mini-badge badge-lock">${needsPassword ? '🔒 Protegido' : '🔓 Senha ativa'}</span>` : ''}
          </div>
        </div>
      </div>

      <div class="pin-description-box"></div>

      ${
        isGM
          ? `<p class="hint-text">Mapa interno: <strong>${targetScene?.imageId ? 'Com imagem WebP' : 'Fundo chapado'}</strong> • ${subPinsCount} pin(s) dentro.</p>`
          : ''
      }

      ${
        needsPassword
          ? `
        <div class="pin-password-box">
          <label class="field">
            <span>Este local exige senha para entrar</span>
            <input class="modal-input" id="viewer-pin-password" type="password" placeholder="Digite a senha..." />
          </label>
          <p id="viewer-pin-error" class="error-text hidden">Senha incorreta. Tente novamente.</p>
        </div>
      `
          : ''
      }

      <div class="modal-actions modal-actions-spread">
        <div>
          ${isGM ? `<button class="btn btn-secondary" id="viewer-edit">Editar Pin</button>` : ''}
        </div>
        <div class="modal-actions-group">
          <button class="btn btn-secondary" id="viewer-close">Fechar</button>
          <button class="btn btn-primary" id="viewer-enter">
            ${needsPassword ? 'Destrancar e Entrar' : 'Entrar no Local →'}
          </button>
        </div>
      </div>
    </div>
  `;

  root.querySelector('.pin-viewer-title h3').textContent = pin.name || 'Local sem nome';
  const descBox = root.querySelector('.pin-description-box');
  if (pin.description && pin.description.trim()) {
    descBox.textContent = pin.description;
  } else {
    descBox.textContent = 'Nenhuma descrição registrada para este local.';
    descBox.classList.add('empty');
  }

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  const close = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    root.classList.add('hidden');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
  };

  document.getElementById('viewer-close').onclick = close;

  const editBtn = document.getElementById('viewer-edit');
  if (editBtn) {
    editBtn.onclick = () => {
      close();
      openPinEditor({ mode: 'edit', sceneId, pin, board });
    };
  }

  const enterLocal = async () => {
    if (needsPassword) {
      const input = document.getElementById('viewer-pin-password');
      const errEl = document.getElementById('viewer-pin-error');
      if ((input.value || '').trim() !== pin.password.trim()) {
        errEl.classList.remove('hidden');
        input.focus();
        input.select();
        return;
      }
      sessionUnlockedPins.add(pin.id);
      showToast(`"${pin.name}" desbloqueado!`);
    }

    const destId = pin.targetSceneId;
    close();

    if (destId && getSceneById(destId)) {
      selectScene(destId);
      await board.syncSceneImage();
      board.fitToScreen();
    } else {
      showToast('Submapa interno não encontrado.', 'error');
    }
  };

  document.getElementById('viewer-enter').onclick = enterLocal;

  const passInput = document.getElementById('viewer-pin-password');
  if (passInput) {
    passInput.focus();
    passInput.onkeydown = (e) => {
      if (e.key === 'Enter') enterLocal();
      if (e.key === 'Escape') close();
    };
  }
}

/**
 * Modal completo de criação/edição de um Pin Local.
 */
export async function openPinEditor({ mode = 'create', sceneId, pin = null, position = null, board }) {
  const root = document.getElementById('modal-root');
  const isEdit = mode === 'edit' && Boolean(pin);
  const existingSubmap = isEdit ? getSceneById(pin.targetSceneId) : null;

  let draftPinImageId = isEdit ? pin.imageId || null : null;
  let draftPinPreviewUrl = await getPreviewUrl(draftPinImageId);

  let draftMapMedia = existingSubmap?.imageId
    ? {
        id: existingSubmap.imageId,
        width: existingSubmap.width,
        height: existingSubmap.height,
        meta: existingSubmap.imageMeta || null
      }
    : null;
  let draftMapPreviewUrl = await getPreviewUrl(draftMapMedia?.id);

  const tempUrls = [];
  if (draftPinPreviewUrl) tempUrls.push(draftPinPreviewUrl);
  if (draftMapPreviewUrl) tempUrls.push(draftMapPreviewUrl);

  root.innerHTML = `
    <div class="modal-card modal-card-wide">
      <h3>${isEdit ? 'Editar Pin Local' : 'Novo Pin Local'}</h3>

      <div class="modal-scroll-body">
        <label class="field">
          <span>Nome do Local</span>
          <input class="modal-input" id="pin-ed-name" type="text" placeholder="Ex.: Taverna do Dragão" />
        </label>

        <div class="field-grid-2">
          <label class="field">
            <span>Cor do Pin</span>
            <div class="color-field-box">
              <input type="color" id="pin-ed-color" />
              <span id="pin-ed-color-hex">#7c9cff</span>
            </div>
          </label>
          <label class="field">
            <span>Efeito Visual</span>
            <select id="pin-ed-effect" class="modal-select">
              <option value="static">Estático</option>
              <option value="float">Flutuante</option>
              <option value="radar">Radar</option>
              <option value="glow">Brilhando</option>
            </select>
          </label>
        </div>

        <label class="field">
          <span>Descrição do Local</span>
          <textarea class="modal-textarea" id="pin-ed-desc" rows="3" placeholder="Detalhes exibidos ao abrir o pin..."></textarea>
        </label>

        <label class="field">
          <span>Senha de Entrada (opcional)</span>
          <input class="modal-input" id="pin-ed-pass" type="text" placeholder="Deixe vazio para entrada livre" />
        </label>

        <!-- Upload 1: Imagem que substitui o Pin -->
        <div class="media-upload-card">
          <div class="media-thumb" id="pin-ed-icon-preview"></div>
          <div class="media-upload-info">
            <strong>Imagem do Pin (substitui o ícone)</strong>
            <span class="hint-text" id="pin-ed-icon-status">Usando marcador padrão colorido.</span>
            <div class="btn-row">
              <button type="button" class="btn btn-primary btn-sm" id="btn-upload-pin-icon">Escolher Imagem</button>
              <button type="button" class="btn btn-danger-ghost btn-sm" id="btn-clear-pin-icon">Remover</button>
              <input type="file" id="input-upload-pin-icon" accept="image/*" hidden />
            </div>
          </div>
        </div>

        <!-- Upload 2: Imagem do Mapa Interno (Submapa) -->
        <div class="media-upload-card">
          <div class="media-thumb media-thumb-wide" id="pin-ed-map-preview"></div>
          <div class="media-upload-info">
            <strong>Mapa Interno (Submapa do Local)</strong>
            <span class="hint-text" id="pin-ed-map-status">Fundo chapado (você também pode editar depois dentro do local).</span>
            <div class="btn-row">
              <button type="button" class="btn btn-primary btn-sm" id="btn-upload-pin-map">Subir Mapa Interno</button>
              <button type="button" class="btn btn-danger-ghost btn-sm" id="btn-clear-pin-map">Remover</button>
              <input type="file" id="input-upload-pin-map" accept="image/*" hidden />
            </div>
          </div>
        </div>
      </div>

      <div class="modal-actions modal-actions-spread">
        <div>
          ${isEdit ? `<button class="btn btn-danger-ghost" id="pin-ed-delete">Excluir Pin</button>` : ''}
        </div>
        <div class="modal-actions-group">
          <button class="btn btn-secondary" id="pin-ed-cancel">Cancelar</button>
          <button class="btn btn-primary" id="pin-ed-save">${isEdit ? 'Salvar Alterações' : 'Criar Pin Local'}</button>
        </div>
      </div>
    </div>
  `;

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  const nameInput = document.getElementById('pin-ed-name');
  const colorInput = document.getElementById('pin-ed-color');
  const colorHex = document.getElementById('pin-ed-color-hex');
  const effectSelect = document.getElementById('pin-ed-effect');
  const descInput = document.getElementById('pin-ed-desc');
  const passInput = document.getElementById('pin-ed-pass');

  const iconPreview = document.getElementById('pin-ed-icon-preview');
  const iconStatus = document.getElementById('pin-ed-icon-status');
  const mapPreview = document.getElementById('pin-ed-map-preview');
  const mapStatus = document.getElementById('pin-ed-map-status');

  nameInput.value = isEdit ? pin.name : `Local ${(getSceneById(sceneId)?.pins?.length || 0) + 1}`;
  colorInput.value = isEdit ? pin.color || '#7c9cff' : '#7c9cff';
  colorHex.textContent = colorInput.value;
  effectSelect.value = isEdit ? pin.effect || 'static' : 'float';
  descInput.value = isEdit ? pin.description || '' : '';
  passInput.value = isEdit ? pin.password || '' : '';

  colorInput.oninput = () => {
    colorHex.textContent = colorInput.value;
  };

  function renderPreviews() {
    if (draftPinPreviewUrl) {
      iconPreview.innerHTML = `<img src="${draftPinPreviewUrl}" alt="" />`;
      iconStatus.textContent = 'Imagem WebP pronta para substituir o pin.';
    } else {
      iconPreview.innerHTML = `<span class="thumb-empty">PIN</span>`;
      iconStatus.textContent = 'Usando marcador padrão colorido.';
    }

    if (draftMapPreviewUrl && draftMapMedia) {
      mapPreview.innerHTML = `<img src="${draftMapPreviewUrl}" alt="" />`;
      const sizeTxt = draftMapMedia.meta?.compressedSize
        ? ` • ${formatBytes(draftMapMedia.meta.compressedSize)}`
        : '';
      mapStatus.textContent = 
