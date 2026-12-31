/**
 * Motor matemático e visual de grids:
 * - square-flat : Quadrado Chapado (2D)
 * - square-iso  : Quadrado Isométrico (proporção clássica 2:1)
 * - hex-flat    : Hexágono Chapado (pontudo para cima)
 * - hex-iso     : Hexágono Isométrico (projeção 2:1)
 */

export const GRID_LABELS = {
  none: 'Sem Grid',
  'square-flat': 'Quadrado Chapado',
  'square-iso': 'Quadrado Isométrico',
  'hex-flat': 'Hexágono Chapado',
  'hex-iso': 'Hexágono Isométrico'
};

const SQRT3 = Math.sqrt(3);

function getHexMetrics(grid) {
  const squashY = grid.type === 'hex-iso' ? 0.5 : 1;
  const radius = grid.size / SQRT3; // Largura horizontal exata = grid.size
  const stepX = grid.size;
  const stepY = 1.5 * radius * squashY;
  return { radius, stepX, stepY, squashY };
}

function cubeRound(qf, rf) {
  const sf = -qf - rf;
  let q = Math.round(qf);
  let r = Math.round(rf);
  const s = Math.round(sf);

  const qDiff = Math.abs(q - qf);
  const rDiff = Math.abs(r - rf);
  const sDiff = Math.abs(s - sf);

  if (qDiff > rDiff && qDiff > sDiff) {
    q = -r - s;
  } else if (rDiff > sDiff) {
    r = -q - s;
  }
  return { q, r };
}

/**
 * Converte coordenadas do mundo (px no mapa) para a célula lógica { col, row }.
 */
export function worldToCell(x, y, grid) {
  if (!grid || grid.type === 'none') return null;

  const ox = grid.offsetX || 0;
  const oy = grid.offsetY || 0;
  const dx = x - ox;
  const dy = y - oy;

  if (grid.type === 'square-flat') {
    return {
      col: Math.floor(dx / grid.size),
      row: Math.floor(dy / grid.size)
    };
  }

  if (grid.type === 'square-iso') {
    const hw = grid.size / 2;
    const hh = grid.size / 4;
    const col = Math.round((dx / hw + dy / hh) / 2);
    const row = Math.round((dy / hh - dx / hw) / 2);
    return { col, row };
  }

  if (grid.type === 'hex-flat' || grid.type === 'hex-iso') {
    const { radius, squashY } = getHexMetrics(grid);
    const py = dy / squashY;
    const qf = ((SQRT3 / 3) * dx - (1 / 3) * py) / radius;
    const rf = ((2 / 3) * py) / radius;
    const { q, r } = cubeRound(qf, rf);
    const col = q + Math.floor((r - (r & 1)) / 2);
    return { col, row: r };
  }

  return null;
}

/**
 * Converte a célula lógica { col, row } para o centro exato no mundo { x, y }.
 * (Essencial para o snap de tokens na próxima etapa.)
 */
export function cellToWorld(col, row, grid) {
  const ox = grid.offsetX || 0;
  const oy = grid.offsetY || 0;

  if (grid.type === 'square-flat') {
    return {
      x: ox + (col + 0.5) * grid.size,
      y: oy + (row + 0.5) * grid.size
    };
  }

  if (grid.type === 'square-iso') {
    const hw = grid.size / 2;
    const hh = grid.size / 4;
    return {
      x: ox + (col - row) * hw,
      y: oy + (col + row) * hh
    };
  }

  if (grid.type === 'hex-flat' || grid.type === 'hex-iso') {
    const { stepX, stepY } = getHexMetrics(grid);
    const oddOffset = (row & 1) !== 0 ? stepX * 0.5 : 0;
    return {
      x: ox + col * stepX + oddOffset,
      y: oy + row * stepY
    };
  }

  return { x: 0, y: 0 };
}

/**
 * Renderiza o grid dentro dos limites do mapa, recortado pela área visível da tela.
 */
export function drawGrid(ctx, grid, mapW, mapH, viewRect, zoom) {
  if (!grid || grid.type === 'none' || grid.size < 8) return;

  const minX = Math.max(0, viewRect.minX);
  const minY = Math.max(0, viewRect.minY);
  const maxX = Math.min(mapW, viewRect.maxX);
  const maxY = Math.min(mapH, viewRect.maxY);
  if (minX >= maxX || minY >= maxY) return;

  const ox = grid.offsetX || 0;
  const oy = grid.offsetY || 0;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, mapW, mapH);
  ctx.clip();

  ctx.strokeStyle = grid.color || '#9fb8ff';
  ctx.globalAlpha = grid.opacity ?? 0.4;
  ctx.lineWidth = Math.max(0.8, 1.25 / zoom);
  ctx.beginPath();

  if (grid.type === 'square-flat') {
    const s = grid.size;
    const startX = ox + Math.floor((minX - ox) / s) * s;
    const startY = oy + Math.floor((minY - oy) / s) * s;

    for (let x = startX; x <= maxX + s; x += s) {
      ctx.moveTo(x, minY);
      ctx.lineTo(x, maxY);
    }
    for (let y = startY; y <= maxY + s; y += s) {
      ctx.moveTo(minX, y);
      ctx.lineTo(maxX, y);
    }
  } else if (grid.type === 'square-iso') {
    const hw = grid.size / 2;
    const hh = grid.size / 4;

    const corners = [
      [minX, minY],
      [maxX, minY],
      [maxX, maxY],
      [minX, maxY]
    ];

    let cMin = Infinity, cMax = -Infinity;
    let rMin = Infinity, rMax = -Infinity;

    for (const [cx, cy] of corners) {
      const dx = cx - ox;
      const dy = cy - oy;
      const c = (dx / hw + dy / hh) / 2;
      const r = (dy / hh - dx / hw) / 2;
      if (c < cMin) cMin = c;
      if (c > cMax) cMax = c;
      if (r < rMin) rMin = r;
      if (r > rMax) rMax = r;
    }

    cMin = Math.floor(cMin) - 1;
    cMax = Math.ceil(cMax) + 1;
    rMin = Math.floor(rMin) - 1;
    rMax = Math.ceil(rMax) + 1;

    for (let c = cMin; c <= cMax; c++) {
      const ce = c + 0.5;
      const rA = rMin - 0.5;
      const rB = rMax + 0.5;
      ctx.moveTo(ox + (ce - rA) * hw, oy + (ce + rA) * hh);
      ctx.lineTo(ox + (ce - rB) * hw, oy + (ce + rB) * hh);
    }

    for (let r = rMin; r <= rMax; r++) {
      const re = r + 0.5;
      const cA = cMin - 0.5;
      const cB = cMax + 0.5;
      ctx.moveTo(ox + (cA - re) * hw, oy + (cA + re) * hh);
      ctx.lineTo(ox + (cB - re) * hw, oy + (cB + re) * hh);
    }
  } else if (grid.type === 'hex-flat' || grid.type === 'hex-iso') {
    const { radius, stepX, stepY, squashY } = getHexMetrics(grid);

    // Pré-calcula os 6 vértices (evita trigonometria dentro do loop)
    const vx = new Float32Array(6);
    const vy = new Float32Array(6);
    for (let i = 0; i < 6; i++) {
      const rad = (Math.PI / 180) * (60 * i - 30);
      vx[i] = radius * Math.cos(rad);
      vy[i] = radius * Math.sin(rad) * squashY;
    }

    const rMin = Math.floor((minY - oy) / stepY) - 2;
    const rMax = Math.ceil((maxY - oy) / stepY) + 2;
    const cMin = Math.floor((minX - ox) / stepX) - 2;
    const cMax = Math.ceil((maxX - ox) / stepX) + 2;

    // Desenha apenas 3 arestas únicas por hexágono (evita sobreposição de transparência)
    for (let row = rMin; row <= rMax; row++) {
      const oddOffset = (row & 1) !== 0 ? stepX * 0.5 : 0;
      const cy = oy + row * stepY;

      for (let col = cMin; col <= cMax; col++) {
        const cx = ox + col * stepX + oddOffset;
        ctx.moveTo(cx + vx[3], cy + vy[3]);
        ctx.lineTo(cx + vx[4], cy + vy[4]);
        ctx.lineTo(cx + vx[5], cy + vy[5]);
        ctx.lineTo(cx + vx[0], cy + vy[0]);
      }
    }
  }

  ctx.stroke();
  ctx.restore();
}

/**
 * Destaca a célula sob o cursor/toque (valida visualmente o snap em todos os grids).
 */
export function drawCellHighlight(ctx, grid, cell, mapW, mapH, zoom) {
  if (!grid || !cell || grid.type === 'none' || !grid.showHover) return;

  const center = cellToWorld(cell.col, cell.row, grid);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, mapW, mapH);
  ctx.clip();

  ctx.beginPath();

  if (grid.type === 'square-flat') {
    const half = grid.size / 2;
    ctx.rect(center.x - half, center.y - half, grid.size, grid.size);
  } else if (grid.type === 'square-iso') {
    const hw = grid.size / 2;
    const hh = grid.size / 4;
    ctx.moveTo(center.x, center.y - hh);
    ctx.lineTo(center.x + hw, center.y);
    ctx.lineTo(center.x, center.y + hh);
    ctx.lineTo(center.x - hw, center.y);
    ctx.closePath();
  } else if (grid.type === 'hex-flat' || grid.type === 'hex-iso') {
    const { radius, squashY } = getHexMetrics(grid);
    for (let i = 0; i < 6; i++) {
      const rad = (Math.PI / 180) * (60 * i - 30);
      const px = center.x + radius * Math.cos(rad);
      const py = center.y + radius * Math.sin(rad) * squashY;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  ctx.fillStyle = 'rgba(124, 156, 255, 0.22)';
  ctx.strokeStyle = 'rgba(165, 192, 255, 0.9)';
  ctx.lineWidth = Math.max(1.2, 2 / zoom);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
