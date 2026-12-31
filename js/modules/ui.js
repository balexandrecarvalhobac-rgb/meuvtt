/**
 * Interface do usuário, painéis de calibração do grid,
 * gerenciador de cenas e modais/toasts próprios do sistema.
 */

import {
  state,
  getActiveScene,
  setRole,
  addScene,
  selectScene,
  renameScene,
  removeScene,
  updateActiveScene,
  updateActiveGrid,
  getSerializableProject,
  hydrateProject
} from '../core/state.js';
import { compressImage, formatBytes } from '../core/media.js';
import {
  saveMediaRecord,
  exportBundleJSON,
  importBundleJSON
} from '../core/storage.js';
import { GRID_LABELS } from './grid.js';

export function showToast(message, type = 'info') {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

export function showModalPrompt({ title, message = '', defaultValue = '', confirmText = 'Salvar' }) {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-card">
        <h3>${title}</h3>
        ${message ? `<p>${message}</p>` : ''}
        <input class="modal-input" id="modal-prompt-input" type="text" />
        <div class="modal-actions">
          <button class="btn btn-secondary" id="modal-cancel">Cancelar</button>
          <button class="btn btn-primary" id="modal-confirm">${confirmText}</button>
        </div>
      </div>
    `;
    root.classList.remove('hidden');
    root.setAttribute('aria-hidden', 'false');

    const input = document.getElementById('modal-prompt-input');
    input.value = defaultValue;
    input.focus();
    input.select();

    const close = (val) => {
      root.classList.add('hidden');
      root.setAttribute('aria-hidden', 'true');
      root.innerHTML = '';
      resolve(val);
    };

    document.getElementById('modal-cancel').onclick = () => close(null);
    document.getElementById('modal-confirm').onclick = () => close(input.value);
    input.onkeydown = (e) => {
      if (e.key === 'Enter') close(input.value);
      if (e.key === 'Escape') close(null);
    };
  });
}

export function showModalConfirm({ title, message, confirmText = 'Confirmar' }) {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-card">
        <h3>${title}</h3>
        <p>${message}</p>
        <div class="modal-actions">
          <button class="btn btn-secondary" id="modal-cancel">Cancelar</button>
          <button class="btn btn-danger-ghost" id="modal-confirm">${confirmText}</button>
        </div>
      </div>
    `;
    root.classList.remove('hidden');
    root.setAttribute('aria-hidden', 'false');

    const close = (val) => {
      root.classList.add('hidden');
      root.setAttribute('aria-hidden', 'true');
      root.innerHTML = '';
      resolve(val);
    };

    document.getElementById('modal-cancel').onclick = () => close(false);
    document.getElementById('modal-confirm').onclick = () => close(true);
  });
}

export function initUI(board) {
  const sidebar = document.getElementById('sidebar');
  const sceneListEl = document.getElementById('scene-list');
  const activeSceneLabel = document.getElementById('active-scene-label');
  const mapMediaInfo = document.getElementById('map-media-info');

  const inputMapWidth = document.getElementById('input-map-width');
  const inputMapHeight = document.getElementById('input-map-height');
  const inputMapBg = document.getElementById('input-map-bg');

  const selectGridType = document.getElementById('select-grid-type');
  const inputGridSize = document.getElementById('input-grid-size');
  const inputGridOx = document.getElementById('input-grid-ox');
  const inputGridOy = document.getElementById('input-grid-oy');
  const inputGridColor = document.getElementById('input-grid-color');
  const inputGridOpacity = document.getElementById('input-grid-opacity');
  const checkGridHover = document.getElementById('check-grid-hover');

  const valGridSize = document.getElementById('val-grid-size');
  const valGridOx = document.getElementById('val-grid-ox');
  const valGridOy = document.getElementById('val-grid-oy');
  const valGridOpacity = document.getElementById('val-grid-opacity');
  const hudGridMode = document.getElementById('hud-grid-mode');

  // Toggle sidebar
  document.getElementById('btn-toggle-sidebar').onclick = () => {
    sidebar.classList.toggle('collapsed');
  };

  // Alternar Mestre / Jogador
  document.querySelectorAll('.role-btn').forEach((btn) => {
    btn.onclick = () => {
      setRole(btn.dataset.role);
      document.querySelectorAll('.role-btn').forEach((b) =>
        b.classList.toggle('active', b.dataset.role === state.role)
      );
      showToast(state.role === 'gm' ? 'Modo Mestre ativado' : 'Modo Jogador ativado');
    };
  });

  // Câmera
  document.getElementById('btn-zoom-in').onclick = () => board.zoomBy(1.2);
  document.getElementById('btn-zoom-out').onclick = () => board.zoomBy(1 / 1.2);
  document.getElementById('btn-zoom-fit').onclick = () => board.fitToScreen();

  // Nova Cena
  document.getElementById('btn-new-scene').onclick = async () => {
    const name = await showModalPrompt({
      title: 'Nova Cena / Mapa',
      defaultValue: `Mapa ${state.scenes.length + 1}`,
      confirmText: 'Criar'
    });
    if (name && name.trim()) {
      addScene(name.trim());
      await board.syncSceneImage();
      board.fitToScreen();
      showToast(`Cena "${name.trim()}" criada.`);
    }
  };

  // Upload de Mapa com Compressão WebP + IndexedDB
  const inputUploadMap = document.getElementById('input-upload-map');
  document.getElementById('btn-upload-map').onclick = () => inputUploadMap.click();

  inputUploadMap.onchange = async (e) => {
    const file = e.target.files?.[0];
    inputUploadMap.value = '';
    if (!file) return;

    try {
      showToast('Comprimindo mapa para WebP...');
      const media = await compressImage(file, { maxSide: 2048, quality: 0.82 });
      await saveMediaRecord(media);

      updateActiveScene({
        imageId: media.id,
        width: media.width,
        height: media.height,
        imageMeta: {
          originalSize: media.originalSize,
          compressedSize: media.compressedSize,
          width: media.width,
          height: media.height
        }
      });

      await board.syncSceneImage();
      board.fitToScreen();
      showToast(
        `Mapa salvo em WebP: ${formatBytes(media.originalSize)} → ${formatBytes(media.compressedSize)}`
      );
    } catch (err) {
      console.error(err);
      showToast('Erro ao processar a imagem do mapa.', 'error');
    }
  };

  document.getElementById('btn-clear-map').onclick = async () => {
    const scene = getActiveScene();
    if (!scene?.imageId) return;
    updateActiveScene({ imageId: null, imageMeta: null });
    await board.syncSceneImage();
    showToast('Imagem removida da cena.');
  };

  // Dimensões e Cor de fundo
  inputMapWidth.onchange = () => {
    const w = Math.max(400, Math.min(8000, Number(inputMapWidth.value) || 1600));
    updateActiveScene({ width: w });
  };

  inputMapHeight.onchange = () => {
    const h = Math.max(400, Math.min(8000, Number(inputMapHeight.value) || 1000));
    updateActiveScene({ height: h });
  };

  inputMapBg.oninput = () => updateActiveScene({ bgColor: inputMapBg.value });

  // Controles de Grid
  selectGridType.onchange = () => updateActiveGrid({ type: selectGridType.value });
  inputGridSize.oninput = () => updateActiveGrid({ size: Number(inputGridSize.value) });
  inputGridOx.oninput = () => updateActiveGrid({ offsetX: Number(inputGridOx.value) });
  inputGridOy.oninput = () => updateActiveGrid({ offsetY: Number(inputGridOy.value) });
  inputGridColor.oninput = () => updateActiveGrid({ color: inputGridColor.value });
  inputGridOpacity.oninput = () => updateActiveGrid({ opacity: Number(inputGridOpacity.value) });
  checkGridHover.onchange = () => updateActiveGrid({ showHover: checkGridHover.checked });

  // Botões de ajuste fino (-1 / +1)
  document.querySelectorAll('.step-btn').forEach((btn) => {
    btn.onclick = () => {
      const target = document.getElementById(btn.dataset.stepTarget);
      if (!target) return;
      const step = Number(btn.dataset.step);
      const next = Math.min(
        Number(target.max),
        Math.max(Number(target.min), Number(target.value) + step)
      );
      target.value = next;
      target.dispatchEvent(new Event('input'));
    };
  });

  // Exportar / Importar .json
  document.getElementById('btn-export-json').onclick = async () => {
    try {
      await exportBundleJSON(getSerializableProject());
      showToast('Backup .json exportado com sucesso.');
    } catch (err) {
      console.error(err);
      showToast('Falha ao exportar backup.', 'error');
    }
  };

  const inputImportJson = document.getElementById('input-import-json');
  document.getElementById('btn-import-json').onclick = () => inputImportJson.click();

  inputImportJson.onchange = async (e) => {
    const file = e.target.files?.[0];
    inputImportJson.value = '';
    if (!file) return;

    try {
      const imported = await importBundleJSON(file);
      hydrateProject(imported);
      await board.syncSceneImage();
      board.fitToScreen();
      showToast('Campanha importada e salva no IndexedDB.');
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Erro ao importar arquivo .json.', 'error');
    }
  };

  // Renderização da UI quando o estado mudar
  function syncUI() {
    const scene = getActiveScene();
    if (!scene) return;

    activeSceneLabel.textContent = scene.name;
    inputMapWidth.value = scene.width;
    inputMapHeight.value = scene.height;
    inputMapBg.value = scene.bgColor || '#1b2230';

    if (scene.imageId && scene.imageMeta) {
      mapMediaInfo.textContent = `WebP salvo (${scene.imageMeta.width}×${scene.imageMeta.height} • ${formatBytes(scene.imageMeta.compressedSize)})`;
    } else if (scene.imageId) {
      mapMediaInfo.textContent = 'Imagem WebP ativa no IndexedDB.';
    } else {
      mapMediaInfo.textContent = 'Sem imagem carregada (usando fundo chapado).';
    }

    const g = scene.grid;
    selectGridType.value = g.type;
    inputGridSize.value = g.size;
    inputGridOx.value = g.offsetX;
    inputGridOy.value = g.offsetY;
    inputGridColor.value = g.color;
    inputGridOpacity.value = g.opacity;
    checkGridHover.checked = g.showHover !== false;

    valGridSize.textContent = `${g.size} px`;
    valGridOx.textContent = `${g.offsetX} px`;
    valGridOy.textContent = `${g.offsetY} px`;
    valGridOpacity.textContent = `${Math.round(g.opacity * 100)}%`;
    hudGridMode.textContent = GRID_LABELS[g.type] || g.type;

    // Lista de cenas
    sceneListEl.innerHTML = '';
    for (const s of state.scenes) {
      const item = document.createElement('div');
      item.className = `scene-item ${s.id === scene.id ? 'active' : ''}`;
      item.innerHTML = `
        <span class="scene-item-name"></span>
        <div class="scene-item-actions">
          <button class="mini-btn btn-rename" title="Renomear">✎</button>
          <button class="mini-btn btn-delete" title="Excluir">✕</button>
        </div>
      `;
      item.querySelector('.scene-item-name').textContent = s.name;

      item.onclick = async () => {
        if (s.id === state.activeSceneId) return;
        selectScene(s.id);
        await board.syncSceneImage();
        board.fitToScreen();
      };

      item.querySelector('.btn-rename').onclick = async (ev) => {
        ev.stopPropagation();
        const nextName = await showModalPrompt({
          title: 'Renomear Cena',
          defaultValue: s.name
        });
        if (nextName) renameScene(s.id, nextName);
      };

      item.querySelector('.btn-delete').onclick = async (ev) => {
        ev.stopPropagation();
        if (state.scenes.length <= 1) {
          showToast('Mantenha pelo menos uma cena ativa.', 'error');
          return;
        }
        const ok = await showModalConfirm({
          title: 'Excluir Cena',
          message: `Deseja remover "${s.name}" da campanha?`,
          confirmText: 'Excluir'
        });
        if (ok) {
          removeScene(s.id);
          await board.syncSceneImage();
          board.fitToScreen();
        }
      };

      sceneListEl.appendChild(item);
    }
  }

  return { syncUI };
}
