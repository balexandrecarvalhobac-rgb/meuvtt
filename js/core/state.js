/**
 * Fonte única da verdade do VTT.
 * Preparado para receber novos módulos (tokens, névoa, fichas, rede)
 * mantendo compatibilidade com saves .json.
 */

const listeners = new Set();

export function createDefaultScene(name = 'Mapa Principal', parentId = null, parentPinId = null) {
  return {
    id: `scene_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name,
    parentId,
    parentPinId,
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
    pins: [],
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
    state.scenes = data.scenes.map((s) => ({
      parentId: null,
      parentPinId: null,
      pins: [],
      ...s
    }));
    state.activeSceneId = state.scenes.some((s) => s.id === data.activeSceneId)
      ? data.activeSceneId
      : state.scenes[0].id;
    state.sheets = Array.isArray(data.sheets) ? data.sheets : [];
  } else {
    const initial = createDefaultScene('Mapa Principal');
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
export function getSceneById(sceneId) {
  return state.scenes.find((s) => s.id === sceneId) || null;
}

export function getSceneBreadcrumb(sceneId = state.activeSceneId) {
  const trail = [];
  const visited = new Set();
  let current = getSceneById(sceneId);

  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    trail.unshift(current);
    current = current.parentId ? getSceneById(current.parentId) : null;
  }
  return trail;
}

export function updateSceneById(sceneId, patch) {
  const scene = getSceneById(sceneId);
  if (!scene) return;
  Object.assign(scene, patch);
  notify('sceneUpdate');
}

export function addLocalPin(parentSceneId, config) {
  const parentScene = getSceneById(parentSceneId);
  if (!parentScene) return null;

  const pinId = `pin_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const subScene = createDefaultScene(
    config.name || 'Novo Local',
    parentScene.id,
    pinId
  );

  // Herda o tipo e estilo de grid do mapa pai como ponto de partida
  subScene.grid = { ...parentScene.grid };

  if (config.submapImage) {
    subScene.imageId = config.submapImage.id;
    subScene.width = config.submapImage.width || subScene.width;
    subScene.height = config.submapImage.height || subScene.height;
    subScene.imageMeta = config.submapImage.meta || null;
  }

  const pin = {
    id: pinId,
    type: 'local',
    name: config.name || 'Novo Local',
    x: config.x ?? parentScene.width / 2,
    y: config.y ?? parentScene.height / 2,
    color: config.color || '#7c9cff',
    imageId: config.imageId || null,
    description: config.description || '',
    password: config.password || '',
    effect: config.effect || 'float',
    isOpen: Boolean(config.isOpen),
    targetSceneId: subScene.id
  };

  if (!Array.isArray(parentScene.pins)) parentScene.pins = [];
  parentScene.pins.push(pin);
  state.scenes.push(subScene);

  notify('pins');
  return { pin, subScene };
}

export function updatePin(sceneId, pinId, patch) {
  const scene = getSceneById(sceneId);
  const pin = scene?.pins?.find((p) => p.id === pinId);
  if (!pin) return;

  Object.assign(pin, patch);

  if (patch.name && pin.targetSceneId) {
    const sub = getSceneById(pin.targetSceneId);
    if (sub) sub.name = patch.name;
  }
  notify('pins');
}

export function movePin(sceneId, pinId, x, y) {
  const scene = getSceneById(sceneId);
  const pin = scene?.pins?.find((p) => p.id === pinId);
  if (!pin) return;
  pin.x = x;
  pin.y = y;
  notify('pinMove');
}

function collectDescendantSceneIds(rootSceneId, outSet) {
  if (!rootSceneId || outSet.has(rootSceneId)) return;
  outSet.add(rootSceneId);
  const sc = getSceneById(rootSceneId);
  if (!sc) return;
  for (const p of sc.pins || []) {
    if (p.targetSceneId) {
      collectDescendantSceneIds(p.targetSceneId, outSet);
    }
  }
}

export function removePin(sceneId, pinId) {
  const scene = getSceneById(sceneId);
  if (!scene?.pins) return;

  const pin = scene.pins.find((p) => p.id === pinId);
  if (!pin) return;

  scene.pins = scene.pins.filter((p) => p.id !== pinId);

  if (pin.targetSceneId) {
    const toDelete = new Set();
    collectDescendantSceneIds(pin.targetSceneId, toDelete);
    state.scenes = state.scenes.filter((s) => !toDelete.has(s.id));

    if (toDelete.has(state.activeSceneId)) {
      state.activeSceneId = scene.id;
    }
  }

  notify('pins');
}
