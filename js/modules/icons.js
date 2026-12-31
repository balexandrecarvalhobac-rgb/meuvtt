/**
 * Biblioteca exclusiva de ícones vetoriais de RPG do VTT.
 * Renderiza com nitidez tanto nos seletores HTML quanto em medalhões no Canvas.
 */

export const ICON_CATEGORIES = {
  local: 'Locais',
  document: 'Documentos & Itens',
  npc: 'Personagens & Perigo'
};

export const RPG_ICONS = [
  // LOCAIS (8)
  {
    id: 'compass',
    label: 'Rosa dos Ventos',
    category: 'local',
    svg: '<circle cx="12" cy="12" r="9" opacity="0.22" fill="currentColor"/><circle cx="12" cy="12" r="9"/><polygon points="12,4 14.4,9.6 20,12 14.4,14.4 12,20 9.6,14.4 4,12 9.6,9.6" fill="currentColor" fill-opacity="0.28"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/>'
  },
  {
    id: 'castle',
    label: 'Castelo',
    category: 'local',
    svg: '<path d="M4 20V8h3v3h2V6h6v5h2V8h3v12H4z" fill="currentColor" fill-opacity="0.22"/><path d="M4 20V8h3v3h2V6h6v5h2V8h3v12H4z"/><path d="M10 20v-4a2 2 0 0 1 4 0v4"/><path d="M9 6V4M12 6V4M15 6V4"/>'
  },
  {
    id: 'tavern',
    label: 'Taverna',
    category: 'local',
    svg: '<path d="M5 7h10v10a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V7z" fill="currentColor" fill-opacity="0.24"/><path d="M5 7h10v10a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V7z"/><path d="M15 9h2.5a2.5 2.5 0 0 1 0 5H15"/><path d="M6 7c0-2 1.8-3 3.5-2.2C10.5 3.8 13.5 4 14 7"/><path d="M8.5 11v5M11.5 11v5"/>'
  },
  {
    id: 'dungeon',
    label: 'Masmorra',
    category: 'local',
    svg: '<path d="M5 20V11a7 7 0 0 1 14 0v9H5z" fill="currentColor" fill-opacity="0.2"/><path d="M5 20V11a7 7 0 0 1 14 0v9"/><path d="M3 20h18M9 6v14M12 4.2V20M15 6v14M5 12h14M5 16h14"/>'
  },
  {
    id: 'tower',
    label: 'Torre Arcana',
    category: 'local',
    svg: '<path d="M8 20l1-10h6l1 10H8z" fill="currentColor" fill-opacity="0.22"/><path d="M7 20h10M8 20l1-10h6l1 10"/><path d="M7.5 10L12 3l4.5 7h-9z" fill="currentColor" fill-opacity="0.32"/><circle cx="12" cy="13.5" r="1.3" fill="currentColor"/>'
  },
  {
    id: 'camp',
    label: 'Acampamento',
    category: 'local',
    svg: '<path d="M3 19L12 5l9 14H3z" fill="currentColor" fill-opacity="0.22"/><path d="M3 19L12 5l9 14H3z"/><path d="M9.5 19l2.5-5 2.5 5"/><path d="M10.5 3l3 4M13.5 3l-3 4"/>'
  },
  {
    id: 'forest',
    label: 'Floresta',
    category: 'local',
    svg: '<path d="M12 3l5 6h-2.5l3.5 5h-3l3 4H6l3-4H6l3.5-5H7l5-6z" fill="currentColor" fill-opacity="0.25"/><path d="M12 3l5 6h-2.5l3.5 5h-3l3 4H6l3-4H6l3.5-5H7l5-6z"/><path d="M12 18v3"/>'
  },
  {
    id: 'portal',
    label: 'Portal Rúnico',
    category: 'local',
    svg: '<ellipse cx="12" cy="12" rx="6.5" ry="9" fill="currentColor" fill-opacity="0.18"/><ellipse cx="12" cy="12" rx="6.5" ry="9"/><ellipse cx="12" cy="12" rx="3.2" ry="5.5"/><path d="M12 3v2M12 19v2M5.5 12h2M16.5 12h2"/>'
  },

  // DOCUMENTOS & ITENS (8)
  {
    id: 'scroll',
    label: 'Pergaminho',
    category: 'document',
    svg: '<path d="M6 5h10a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 1-2z" fill="currentColor" fill-opacity="0.2"/><path d="M7 5h11a2 2 0 0 1 0 4h-1v9a2 2 0 0 1-2 2H6a2 2 0 0 1 0-4h1V7a2 2 0 0 1 0-2z"/><path d="M9.5 10.5h5M9.5 13.5h5M9.5 16.5h3"/>'
  },
  {
    id: 'book',
    label: 'Grimório',
    category: 'document',
    svg: '<path d="M5 4h11a3 3 0 0 1 3 3v13H7a2 2 0 0 1-2-2V4z" fill="currentColor" fill-opacity="0.22"/><path d="M5 4h11a3 3 0 0 1 3 3v13H7a2 2 0 0 1-2-2V4z"/><path d="M5 17h14M12 8l1.2 2.4 2.6.4-1.9 1.8.4 2.6L12 14l-2.3 1.2.4-2.6-1.9-1.8 2.6-.4L12 8z"/>'
  },
  {
    id: 'letter',
    label: 'Carta Lacrada',
    category: 'document',
    svg: '<rect x="3" y="6" width="18" height="12" rx="2" fill="currentColor" fill-opacity="0.2"/><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3.5 7l8.5 6 8.5-6"/><circle cx="12" cy="13" r="2.2" fill="currentColor"/>'
  },
  {
    id: 'map',
    label: 'Mapa Dobrado',
    category: 'document',
    svg: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2V6z" fill="currentColor" fill-opacity="0.2"/><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2V6z"/><path d="M9 4v14M15 6v14M11 11l2 2m0-2l-2 2"/>'
  },
  {
    id: 'chest',
    label: 'Baú',
    category: 'document',
    svg: '<path d="M4 10h16v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19v-9z" fill="currentColor" fill-opacity="0.22"/><path d="M4 10a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19v-9z"/><path d="M4 10h16M10 10v3h4v-3M12 13v2"/>'
  },
  {
    id: 'key',
    label: 'Chave Antiga',
    category: 'document',
    svg: '<circle cx="8" cy="12" r="4" fill="currentColor" fill-opacity="0.22"/><circle cx="8" cy="12" r="4"/><path d="M12 12h9M17 12v3M20 12v2.5"/>'
  },
  {
    id: 'potion',
    label: 'Poção',
    category: 'document',
    svg: '<path d="M9 3h6M10 3v4.5L5.5 15a4 4 0 0 0 3.4 6h6.2a4 4 0 0 0 3.4-6L14 7.5V3"/><path d="M6.8 15h10.4l1.3 2.2A3.4 3.4 0 0 1 15.6 21H8.4a3.4 3.4 0 0 1-2.9-3.8L6.8 15z" fill="currentColor" fill-opacity="0.32"/>'
  },
  {
    id: 'relic',
    label: 'Relíquia',
    category: 'document',
    svg: '<polygon points="12,2.5 19,9.5 12,21.5 5,9.5" fill="currentColor" fill-opacity="0.25"/><polygon points="12,2.5 19,9.5 12,21.5 5,9.5"/><path d="M5 9.5h14M12 2.5l-3 7 3 12 3-12-3-7z"/>'
  },

  // PERSONAGENS & PERIGO (8)
  {
    id: 'skull',
    label: 'Inimigo / Crânio',
    category: 'npc',
    svg: '<path d="M12 3.5c-4.4 0-7.5 3-7.5 6.8 0 2.3 1.1 4.1 2.8 5.2V19a1.5 1.5 0 0 0 1.5 1.5h6.4a1.5 1.5 0 0 0 1.5-1.5v-3.5c1.7-1.1 2.8-2.9 2.8-5.2 0-3.8-3.1-6.8-7.5-6.8z" fill="currentColor" fill-opacity="0.22"/><path d="M12 3.5c-4.4 0-7.5 3-7.5 6.8 0 2.3 1.1 4.1 2.8 5.2V19a1.5 1.5 0 0 0 1.5 1.5h6.4a1.5 1.5 0 0 0 1.5-1.5v-3.5c1.7-1.1 2.8-2.9 2.8-5.2 0-3.8-3.1-6.8-7.5-6.8z"/><circle cx="9.2" cy="11.2" r="1.4" fill="currentColor"/><circle cx="14.8" cy="11.2" r="1.4" fill="currentColor"/><path d="M10 17.5v3M12 17.5v3M14 17.5v3"/>'
  },
  {
    id: 'sword',
    label: 'Espada',
    category: 'npc',
    svg: '<path d="M18.5 3.5L20.5 5.5 11 15l-2-2 9.5-9.5z" fill="currentColor" fill-opacity="0.28"/><path d="M19 3l2 2-10 10-2-2L19 3z"/><path d="M7 11l6 6M8.5 15.5L5 19l-1.5 1.5M5 17.5l1.5 1.5"/>'
  },
  {
    id: 'shield',
    label: 'Guardião',
    category: 'npc',
    svg: '<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6L12 3z" fill="currentColor" fill-opacity="0.24"/><path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6L12 3z"/><path d="M12 3v18M5.2 10h13.6"/>'
  },
  {
    id: 'hood',
    label: 'Viajante / NPC',
    category: 'npc',
    svg: '<path d="M12 3.5c-3.2 0-5.8 2.8-6.4 7L4 19.5h16l-1.6-9c-.6-4.2-3.2-7-6.4-7z" fill="currentColor" fill-opacity="0.22"/><path d="M12 3.5c-3.2 0-5.8 2.8-6.4 7L4 19.5h16l-1.6-9c-.6-4.2-3.2-7-6.4-7z"/><path d="M8.8 11c.5-2.4 1.6-3.8 3.2-3.8s2.7 1.4 3.2 3.8c-.9 1.6-2 2.4-3.2 2.4s-2.3-.8-3.2-2.4z" fill="currentColor" fill-opacity="0.45"/>'
  },
  {
    id: 'crown',
    label: 'Nobre / Chefe',
    category: 'npc',
    svg: '<path d="M3.5 17.5L5 8l4.5 4L12 6l2.5 6L19 8l1.5 9.5h-17z" fill="currentColor" fill-opacity="0.26"/><path d="M3.5 17.5L5 8l4.5 4L12 6l2.5 6L19 8l1.5 9.5h-17z"/><path d="M4 20h16"/>'
  },
  {
    id: 'dragon',
    label: 'Fera / Monstro',
    category: 'npc',
    svg: '<path d="M5 17c1-5 4-9 8-11 2 1 4 3 5 5l-3 1 2 3-4 1c-1 2.5-4 4-8 4z" fill="currentColor" fill-opacity="0.24"/><path d="M5 17c1-5 4-9 8-11 2 1 4 3 5 5l-3 1 2 3-4 1c-1 2.5-4 4-8 4z"/><path d="M8 5l2 3M11 4l1 3"/><circle cx="13" cy="9.5" r="1" fill="currentColor"/>'
  },
  {
    id: 'eye',
    label: 'Arcano / Segredo',
    category: 'npc',
    svg: '<path d="M2.5 12s3.8-6.5 9.5-6.5S21.5 12 21.5 12s-3.8 6.5-9.5 6.5S2.5 12 2.5 12z" fill="currentColor" fill-opacity="0.2"/><path d="M2.5 12s3.8-6.5 9.5-6.5S21.5 12 21.5 12s-3.8 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3.2"/><path d="M12 9.2v5.6"/>'
  },
  {
    id: 'star',
    label: 'Herói / Jogador',
    category: 'npc',
    svg: '<polygon points="12,2.5 14.3,8.6 20.8,9 15.8,13.1 17.4,19.5 12,15.8 6.6,19.5 8.2,13.1 3.2,9 9.7,8.6" fill="currentColor" fill-opacity="0.28"/><polygon points="12,2.5 14.3,8.6 20.8,9 15.8,13.1 17.4,19.5 12,15.8 6.6,19.5 8.2,13.1 3.2,9 9.7,8.6"/>'
  }
];

const iconMap = new Map(RPG_ICONS.map((i) => [i.id, i]));
const rasterCache = new Map();

export function getDefaultIconForPin(pin) {
  if (!pin) return 'compass';
  if (pin.type === 'document') return 'scroll';
  if (pin.type === 'npc') {
    if (pin.roleTag === 'player') return 'star';
    if (pin.roleTag === 'npc') return 'hood';
    return 'skull';
  }
  return 'compass';
}

export function getIconMarkup(iconId, size = 22) {
  const def = iconMap.get(iconId) || iconMap.get('compass');
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${def.svg}</svg>`;
}

function getCachedIconImage(iconId, strokeColor, onReady) {
  const key = `${iconId}|${strokeColor}`;
  const cached = rasterCache.get(key);
  if (cached) return cached.status === 'ready' ? cached.img : null;

  const def = iconMap.get(iconId) || iconMap.get('compass');
  const svgStr = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 24 24" fill="none" stroke="${strokeColor}" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" color="${strokeColor}">${def.svg}</svg>`;
  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgStr)}`;

  rasterCache.set(key, { status: 'loading', img: null });
  const img = new Image();
  img.onload = () => {
    rasterCache.set(key, { status: 'ready', img });
    if (onReady) onReady();
  };
  img.onerror = () => rasterCache.set(key, { status: 'error', img: null });
  img.src = dataUrl;
  return null;
}

/**
 * Desenha um medalhão exclusivo de RPG no Canvas (100% em escala de mundo/grid).
 */
export function drawPinIconMedallion(ctx, { x, y, radius, color, iconId, glow = false, onReady }) {
  const r = Math.max(6, radius);
  const accent = color || '#d4a64f';
  const strokeW = Math.max(1.2, r * 0.11);

  ctx.save();
  if (glow) {
    ctx.shadowColor = accent;
    ctx.shadowBlur = r * 0.9;
  }

  // Corpo escuro polido em degradê radial
  const bgGrad = ctx.createRadialGradient(x - r * 0.28, y - r * 0.32, r * 0.1, x, y, r);
  bgGrad.addColorStop(0, '#2a2f3d');
  bgGrad.addColorStop(0.65, '#12151e');
  bgGrad.addColorStop(1, '#07090e');

  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = bgGrad;
  ctx.fill();

  // Aro externo colorido
  ctx.lineWidth = strokeW;
  ctx.strokeStyle = accent;
  ctx.stroke();

  // Filete interno especular
  ctx.beginPath();
  ctx.arc(x, y, r * 0.84, 0, Math.PI * 2);
  ctx.lineWidth = Math.max(0.7, r * 0.045);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.stroke();
  ctx.restore();

  // Ícone vetorial exclusivo no centro
  const iconImg = getCachedIconImage(iconId || 'compass', '#f8fafc', onReady);
  if (iconImg) {
    const iconSize = r * 1.24;
    ctx.drawImage(iconImg, x - iconSize / 2, y - iconSize / 2, iconSize, iconSize);
  }
}

/**
 * Renderiza o seletor compacto de ícones exclusivos dentro de qualquer modal de edição.
 */
export function renderIconPicker(container, { selectedId = 'compass', defaultCategory = 'local', onChange }) {
  if (!container) return;
  const chosenDef = iconMap.get(selectedId);
  let activeCat = chosenDef ? chosenDef.category : defaultCategory;
  let currentId = chosenDef ? chosenDef.id : selectedId;

  container.innerHTML = `
    <div class="icon-picker-box">
      <div class="icon-picker-tabs">
        ${Object.entries(ICON_CATEGORIES)
          .map(
            ([cat, label]) =>
              `<button type="button" class="icon-cat-btn ${cat === activeCat ? 'active' : ''}" data-cat="${cat}">${label}</button>`
          )
          .join('')}
      </div>
      <div class="icon-picker-grid"></div>
    </div>
  `;

  const gridEl = container.querySelector('.icon-picker-grid');

  const drawGrid = () => {
    gridEl.innerHTML = '';
    const list = RPG_ICONS.filter((ic) => ic.category === activeCat);
    list.forEach((ic) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `icon-pick-btn ${ic.id === currentId ? 'active' : ''}`;
      btn.title = ic.label;
      btn.innerHTML = `${getIconMarkup(ic.id, 20)}<span>${ic.label}</span>`;
      btn.onclick = () => {
        currentId = ic.id;
        gridEl.querySelectorAll('.icon-pick-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        if (onChange) onChange(ic.id);
      };
      gridEl.appendChild(btn);
    });
  };

  container.querySelectorAll('.icon-cat-btn').forEach((tab) => {
    tab.onclick = () => {
      activeCat = tab.dataset.cat;
      container.querySelectorAll('.icon-cat-btn').forEach((b) => b.classList.toggle('active', b === tab));
      drawGrid();
    };
  });

    drawGrid();
}

const UI_ICONS = {
  heart: '<path d="M12 20.5s-7-4.5-9-8.8C1.5 8.5 3.6 5 7.2 5c2 0 3.7 1.1 4.8 2.8C13.1 6.1 14.8 5 16.8 5c3.6 0 5.7 3.5 4.2 6.7-2 4.3-9 8.8-9 8.8z" fill="currentColor" fill-opacity="0.22"/><path d="M12 20.5s-7-4.5-9-8.8C1.5 8.5 3.6 5 7.2 5c2 0 3.7 1.1 4.8 2.8C13.1 6.1 14.8 5 16.8 5c3.6 0 5.7 3.5 4.2 6.7-2 4.3-9 8.8-9 8.8z"/>',
  shield: '<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6L12 3z" fill="currentColor" fill-opacity="0.2"/><path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6L12 3z"/>',
  swords: '<path d="M14.5 17.5L3 6V3h3l11.5 11.5"/><path d="M13 19l6-6"/><path d="M16 16l4 4"/><path d="M19 21l2-2"/><path d="M14.5 6.5L18 3h3v3l-3.5 3.5"/><path d="M5 14l4 4"/><path d="M7 17l-3 3"/><path d="M3 19l2 2"/>',
  eye: '<path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 10.6a2.5 2.5 0 0 0 3.3 3.3"/><path d="M9.4 5.8A10.4 10.4 0 0 1 12 5.5c6.2 0 10 6.5 10 6.5a17 17 0 0 1-3.2 4"/><path d="M6.6 6.6C4 8.3 2 12 2 12s3.8 6.5 10 6.5c1.5 0 2.9-.3 4.1-.9"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2" fill="currentColor" fill-opacity="0.18"/><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  unlock: '<rect x="5" y="11" width="14" height="10" rx="2" fill="currentColor" fill-opacity="0.18"/><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.6"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  open: '<path d="M14 4h6v6"/><path d="M10 14L20 4"/><path d="M20 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h5"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrowRight: '<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0 1 16 0"/>',
  fileText: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/>',
  backpack: '<path d="M4 10a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-9z"/><path d="M9 6V4a3 3 0 0 1 6 0v2"/><path d="M4 13h16"/><path d="M9 13v3h6v-3"/>',
  bookOpen: '<path d="M2 5h6a4 4 0 0 1 4 4v11a3 3 0 0 0-3-3H2z"/><path d="M22 5h-6a4 4 0 0 0-4 4v11a3 3 0 0 1 3-3h7z"/>',
  d20: '<polygon points="12,2 21,7.2 21,16.8 12,22 3,16.8 3,7.2"/><polygon points="12,6 17.5,15.5 6.5,15.5"/><path d="M12 2v4M21 7.2l-3.5 8.3M3 7.2l3.5 8.3M12 22l5.5-6.5M12 22l-5.5-6.5"/>',
  message: '<path d="M21 14a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-14"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  coins: '<circle cx="9" cy="11" r="6"/><path d="M15 9.2a6 6 0 1 1-3.8 8.8"/>',
  wifi: '<path d="M5 12.6a10 10 0 0 1 14 0"/><path d="M8.5 16.1a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1" fill="currentColor"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  logOut: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 9h8M8 13h5"/>',
  send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
  chevronLeft: '<polyline points="15 18 9 12 15 6"/>',
  chevronRight: '<polyline points="9 18 15 12 9 6"/>'
};

export function getUiIcon(name, size = 14) {
  const path = UI_ICONS[name] || UI_ICONS.open;
  return `<svg class="ui-svg-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}
// FIM DO ICONS.JS
