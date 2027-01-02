import {
  state,
  getSceneById,
  addLocalPin,
  updatePin,
  removePin,
  updateSceneById,
  selectScene,
  isPinHiddenForRole
} from '../core/state.js';
import { compressImage, formatBytes } from '../core/media.js';
import { saveMediaRecord, getMediaRecord } from '../core/storage.js';
import { showToast, showModalConfirm } from './ui.js';
import { attachColorPicker } from './colorpicker.js';
import { drawPinIconMedallion, renderIconPicker, getIconMarkup, getDefaultIconForPin, getUiIcon } from './icons.js';
import { acquireFloatingPopupRoot, setupPopupWindowBehavior } from './players.js';

export const PIN_EFFECT_LABELS = {
  static: 'Estático',
  float: 'Flutuante',
  radar: 'Radar',
  glow: 'Brilhando'
};

const sessionUnlockedPins = new Set();
const pinImageCache = new Map();
window.addEventListener('vtt:media-arrived', (e) => {
  if (e.detail?.id) pinImageCache.delete(e.detail.id);
});

export function getPinWorldRadius(grid) {
  const cell = Math.max(24, grid?.size || 70);
  return cell * 0.36;
}

export function hasAnimatedPins(scene) {
  return Boolean(scene?.pins?.some((p) => p.effect && p.effect !== 'static'));
}

function getCachedPinImage(imageId, onReady) {
  if (!imageId) return null;
  const cached = pinImageCache.get(imageId);
  if (cached) return cached.status === 'ready' ? cached.img : null;

  pinImageCache.set(imageId, { status: 'loading', img: null });
  getMediaRecord(imageId)
    .then((rec) => {
      if (!rec?.blob) return pinImageCache.set(imageId, { status: 'error', img: null });
      const url = URL.createObjectURL(rec.blob);
      const img = new Image();
      img.onload = () => {
        pinImageCache.set(imageId, { status: 'ready', img });
        if (onReady) onReady();
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        pinImageCache.set(imageId, { status: 'error', img: null });
      };
      img.src = url;
    })
    .catch(() => pinImageCache.set(imageId, { status: 'error', img: null }));
  return null;
}

function hexToRgba(hex, alpha) {
  const clean = (hex || '#7c9cff').replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0');
  const num = parseInt(full, 16);
  return `rgba(${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}, ${alpha})`;
}

export function hitTestPin(worldX, worldY, pins, grid) {
  const locals = (pins || []).filter(
    (p) => (!p.type || p.type === 'local') && !isPinHiddenForRole(p, state.role)
  );
  if (!locals.length) return null;
  const hitR = getPinWorldRadius(grid) * 1.22;
  for (let i = locals.length - 1; i >= 0; i--) {
    if (Math.hypot(worldX - locals[i].x, worldY - locals[i].y) <= hitR) return locals[i];
  }
  return null;
}

export function drawPins(ctx, pins, grid, timeMs, role, onImageReady) {
  const locals = (pins || []).filter(
    (p) => (!p.type || p.type === 'local') && !isPinHiddenForRole(p, role)
  );
  if (!locals.length) return;
  pins = locals;

  const cell = Math.max(24, grid?.size || 70);
  const r = getPinWorldRadius(grid);
  const t = timeMs / 1000;

  for (const pin of pins) {
    const color = pin.color || '#2563eb';
    const effect = pin.effect || 'static';
    const phase = (pin.x * 0.013 + pin.y * 0.017) % (Math.PI * 2);
    const wave = Math.sin(t * 2.8 + phase);
    const cx = pin.x;
    const cy = pin.y + (effect === 'float' ? wave * (r * 0.24) - r * 0.18 : 0);
    const isHiddenGM = role === 'gm' && Boolean(pin.hidden);

    ctx.save();
    if (isHiddenGM) ctx.globalAlpha = 0.42;

    // Sombra no solo
    const sScale = effect === 'float' ? 0.85 - wave * 0.14 : 1;
    ctx.beginPath();
    ctx.ellipse(cx, pin.y + r * 0.92, r * 0.68 * sScale, r * 0.24 * sScale, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.fill();

    // Efeito Radar (em unidades de mundo)
    if (effect === 'radar') {
      for (let k = 0; k < 2; k++) {
        const prog = (t * 0.6 + k * 0.5) % 1;
        ctx.beginPath();
        ctx.arc(cx, cy, r * (0.95 + prog * 1.8), 0, Math.PI * 2);
        ctx.strokeStyle = hexToRgba(color, (1 - prog) * 0.8);
        ctx.lineWidth = Math.max(1.2, r * 0.1 * (1 - prog * 0.4));
        ctx.stroke();
      }
    }

    // Efeito Brilhando
    if (effect === 'glow') {
      const pulse = 0.5 + 0.5 * Math.sin(t * 3.6 + phase);
      const auraR = r * (1.7 + pulse * 0.5);
      const grad = ctx.createRadialGradient(cx, cy, r * 0.4, cx, cy, auraR);
      grad.addColorStop(0, hexToRgba(color, 0.65 + pulse * 0.25));
      grad.addColorStop(0.55, hexToRgba(color, 0.25 + pulse * 0.15));
      grad.addColorStop(1, hexToRgba(color, 0));
      ctx.beginPath();
      ctx.arc(cx, cy, auraR, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
    }

    // Corpo do Pin: imagem customizada OU medalhão exclusivo de RPG
    const customImg = pin.imageId ? getCachedPinImage(pin.imageId, onImageReady) : null;
    if (customImg) {
      ctx.save();
      if (effect === 'glow') {
        ctx.shadowColor = color;
        ctx.shadowBlur = r * 0.75;
      }
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.clip();
      const sc = Math.max((r * 2) / customImg.width, (r * 2) / customImg.height);
      const dw = customImg.width * sc;
      const dh = customImg.height * sc;
      ctx.drawImage(customImg, cx - dw / 2, cy - dh / 2, dw, dh);
      ctx.restore();

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.4, r * 0.11);
      ctx.stroke();
    } else {
      drawPinIconMedallion(ctx, {
        x: cx,
        y: cy,
        radius: r,
        color,
        iconId: pin.iconId || getDefaultIconForPin(pin),
        glow: effect === 'glow',
        onReady: onImageReady
      });
    }

    // Cadeado (quando há senha — escala de mundo)
    if (pin.password && pin.password.trim()) {
      const unlocked = role === 'player' && sessionUnlockedPins.has(pin.id);
      const bx = cx + r * 0.76;
      const by = cy - r * 0.72;
      const br = r * 0.38;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fillStyle = unlocked ? '#10b981' : '#1e293b';
      ctx.fill();
      ctx.strokeStyle = unlocked ? '#a7f3d0' : '#f8fafc';
      ctx.lineWidth = Math.max(1, r * 0.06);
      ctx.stroke();
      ctx.font = `${br * 1.1}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(unlocked ? '🔓' : '🔒', bx, by + br * 0.06);
    }

    // Nome do local abaixo do pin (100% travado à escala do mapa)
    if (pin.name) {
      const fs = cell * 0.17;
      ctx.font = `600 ${fs}px Inter, system-ui, sans-serif`;
      const tw = ctx.measureText(pin.name).width;
      const pw = tw + fs * 1.25;
      const ph = fs * 1.65;
      const px = cx - pw / 2;
      const py = pin.y + r * 1.12;
      ctx.beginPath();
      ctx.roundRect(px, py, pw, ph, ph / 2);
      ctx.fillStyle = 'rgba(11, 14, 20, 0.86)';
      ctx.fill();
      ctx.strokeStyle = hexToRgba(color, 0.6);
      ctx.lineWidth = Math.max(0.8, cell * 0.018);
      ctx.stroke();
      ctx.fillStyle = '#f1f5f9';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pin.name, cx, py + ph / 2 + fs * 0.04);
    }

    if (isHiddenGM) {
      ctx.save();
      ctx.globalAlpha = 0.92;
      ctx.setLineDash([r * 0.24, r * 0.18]);
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.18, 0, Math.PI * 2);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = Math.max(1.2, r * 0.08);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }
}

async function getPreviewUrl(imageId) {
  if (!imageId) return null;
  const rec = await getMediaRecord(imageId);
  return rec?.blob ? URL.createObjectURL(rec.blob) : null;
}

export async function openPinViewer({ pin, sceneId, board }) {
  const root = acquireFloatingPopupRoot();
  const isGM = state.role === 'gm';
  const isExit = Boolean(pin.isExit);
  const isOpen = Boolean(pin.isOpen);
  const hasPass = Boolean(pin.password && pin.password.trim());
  const needsPass = !isGM && isOpen && hasPass && !sessionUnlockedPins.has(pin.id);
  const previewUrl = await getPreviewUrl(pin.imageId);
  const targetScene = getSceneById(pin.targetSceneId);

  root.innerHTML = `
    <div class="modal-card player-hub-card">
      <div class="pin-viewer-header player-hub-header hub-compact-header" id="pl-hub-drag-handle" title="Arraste para mover a janela">
        <div class="pin-avatar" style="border-color:${pin.color || '#7c9cff'}; background:${pin.color || '#7c9cff'}22;">
          ${previewUrl ? `<img src="${previewUrl}" alt="" />` : `<span class="pin-avatar-svg" style="color:${pin.color || '#2563eb'}">${getIconMarkup(pin.iconId || getDefaultIconForPin(pin), 22)}</span>`}
        </div>
        <div class="pin-viewer-title">
          <h3></h3>
          <div class="pin-badges">
            <span class="mini-badge ${isExit ? 'badge-ally' : ''}">${isExit ? 'Pin de Saída' : 'Pin Local'}</span>
            <span class="mini-badge ${isOpen ? '' : 'badge-lock'}">${isOpen ? '🔓 Liberado' : '🔒 Fechado'}</span>
            <span class="mini-badge">${PIN_EFFECT_LABELS[pin.effect] || 'Estático'}</span>
            ${hasPass ? `<span class="mini-badge badge-lock">${needsPass ? '🔑 Com senha' : '🔑 Senha ativa'}</span>` : ''}
          </div>
        </div>
        <div class="player-hub-win-controls">
          <button type="button" class="mini-btn" id="pl-hub-minimize" title="Minimizar / Expandir">${getUiIcon('minus', 13)}</button>
          <button type="button" class="mini-btn" id="pl-hub-close-top" title="Fechar">${getUiIcon('close', 13)}</button>
        </div>
      </div>
      <div class="modal-scroll-body">
        <div class="pin-description-box"></div>
        ${
          isGM
            ? isExit
              ? `<p class="hint-text">Retorna para: <strong id="viewer-exit-dest"></strong></p>`
              : `<p class="hint-text">Mapa interno: <strong>${targetScene?.imageId ? 'Imagem WebP' : 'Fundo chapado'}</strong> • ${targetScene?.pins?.length || 0} pin(s) dentro.</p>`
            : ''
        }
        ${needsPass ? `
          <div class="pin-password-box">
            <label class="field">
              <span>${isExit ? 'Esta saída exige senha para voltar' : 'Este local exige senha para entrar'}</span>
              <input class="modal-input" id="viewer-pin-password" type="password" placeholder="Digite a senha..." />
            </label>
            <p id="viewer-pin-error" class="error-text hidden">Senha incorreta. Tente novamente.</p>
          </div>` : ''}
      </div>
      <div class="modal-actions modal-actions-spread">
        <div class="modal-actions-group">
          ${
            isGM
              ? `<button class="btn btn-secondary btn-sm" id="viewer-edit">Editar</button>
                 <button class="btn ${isOpen ? 'btn-primary' : 'btn-danger-ghost'} btn-sm" id="viewer-toggle-open" title="Alternar acesso dos jogadores">
                   ${isOpen ? '🔓 Liberado' : '🔒 Fechado'}
                 </button>`
              : !isOpen
                ? `<span class="hint-text">${isExit ? 'Saída bloqueada pelo Mestre' : 'Acesso fechado pelo Mestre'}</span>`
                : ''
          }
        </div>
        <div class="modal-actions-group">
          <button class="btn btn-secondary btn-sm" id="viewer-close">Fechar</button>
          ${
            isGM || isOpen
              ? `<button class="btn btn-primary btn-sm" id="viewer-enter"></button>`
              : ''
          }
        </div>
      </div>
    </div>`;

  root.querySelector('.pin-viewer-title h3').textContent = pin.name || (isExit ? 'Saída' : 'Local sem nome');
  const exitDestEl = document.getElementById('viewer-exit-dest');
  if (exitDestEl) exitDestEl.textContent = targetScene?.name || 'Mapa anterior';

  const enterBtnLabel = document.getElementById('viewer-enter');
  if (enterBtnLabel) {
    if (isExit) {
      enterBtnLabel.textContent = needsPass
        ? 'Destrancar e Sair'
        : `← Voltar para ${targetScene?.name || 'Mapa Anterior'}`;
    } else {
      enterBtnLabel.textContent = needsPass ? 'Destrancar e Entrar' : 'Entrar no Local →';
    }
  }

  const descBox = root.querySelector('.pin-description-box');
  if (pin.description?.trim()) {
    descBox.textContent = pin.description;
  } else {
    descBox.textContent = isExit
      ? `Retorna para ${targetScene?.name || 'o mapa anterior'}.`
      : 'Nenhuma descrição registrada para este local.';
    descBox.classList.add('empty');
  }
    root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  const close = setupPopupWindowBehavior({
    root,
    pin,
    board,
    isGM,
    onExtraCleanup: () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    }
  });

  document.getElementById('viewer-close').onclick = close;
    const editBtn = document.getElementById('viewer-edit');
  if (editBtn) {
    editBtn.onclick = () => {
      close();
      openPinEditor({ mode: 'edit', sceneId, pin, board });
    };
  }

  const toggleOpenBtn = document.getElementById('viewer-toggle-open');
  if (toggleOpenBtn) {
    toggleOpenBtn.onclick = () => {
      const nextOpen = !pin.isOpen;
      updatePin(sceneId, pin.id, { isOpen: nextOpen });
      showToast(nextOpen ? `"${pin.name}" liberado para jogadores!` : `"${pin.name}" fechado para jogadores.`);
      close();
      openPinViewer({ pin, sceneId, board });
    };
  }

  const enterLocal = async () => {
    if (needsPass) {
      const input = document.getElementById('viewer-pin-password');
      const errEl = document.getElementById('viewer-pin-error');
      if ((input.value || '').trim() !== pin.password.trim()) {
        errEl.classList.remove('hidden');
        input.focus();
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
            showToast(isExit ? 'Mapa anterior não encontrado.' : 'Submapa interno não encontrado.', 'error');
    }
  };

  const enterBtn = document.getElementById('viewer-enter');
  if (enterBtn) enterBtn.onclick = enterLocal;
  const passInput = document.getElementById('viewer-pin-password');
  if (passInput) {
    passInput.focus();
    passInput.onkeydown = (e) => {
      if (e.key === 'Enter') enterLocal();
      if (e.key === 'Escape') close();
    };
  }
}

export async function openPinEditor({ mode = 'create', sceneId, pin = null, position = null, board }) {
  const root = document.getElementById('modal-root');
  const isEdit = mode === 'edit' && Boolean(pin);
  const isExit = isEdit && Boolean(pin.isExit);
  const sub = isEdit && !isExit ? getSceneById(pin.targetSceneId) : null;

  let draftIconId = isEdit ? pin.iconId || getDefaultIconForPin(pin) : 'compass';
  let draftPinImageId = isEdit ? pin.imageId || null : null;
  let draftPinUrl = await getPreviewUrl(draftPinImageId);
  let draftMapMedia = sub?.imageId
    ? { id: sub.imageId, width: sub.width, height: sub.height, meta: sub.imageMeta || null }
    : null;
  let draftMapUrl = await getPreviewUrl(draftMapMedia?.id);
  const tempUrls = [draftPinUrl, draftMapUrl].filter(Boolean);

  root.innerHTML = `
    <div class="modal-card modal-card-wide">
      <h3>${isExit ? 'Editar Pin de Saída' : isEdit ? 'Editar Pin Local' : 'Novo Pin Local'}</h3>
      <div class="modal-scroll-body">
        <label class="field">
          <span>${isExit ? 'Nome da Saída' : 'Nome do Local'}</span>
          <input class="modal-input" id="pin-ed-name" type="text" placeholder="${isExit ? 'Ex.: Saída para a Praça / Escada' : 'Ex.: Taverna do Dragão'}" />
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
          <div class="field">
          <span>Ícone Exclusivo (usado quando não há imagem do pin)</span>
          <div id="pin-ed-icon-picker"></div>
        </div>
        <label class="field">
          <span>${isExit ? 'Descrição da Saída' : 'Descrição do Local'}</span>
          <textarea class="modal-textarea" id="pin-ed-desc" rows="3" placeholder="Detalhes exibidos ao abrir o pin..."></textarea>
        </label>
        <label class="field">
          <span>${isExit ? 'Senha de Saída (opcional)' : 'Senha de Entrada (opcional)'}</span>
          <input class="modal-input" id="pin-ed-pass" type="text" placeholder="Deixe vazio para passagem livre" />
        </label>
        <div class="media-upload-card">
          <div class="media-thumb" id="pin-ed-icon-preview"></div>
          <div class="media-upload-info">
            <strong>Imagem do Pin (substitui o ícone)</strong>
            <span class="hint-text" id="pin-ed-icon-status"></span>
            <div class="btn-row">
              <button type="button" class="btn btn-primary btn-sm" id="btn-upload-pin-icon">Escolher Imagem</button>
              <button type="button" class="btn btn-danger-ghost btn-sm" id="btn-clear-pin-icon">Remover</button>
              <input type="file" id="input-upload-pin-icon" accept="image/*" hidden />
            </div>
          </div>
        </div>
        <div class="media-upload-card"${isExit ? ' style="display:none"' : ''}>
          <div class="media-thumb media-thumb-wide" id="pin-ed-map-preview"></div>
          <div class="media-upload-info">
            <strong>Mapa Interno (Submapa do Local)</strong>
            <span class="hint-text" id="pin-ed-map-status"></span>
            <div class="btn-row">
              <button type="button" class="btn btn-primary btn-sm" id="btn-upload-pin-map">Subir Mapa Interno</button>
              <button type="button" class="btn btn-danger-ghost btn-sm" id="btn-clear-pin-map">Remover</button>
              <input type="file" id="input-upload-pin-map" accept="image/*" hidden />
            </div>
          </div>
        </div>
      </div>
      <div class="modal-actions modal-actions-spread">
        <div>${isEdit ? `<button class="btn btn-danger-ghost" id="pin-ed-delete">Excluir Pin</button>` : ''}</div>
        <div class="modal-actions-group">
          <button class="btn btn-secondary" id="pin-ed-cancel">Cancelar</button>
          <button class="btn btn-primary" id="pin-ed-save">${isEdit ? 'Salvar Alterações' : 'Criar Pin Local'}</button>
        </div>
      </div>
    </div>`;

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
  colorInput.value = isEdit ? pin.color || '#2563eb' : '#2563eb';
  colorHex.style.display = 'none';
  attachColorPicker(colorInput);
  renderIconPicker(document.getElementById('pin-ed-icon-picker'), {
    selectedId: draftIconId,
    defaultCategory: 'local',
    onChange: (id) => (draftIconId = id)
  });
  effectSelect.value = isEdit ? pin.effect || 'static' : 'float';
  descInput.value = isEdit ? pin.description || '' : '';
  passInput.value = isEdit ? pin.password || '' : '';

  const renderPreviews = () => {
    iconPreview.innerHTML = draftPinUrl ? `<img src="${draftPinUrl}" alt="" />` : `<span class="thumb-empty">PIN</span>`;
    iconStatus.textContent = draftPinUrl ? 'Imagem WebP pronta para substituir o pin.' : 'Usando marcador padrão colorido.';
    mapPreview.innerHTML = draftMapUrl ? `<img src="${draftMapUrl}" alt="" />` : `<span class="thumb-empty">MAPA</span>`;
    mapStatus.textContent = draftMapMedia
      ? `Mapa interno WebP (${draftMapMedia.width}×${draftMapMedia.height}).`
      : 'Fundo chapado (pode subir ou trocar depois).';
  };
  renderPreviews();

  const inputPinIcon = document.getElementById('input-upload-pin-icon');
  document.getElementById('btn-upload-pin-icon').onclick = () => inputPinIcon.click();
  inputPinIcon.onchange = async (e) => {
    const file = e.target.files?.[0];
    inputPinIcon.value = '';
    if (!file) return;
    try {
      const media = await compressImage(file, { maxSide: 256, quality: 0.86 });
      await saveMediaRecord(media);
      draftPinImageId = media.id;
      pinImageCache.delete(media.id);
      draftPinUrl = URL.createObjectURL(media.blob);
      tempUrls.push(draftPinUrl);
      renderPreviews();
      showToast(`Ícone salvo (${formatBytes(media.compressedSize)}).`);
    } catch {
      showToast('Erro ao comprimir imagem do pin.', 'error');
    }
  };
  document.getElementById('btn-clear-pin-icon').onclick = () => {
    draftPinImageId = null;
    draftPinUrl = null;
    renderPreviews();
  };

  const inputPinMap = document.getElementById('input-upload-pin-map');
  document.getElementById('btn-upload-pin-map').onclick = () => inputPinMap.click();
  inputPinMap.onchange = async (e) => {
    const file = e.target.files?.[0];
    inputPinMap.value = '';
    if (!file) return;
    try {
      showToast('Comprimindo mapa interno...');
      const media = await compressImage(file, { maxSide: 2048, quality: 0.82 });
      await saveMediaRecord(media);
      draftMapMedia = {
        id: media.id,
        width: media.width,
        height: media.height,
        meta: { originalSize: media.originalSize, compressedSize: media.compressedSize, width: media.width, height: media.height }
      };
      draftMapUrl = URL.createObjectURL(media.blob);
      tempUrls.push(draftMapUrl);
      renderPreviews();
      showToast(`Mapa interno salvo (${formatBytes(media.compressedSize)}).`);
    } catch {
      showToast('Erro ao comprimir mapa interno.', 'error');
    }
  };
  document.getElementById('btn-clear-pin-map').onclick = () => {
    draftMapMedia = null;
    draftMapUrl = null;
    renderPreviews();
  };

  const close = () => {
    tempUrls.forEach((u) => URL.revokeObjectURL(u));
    root.classList.add('hidden');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
  };

  document.getElementById('pin-ed-cancel').onclick = close;
    const delBtn = document.getElementById('pin-ed-delete');
  if (delBtn) {
    delBtn.onclick = async () => {
      close();
      const ok = await showModalConfirm({
        title: isExit ? 'Excluir Pin de Saída' : 'Excluir Pin Local',
        message: isExit
          ? `Remover a saída "${pin.name}" deste submapa? O mapa anterior não será afetado.`
          : `Remover "${pin.name}" também apagará o submapa interno. Continuar?`,
        confirmText: 'Excluir'
      });
      if (ok) {
        removePin(sceneId, pin.id);
        board.requestRender();
        showToast(`Pin "${pin.name}" removido.`);
      }
    };
  }

  document.getElementById('pin-ed-save').onclick = () => {
    const cleanName = nameInput.value.trim() || (isExit ? 'Saída' : 'Local sem nome');
    const pinData = {
      name: cleanName,
      color: colorInput.value,
      effect: effectSelect.value,
      description: descInput.value.trim(),
      password: passInput.value.trim(),
      iconId: draftIconId,
      imageId: draftPinImageId
    };
    if (isEdit) {
      updatePin(sceneId, pin.id, pinData);
      if (!isExit && pin.targetSceneId) {
        updateSceneById(pin.targetSceneId, {
          name: cleanName,
          imageId: draftMapMedia ? draftMapMedia.id : null,
          imageMeta: draftMapMedia ? draftMapMedia.meta : null,
          ...(draftMapMedia ? { width: draftMapMedia.width, height: draftMapMedia.height } : {})
        });
      }
      showToast(`Pin "${cleanName}" atualizado.`);
    } else {
      addLocalPin(sceneId, {
        ...pinData,
        x: position?.x ?? 400,
        y: position?.y ?? 300,
        submapImage: draftMapMedia
      });
      showToast(`Pin Local "${cleanName}" criado!`);
    }
    close();
    board.requestRender();
  };

  nameInput.focus();
  nameInput.select();
}
// FIM DO PINS.JS
