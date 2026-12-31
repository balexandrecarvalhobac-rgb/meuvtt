/**
 * Ponto de entrada do VTT Modular.
 * Conecta IndexedDB, Estado, Motor de Tabuleiro e Interface.
 */

import {
  getActiveScene,
  movePin,
  hydrateProject,
  subscribe,
  getSerializableProject
} from './core/state.js';
import {
  initStorage,
  loadProjectState,
  saveProjectState
} from './core/storage.js';
import { BoardEngine } from './modules/board.js';
import { initUI, showToast } from './modules/ui.js';
import { openPinViewer, openPinEditor } from './modules/pins.js';

let saveTimer = null;

function scheduleAutoSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveProjectState(getSerializableProject()).catch((err) => {
      console.error('Erro no auto-save:', err);
    });
  }, 250);
}

async function bootstrap() {
  const canvas = document.getElementById('board-canvas');
  const hudZoom = document.getElementById('hud-zoom');
  const hudCoords = document.getElementById('hud-cell-coords');

    let ui = null;

  const board = new BoardEngine(canvas, {
    onCameraChange: (cam) => {
      hudZoom.textContent = `${Math.round(cam.zoom * 100)}%`;
    },
    onCellHover: (cell) => {
      hudCoords.textContent = cell
        ? `Célula: Col ${cell.col}, Lin ${cell.row}`
        : 'Célula: —';
    },
    onPlacePin: (_mode, worldPos) => {
      if (ui) ui.syncPlacementUI(false);
      const scene = getActiveScene();
      if (!scene) return;
      openPinEditor({ mode: 'create', sceneId: scene.id, position: worldPos, board });
    },
    onPinClick: (pin) => {
      const scene = getActiveScene();
      if (!scene) return;
      openPinViewer({ pin, sceneId: scene.id, board });
    },
    onPinMoved: (pin) => {
      const scene = getActiveScene();
      if (!scene) return;
      movePin(scene.id, pin.id, pin.x, pin.y);
    }
  });

  ui = initUI(board);
  subscribe((_state, reason) => {
    ui.syncUI();
    board.requestRender();
    if (reason !== 'hydrate' && reason !== 'role') {
      scheduleAutoSave();
    }
  });

  try {
    await initStorage();
    const saved = await loadProjectState();
    hydrateProject(saved);
  } catch (err) {
    console.error(err);
    hydrateProject(null);
    showToast('IndexedDB indisponível; rodando em memória.', 'error');
  }

  await board.syncSceneImage();
  board.fitToScreen();
}

bootstrap();
