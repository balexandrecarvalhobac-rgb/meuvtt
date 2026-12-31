/**
 * Módulo de Pin Documento e Inventário do Jogador.
 * Suporta imagens .png com transparência preservada, visualização em tela cheia
 * e envio direto ao inventário via botão "Guardar".
 */

import {
  state,
  getSceneById,
  addDocumentPin,
  updatePin,
  removePin,
  addToInventory,
  removeFromInventory,
  isDocumentInInventory,
  isPinHiddenForRole
} from '../core/state.js';
import { formatBytes } from '../core/media.js';
import { saveMediaRecord, getMediaRecord } from '../core/storage.js';
import { showToast, showModalConfirm } from './ui.js';
import { attachColorPicker } from './colorpicker.js';

const docImageCache = new Map();

function getDocGridMetrics(grid) {
  const cell = Math.max(24, grid?.size || 70);
  const gridType = grid?.type || 'square-flat';
  const isHex = gridType === 'hex-flat' || gridType === 'hex-iso';
  // Metade de uma célula padrão de 1,5m (quadrado: 0.5; hexágono: 0.5 * 0.866)
  const boxSize = cell * (isHex ? 0.433 : 0.5);
  return {
    boxSize,
    radius: boxSize / 2
  };
}

function getCachedDocImage(imageId, onReady) {
  if (!imageId) return null;
  const cached = docImageCache.get(imageId);
  if (cached) return cached.status === 'ready' ? cached.img : null;

  docImageCache.set(imageId, { status: 'loading', img: null });
  getMediaRecord(imageId)
    .then((rec) => {
      if (!rec?.blob) return docImageCache.set(imageId, { status: 'error', img: null });
      const url = URL.createObjectURL(rec.blob);
      const img = new Image();
      img.onload = () => {
        docImageCache.set(imageId, { status: 'ready', img });
        if (onReady) onReady();
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        docImageCache.set(imageId, { status: 'error', img: null });
      };
      img.src = url;
    })
    .catch(() => docImageCache.set(imageId, { status: 'error', img: null }));
  return null;
}

function hexToRgba(hex, alpha) {
  const clean = (hex || '#d4a64f').replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  return `rgba(${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}, ${alpha})`;
}

/**
 * Processa imagem do documento preservando transparência de arquivos .png.
 * PNGs leves são mantidos originais; imagens maiores são redimensionadas mantendo canal alfa.
 */
async function processDocumentImage(file) {
  const isPng = file.type === 'image/png' || /\.png$/i.test(file.name || '');
  const imgUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Falha ao ler imagem.'));
      el.src = imgUrl;
    });

    const maxSide = 1600;
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const id = `media_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    // Mantém PNG original intacto quando já está em tamanho adequado
    if (isPng && scale === 1 && file.size <= 900 * 1024) {
      return {
        id,
        blob: file,
        mimeType: 'image/png',
        width,
        height,
        originalSize: file.size,
        compressedSize: file.size
      };
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height); // Preserva transparência do .png
    ctx.drawImage(img, 0, 0, width, height);

    const targetMime = isPng ? 'image/png' : 'image/webp';
    const blob = await new Promise((resolve) =>
      canvas.toBlob((b) => resolve(b), targetMime, isPng ? undefined : 0.88)
    );

    const finalBlob = blob || file;
    return {
      id,
      blob: finalBlob,
      mimeType: finalBlob.type || targetMime,
      width,
      height,
      originalSize: file.size,
      compressedSize: finalBlob.size
    };
  } finally {
    URL.revokeObjectURL(imgUrl);
  }
}

async function getDocPreviewUrl(imageId) {
  if (!imageId) return null;
  const rec = await getMediaRecord(imageId);
  return rec?.blob ? URL.createObjectURL(rec.blob) : null;
}

export function hitTestDocumentPin(worldX, worldY, scene, zoom) {
  const docs = (scene?.pins || []).filter((p) => p.type === 'document');
  if (!docs.length) return null;
  const { radius } = getDocGridMetrics(scene?.grid);
  const hitR = Math.max(radius * 1.25, 14 / Math.max(0.4, zoom || 1));

    for (let i = docs.length - 1; i >= 0; i--) {
    const pin = docs[i];
    if (isPinHiddenForRole(pin, state.role)) continue;
    if (state.role !== 'gm' && pin.hideAfterCollect && pin.collected) continue;
    if (Math.hypot(worldX - pin.x, worldY - pin.y) <= hitR) return pin;
  }
  return null;
}

export function drawDocumentPins(ctx, scene, zoom, role, onImageReady) {
  const docs = (scene?.pins || []).filter((p) => p.type === 'document');
  if (!docs.length) return;
  const { boxSize, radius: r } = getDocGridMetrics(scene?.grid);

    for (const pin of docs) {
    if (isPinHiddenForRole(pin, role)) continue;
    if (role !== 'gm' && pin.hideAfterCollect && pin.collected) continue;

    const color = pin.color || '#d4a64f';
    const cx = pin.x;
    const cy = pin.y;
    const isHiddenGM = role === 'gm' && Boolean(pin.hidden);

    ctx.save();
    if (isHiddenGM || (role === 'gm' && pin.hideAfterCollect && pin.collected)) {
      ctx.globalAlpha = 0.42;
    }
    const customImg = pin.imageId ? getCachedDocImage(pin.imageId, onImageReady) : null;

    if (customImg) {
      // Imagem sempre proporcional à metade de um grid de 1,5m (preservando .png)
      const scale = Math.min(boxSize / customImg.width, boxSize / customImg.height);
      const dw = customImg.width * scale;
      const dh = customImg.height * scale;

      // Sombra suave sob a imagem
      ctx.beginPath();
      ctx.ellipse(cx, cy + dh * 0.46, dw * 0.42, Math.max(3, r * 0.2), 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
      ctx.fill();

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.48)';
      ctx.shadowBlur = 8 / Math.max(0.5, zoom);
      ctx.shadowOffsetY = 2.5 / Math.max(0.5, zoom);
      ctx.drawImage(customImg, cx - dw / 2, cy - dh / 2, dw, dh);
      ctx.restore();
    } else {
      // Ícone genérico (apenas quando o documento não possui imagem)
      ctx.beginPath();
      ctx.ellipse(cx, cy + r * 0.92, r * 0.68, r * 0.24, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.92, 0, Math.PI * 2);
      ctx.fillStyle = hexToRgba(color, 0.94);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1.5, 2.2 / zoom);
      ctx.stroke();

      const pw = r * 0.86;
      const ph = r * 1.04;
      const fold = r * 0.26;
      const px = cx - pw / 2;
      const py = cy - ph / 2;

      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + pw - fold, py);
      ctx.lineTo(px + pw, py + fold);
      ctx.lineTo(px + pw, py + ph);
      ctx.lineTo(px, py + ph);
      ctx.closePath();
      ctx.fillStyle = '#f8fafc';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(px + pw - fold, py);
      ctx.lineTo(px + pw - fold, py + fold);
      ctx.lineTo(px + pw, py + fold);
      ctx.closePath();
      ctx.fillStyle = '#cbd5e1';
      ctx.fill();

      ctx.strokeStyle = '#475569';
      ctx.lineWidth = Math.max(1, 1.4 / zoom);
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const ly = py + ph * (0.42 + i * 0.19);
        const lw = i === 2 ? pw * 0.45 : pw * 0.64;
        ctx.beginPath();
        ctx.moveTo(px + pw * 0.18, ly);
        ctx.lineTo(px + pw * 0.18 + lw, ly);
        ctx.stroke();
      }
    }

    // Selo discreto se já foi guardado no inventário
    if (isDocumentInInventory(pin.id)) {
      const bx = cx + r * 0.72;
      const by = cy - r * 0.7;
      const br = r * 0.36;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fillStyle = '#10b981';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1, 1.4 / zoom);
      ctx.stroke();
      ctx.font = `800 ${Math.round(br * 1.2)}px sans-serif`;
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('✓', bx, by + 0.5);
    }

    // Nome abaixo do pin
    if (pin.name) {
      const fs = Math.max(10, 12 / Math.max(0.55, Math.min(1.6, zoom)));
      ctx.font = `600 ${fs}px Inter, system-ui, sans-serif`;
      const tw = ctx.measureText(pin.name).width;
      const lw = tw + fs * 1.3;
      const lh = fs * 1.7;
      const lx = cx - lw / 2;
      const ly = cy + r * 1.15;

      ctx.beginPath();
      ctx.roundRect(lx, ly, lw, lh, lh / 2);
      ctx.fillStyle = 'rgba(11, 14, 20, 0.85)';
      ctx.fill();
      ctx.strokeStyle = hexToRgba(color, 0.65);
      ctx.lineWidth = Math.max(1, 1.2 / zoom);
      ctx.stroke();
      ctx.fillStyle = '#f1f5f9';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pin.name, cx, ly + lh / 2 + 0.5);
    }

    if (isHiddenGM) {
      ctx.save();
      ctx.globalAlpha = 0.92;
      ctx.setLineDash([5 / zoom, 4 / zoom]);
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.22, 0, Math.PI * 2);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = Math.max(1.4, 2 / zoom);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }
}

/**
 * Visualizador do Pin Documento (funciona tanto clicando no mapa quanto abrindo do Inventário).
 */
export async function openDocumentViewer({ pin, sceneId = null, board = null, fromInventory = false }) {
  const root = document.getElementById('modal-root');
  const isGM = state.role === 'gm';
  const docKey = fromInventory ? pin.sourcePinId || pin.id : pin.id;
  const alreadySaved = fromInventory ? true : isDocumentInInventory(docKey);
  const imgUrl = await getDocPreviewUrl(pin.imageId);

  root.innerHTML = `
    <div class="modal-card modal-card-wide">
      <div class="pin-viewer-header">
        <div class="pin-avatar doc-avatar" style="border-color:${pin.color || '#d4a64f'}; background:${pin.color || '#d4a64f'}22;">
          <span class="doc-avatar-icon">📄</span>
        </div>
        <div class="pin-viewer-title">
          <h3></h3>
          <div class="pin-badges">
            <span class="mini-badge">Pin Documento</span>
            ${alreadySaved ? `<span class="mini-badge badge-ally">✓ No Inventário</span>` : ''}
          </div>
        </div>
      </div>

      <div class="modal-scroll-body">
        ${
          imgUrl
            ? `<div class="doc-image-stage" id="doc-image-stage" title="Clique para ampliar ou reduzir">
                 <img src="${imgUrl}" alt="" />
               </div>`
            : ''
        }
        <div class="pin-description-box" id="doc-view-desc"></div>
      </div>

      <div class="modal-actions modal-actions-spread">
        <div class="modal-actions-group">
          ${
            !fromInventory && isGM
              ? `<button class="btn btn-secondary" id="doc-v-edit">Editar</button>`
              : ''
          }
          ${
            fromInventory
              ? `<button class="btn btn-danger-ghost" id="doc-v-del-inv">Descartar</button>`
              : ''
          }
        </div>
        <div class="modal-actions-group">
          <button class="btn btn-secondary" id="doc-v-close">${fromInventory ? 'Voltar' : 'Fechar'}</button>
          ${
            !fromInventory
              ? alreadySaved
                ? `<button class="btn btn-primary" id="doc-v-open-inv">🎒 Abrir Inventário</button>`
                : `<button class="btn btn-primary" id="doc-v-store">📥 Guardar</button>`
              : ''
          }
        </div>
      </div>
    </div>
  `;

  root.querySelector('.pin-viewer-title h3').textContent = pin.name || 'Documento';
  const descEl = document.getElementById('doc-view-desc');
  if (pin.description?.trim()) {
    descEl.textContent = pin.description;
  } else {
    descEl.textContent = 'Sem descrição registrada.';
    descEl.classList.add('empty');
  }

  const imgStage = document.getElementById('doc-image-stage');
  if (imgStage) {
    imgStage.onclick = () => imgStage.classList.toggle('expanded');
  }

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  const close = () => {
    if (imgUrl) URL.revokeObjectURL(imgUrl);
    root.classList.add('hidden');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
  };

  document.getElementById('doc-v-close').onclick = () => {
    close();
    if (fromInventory) openInventoryModal({ board });
  };

  const editBtn = document.getElementById('doc-v-edit');
  if (editBtn && sceneId) {
    editBtn.onclick = () => {
      close();
      openDocumentEditor({ mode: 'edit', sceneId, pin, board });
    };
  }

  const storeBtn = document.getElementById('doc-v-store');
  if (storeBtn) {
    storeBtn.onclick = () => {
      const added = addToInventory({
        sourcePinId: pin.id,
        sceneId,
        type: 'document',
        name: pin.name || 'Documento',
        description: pin.description || '',
        imageId: pin.imageId || null,
        color: pin.color || '#d4a64f'
      });

      if (sceneId) {
        updatePin(sceneId, pin.id, { collected: true });
      }
      if (board) board.requestRender();

      if (added) {
        showToast(`📄 "${pin.name}" guardado no inventário!`);
      } else {
        showToast(`"${pin.name}" já está no inventário.`);
      }
      close();
    };
  }

  const openInvBtn = document.getElementById('doc-v-open-inv');
  if (openInvBtn) {
    openInvBtn.onclick = () => {
      close();
      openInventoryModal({ board });
    };
  }

  const delInvBtn = document.getElementById('doc-v-del-inv');
  if (delInvBtn) {
    delInvBtn.onclick = async () => {
      close();
      const ok = await showModalConfirm({
        title: 'Descartar do Inventário',
        message: `Remover "${pin.name}" do inventário do jogador?`,
        confirmText: 'Descartar'
      });
      if (ok) {
        removeFromInventory(pin.id);
        if (pin.sceneId && pin.sourcePinId) {
          updatePin(pin.sceneId, pin.sourcePinId, { collected: false });
        }
        if (board) board.requestRender();
        showToast(`"${pin.name}" removido do inventário.`);
      }
      openInventoryModal({ board });
    };
  }
}

/**
 * Editor de criação/edição do Pin Documento (Mestre).
 */
export async function openDocumentEditor({ mode = 'create', sceneId, pin = null, position = null, board }) {
  const root = document.getElementById('modal-root');
  const isEdit = mode === 'edit' && Boolean(pin);

  let draftImageId = isEdit ? pin.imageId || null : null;
  let draftImageUrl = await getDocPreviewUrl(draftImageId);
  const tempUrls = draftImageUrl ? [draftImageUrl] : [];

  root.innerHTML = `
    <div class="modal-card modal-card-wide">
      <h3>${isEdit ? 'Editar Pin Documento' : 'Novo Pin Documento'}</h3>
      <div class="modal-scroll-body">
        <label class="field">
          <span>Nome do Documento</span>
          <input class="modal-input" id="doc-ed-name" type="text" placeholder="Ex.: Carta Lacrada / Mapa do Tesouro" />
        </label>

        <label class="field field-inline">
          <span>Cor do Pin</span>
          <input type="color" id="doc-ed-color" />
        </label>

        <label class="field">
          <span>Descrição / Texto do Documento</span>
          <textarea class="modal-textarea" id="doc-ed-desc" rows="4" placeholder="Conteúdo, pistas ou anotações do documento..."></textarea>
        </label>

        <div class="media-upload-card">
          <div class="media-thumb media-thumb-wide doc-thumb-checkered" id="doc-ed-img-preview"></div>
          <div class="media-upload-info">
            <strong>Imagem do Documento (PNG, WebP, JPG)</strong>
            <span class="hint-text" id="doc-ed-img-status"></span>
            <div class="btn-row">
              <button type="button" class="btn btn-primary btn-sm" id="btn-upload-doc-img">Escolher Imagem</button>
              <button type="button" class="btn btn-danger-ghost btn-sm" id="btn-clear-doc-img">Remover</button>
              <input type="file" id="input-upload-doc-img" accept="image/png,image/webp,image/jpeg,image/*" hidden />
            </div>
          </div>
        </div>

        <label class="checkbox-row">
          <input type="checkbox" id="doc-ed-hide-collect" />
          <span>Ocultar do mapa para jogadores após clicar em "Guardar"</span>
        </label>
      </div>

      <div class="modal-actions modal-actions-spread">
        <div>${isEdit ? `<button class="btn btn-danger-ghost" id="doc-ed-delete">Excluir Pin</button>` : ''}</div>
        <div class="modal-actions-group">
          <button class="btn btn-secondary" id="doc-ed-cancel">Cancelar</button>
          <button class="btn btn-primary" id="doc-ed-save">${isEdit ? 'Salvar Alterações' : 'Criar Documento'}</button>
        </div>
      </div>
    </div>
  `;

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  const nameInput = document.getElementById('doc-ed-name');
  const colorInput = document.getElementById('doc-ed-color');
  const descInput = document.getElementById('doc-ed-desc');
  const hideCheck = document.getElementById('doc-ed-hide-collect');
  const imgPreview = document.getElementById('doc-ed-img-preview');
  const imgStatus = document.getElementById('doc-ed-img-status');

  nameInput.value = isEdit ? pin.name : `Documento ${(getSceneById(sceneId)?.pins?.length || 0) + 1}`;
  colorInput.value = isEdit ? pin.color || '#d4a64f' : '#d4a64f';
  attachColorPicker(colorInput);
  descInput.value = isEdit ? pin.description || '' : '';
  hideCheck.checked = isEdit ? Boolean(pin.hideAfterCollect) : false;

  const renderPreview = () => {
    imgPreview.innerHTML = draftImageUrl
      ? `<img src="${draftImageUrl}" alt="" />`
      : `<span class="thumb-empty">DOC</span>`;
    imgStatus.textContent = draftImageUrl
      ? 'Imagem pronta (transparência .png preservada).'
      : 'Opcional: suba uma imagem, carta, selo ou pergaminho.';
  };
  renderPreview();

  const fileInput = document.getElementById('input-upload-doc-img');
  document.getElementById('btn-upload-doc-img').onclick = () => fileInput.click();
  fileInput.onchange = async (e) => {
    const file = e.target.files?.[0];
    fileInput.value = '';
    if (!file) return;
    try {
      const media = await processDocumentImage(file);
      await saveMediaRecord(media);
      draftImageId = media.id;
      draftImageUrl = URL.createObjectURL(media.blob);
      tempUrls.push(draftImageUrl);
      renderPreview();
      showToast(`Imagem do documento salva (${formatBytes(media.compressedSize)}).`);
    } catch {
      showToast('Erro ao carregar imagem do documento.', 'error');
    }
  };

  document.getElementById('btn-clear-doc-img').onclick = () => {
    draftImageId = null;
    draftImageUrl = null;
    renderPreview();
  };

  const close = () => {
    tempUrls.forEach((u) => URL.revokeObjectURL(u));
    root.classList.add('hidden');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
  };

  document.getElementById('doc-ed-cancel').onclick = close;

  const delBtn = document.getElementById('doc-ed-delete');
  if (delBtn) {
    delBtn.onclick = async () => {
      close();
      const ok = await showModalConfirm({
        title: 'Excluir Pin Documento',
        message: `Deseja remover "${pin.name}" deste mapa?`,
        confirmText: 'Excluir'
      });
      if (ok) {
        removePin(sceneId, pin.id);
        board.requestRender();
        showToast(`Documento "${pin.name}" removido.`);
      }
    };
  }

  document.getElementById('doc-ed-save').onclick = () => {
    const payload = {
      name: nameInput.value.trim() || 'Documento sem título',
      color: colorInput.value,
      description: descInput.value.trim(),
      imageId: draftImageId,
      hideAfterCollect: hideCheck.checked
    };

    if (isEdit) {
      updatePin(sceneId, pin.id, payload);
      showToast(`Documento "${payload.name}" atualizado.`);
    } else {
      addDocumentPin(sceneId, {
        ...payload,
        x: position?.x ?? 400,
        y: position?.y ?? 300
      });
      showToast(`Pin Documento "${payload.name}" criado!`);
    }

    close();
    board.requestRender();
  };

  nameInput.focus();
  nameInput.select();
}

/**
 * Modal do Inventário do Jogador (exibe todos os documentos guardados).
 */
export async function openInventoryModal({ board = null } = {}) {
  const root = document.getElementById('modal-root');
  const items = Array.isArray(state.inventory) ? state.inventory : [];
  const tempUrls = [];

  const thumbs = new Map();
  for (const item of items) {
    if (item.imageId) {
      const url = await getDocPreviewUrl(item.imageId);
      if (url) {
        thumbs.set(item.id, url);
        tempUrls.push(url);
      }
    }
  }

  root.innerHTML = `
    <div class="modal-card modal-card-wide">
      <div class="pin-viewer-header">
        <div class="pin-avatar doc-avatar">
          <span class="doc-avatar-icon">🎒</span>
        </div>
        <div class="pin-viewer-title">
          <h3>Inventário do Jogador</h3>
          <div class="pin-badges">
            <span class="mini-badge">${items.length} ${items.length === 1 ? 'documento guardado' : 'documentos guardados'}</span>
          </div>
        </div>
      </div>

      <div class="modal-scroll-body">
        <div id="inventory-grid" class="inventory-grid"></div>
      </div>

      <div class="modal-actions">
        <button class="btn btn-secondary" id="inv-close-btn">Fechar</button>
      </div>
    </div>
  `;

  const gridEl = document.getElementById('inventory-grid');
  const close = () => {
    tempUrls.forEach((u) => URL.revokeObjectURL(u));
    root.classList.add('hidden');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
  };

  if (!items.length) {
    gridEl.innerHTML = `<p class="hint-text">Nenhum documento guardado ainda. Clique em um Pin Documento no mapa e use o botão <strong>Guardar</strong>.</p>`;
  } else {
    items.forEach((item) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'inventory-card';
      const thumbUrl = thumbs.get(item.id);
      card.innerHTML = `
        <div class="inventory-thumb doc-thumb-checkered" style="border-color:${item.color || '#d4a64f'}">
          ${thumbUrl ? `<img src="${thumbUrl}" alt="" />` : `<span class="inv-doc-fallback">📄</span>`}
        </div>
        <div class="inventory-info">
          <strong></strong>
          <span class="hint-text"></span>
        </div>
      `;
      card.querySelector('strong').textContent = item.name || 'Documento';
      const snippet = (item.description || '').trim();
      card.querySelector('.hint-text').textContent = snippet
        ? snippet.slice(0, 72) + (snippet.length > 72 ? '…' : '')
        : 'Clique para abrir o documento';

      card.onclick = () => {
        close();
        openDocumentViewer({ pin: item, board, fromInventory: true });
      };
      gridEl.appendChild(card);
    });
  }

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');
  document.getElementById('inv-close-btn').onclick = close;
}
// FIM DO DOCUMENTS.JS
