/**
 * Fonte única da verdade do VTT.
 * Preparado para receber novos módulos (tokens, névoa, fichas, rede)
 * mantendo compatibilidade com saves .json.
 */

const listeners = new Set();

export function createDefaultScene(name = 'Cena Inicial') {
  return {
    id: `scene_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name,
    width: 1600,
    height: 1000,
    bgColor: '#1b2230',
    imageId: null,
    imageMeta: null, // { originalSize, compressedSize, width, height }
    grid: {
      type: 'square-flat', // none | square-flat | square-iso | hex-flat | hex-iso
      size: 70,
      offsetX: 0,
      offsetY: 0,
      color: '#9fb8ff',
      opacity: 0.4,
      showHover: true
    },
    tokens: [], // Reservado para a próxima etapa
    fog: null   // Reservado para a próxima etapa
  };
}

export const state = {
  version: 1,
  role: 'gm', // 'gm' | 'player'
  activeSceneId: null,
  scenes: [],
  sheets: [] // Reservado para o módulo de fichas genéricas
};

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notify(reason = 'state') {
  for (const fn of listeners) {
    fn(state, reason);
  }
}

export function getActiveScene() {
  return state.scenes.find((s) => s.id === state.activeSceneId) || state.scenes[0] || null;
}

export function setRole(role) {
  state.role = role === 'player' ? 'player' : 'gm';
  document.body.dataset.role = state.role;
  notify('role');
}

export function hydrateProject(data) {
  if (data && Array.isArray(data.scenes) && data.scenes.length > 0) {
    state.version = data.version || 1;
    state.scenes = data.scenes;
    state.activeSceneId = data.activeSceneId || data.scenes[0].id;
    state.sheets = Array.isArray(data.sheets) ? data.sheets : [];
  } else {
    const initial = createDefaultScene('Mapa de Teste');
    state.scenes = [initial];
    state.activeSceneId = initial.id;
    state.sheets = [];
  }
  notify('hydrate');
}

export function addScene(name) {
  const scene = createDefaultScene(name);
  state.scenes.push(scene);
  state.activeSceneId = scene.id;
  notify('scenes');
  return scene;
}

export function selectScene(sceneId) {
  if (state.scenes.some((s) => s.id === sceneId)) {
    state.activeSceneId = sceneId;
    notify('activeScene');
  }
}

export function renameScene(sceneId, newName) {
  const scene = state.scenes.find((s) => s.id === sceneId);
  if (scene && newName.trim()) {
    scene.name = newName.trim();
    notify('scenes');
  }
}

export function removeScene(sceneId) {
  if (state.scenes.length <= 1) return false;
  state.scenes = state.scenes.filter((s) => s.id !== sceneId);
  if (state.activeSceneId === sceneId) {
    state.activeSceneId = state.scenes[0].id;
  }
  notify('scenes');
  return true;
}

export function updateActiveScene(patch) {
  const scene = getActiveScene();
  if (!scene) return;
  Object.assign(scene, patch);
  notify('sceneUpdate');
}

export function updateActiveGrid(patch) {
  const scene = getActiveScene();
  if (!scene) return;
  Object.assign(scene.grid, patch);
  notify('gridUpdate');
}

export function getSerializableProject() {
  return {
    version: state.version,
    activeSceneId: state.activeSceneId,
    scenes: state.scenes,
    sheets: state.sheets
  };
}
