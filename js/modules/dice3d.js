/**
 * Motor WebGL Otimizado de Dados 3D Reais (Three.js) sobre o tabuleiro.
 * - Atlas único de texturas (1 draw call por dado em D3, D4, D6, D8, D10, D12 e D20).
 * - Sombra dinâmica leve por dado (elimina o passe extra de shadowMap na GPU).
 * - Cache total de geometrias, arestas e materiais + zero alocações no loop 60fps.
 * - Pré-aquecimento silencioso em segundo plano para eliminar a trava da 1ª rolagem.
 */

const THREE_URLS = [
  'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js',
  'https://unpkg.com/three@0.160.0/build/three.module.js'
];

let THREE = null;
let loadPromise = null;
let scratchEuler = null;
let scratchQuat = null;

const engine = {
  host: null,
  wrapper: null,
  renderer: null,
  scene: null,
  camera: null,
  resizeObs: null,
  rafId: null,
  fadeTimer: null,
  clearTimer: null,
  activeDice: [],
  running: false,
  warmedUp: false,
  geoCache: new Map(),
  matCache: new Map(),
  shadowGeo: null,
  shadowMat: null
};

async function ensureThree() {
  if (THREE) return THREE;
  if (!loadPromise) {
    loadPromise = (async () => {
      for (const url of THREE_URLS) {
        try {
          const mod = await import(url);
          if (mod && mod.WebGLRenderer) {
            THREE = mod;
            scratchEuler = new THREE.Euler();
            scratchQuat = new THREE.Quaternion();
            return THREE;
          }
        } catch {
          // tenta próximo CDN
        }
      }
      return null;
    })();
  }
  return loadPromise;
}

function getThemePalette(stateTone) {
  const isLight =
    document.documentElement.dataset.theme === 'light' ||
    document.body.dataset.theme === 'light';

  if (stateTone === 'crit') {
    return {
      key: 'crit',
      body: '#065f46',
      accent: '#34d399',
      edge: '#6ee7b7',
      text: '#ecfdf5'
    };
  }
  if (stateTone === 'fumble') {
    return {
      key: 'fumble',
      body: '#7f1d1d',
      accent: '#f87171',
      edge: '#fca5a5',
      text: '#fef2f2'
    };
  }
  if (stateTone === 'dropped') {
    return {
      key: 'dropped',
      body: '#334155',
      accent: '#64748b',
      edge: '#94a3b8',
      text: '#cbd5e1'
    };
  }
  if (isLight) {
    return {
      key: 'light',
      body: '#1d4ed8',
      accent: '#3b82f6',
      edge: '#dbeafe',
      text: '#ffffff'
    };
  }
  return {
    key: 'dark',
    body: '#181a20',
    accent: '#2c313d',
    edge: '#d4a64f',
    text: '#f8e3a3'
  };
}

/**
 * Gera e armazena em cache 1 único Texture Atlas 5x5 (1024x1024) com os números 1..20 + 1 célula lisa.
 * Reduz um D20 de 20 draw calls para apenas 1 draw call.
 */
function getAtlasMaterial(palette, isDropped) {
  const key = 'atlas|' + palette.key + '|' + (isDropped ? '1' : '0');
  if (engine.matCache.has(key)) return engine.matCache.get(key);

  const texSize = 1024;
  const cols = 5;
  const cell = texSize / cols;

  const canvas = document.createElement('canvas');
  canvas.width = texSize;
  canvas.height = texSize;
  const ctx = canvas.getContext('2d');

  // Preenche fundo base para evitar bordas transparentes em mipmaps
  ctx.fillStyle = palette.body;
  ctx.fillRect(0, 0, texSize, texSize);

  for (let idx = 0; idx <= 20; idx++) {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const ox = col * cell;
    const oy = row * cell;
    const cx = ox + cell * 0.5;
    const cy = oy + cell * 0.5;

    const grad = ctx.createRadialGradient(
      ox + cell * 0.36,
      oy + cell * 0.32,
      cell * 0.08,
      cx,
      cy,
      cell * 0.72
    );
    grad.addColorStop(0, palette.accent);
    grad.addColorStop(1, palette.body);
    ctx.fillStyle = grad;
    ctx.fillRect(ox, oy, cell, cell);

    // Célula 20 = face lisa (usada em tampas do D3 e faces neutras de dados custom)
    if (idx === 20) continue;

    const textStr = String(idx + 1);
    const fontSize = textStr.length >= 2 ? 70 : 82;
    ctx.font = '900 ' + fontSize + 'px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = 7;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = palette.text;
    ctx.fillText(textStr, cx, cy + 3);
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // Sublinhado clássico em 6 e 9
    if (textStr === '6' || textStr === '9') {
      const barW = fontSize * 0.44;
      const barY = cy + fontSize * 0.44;
      ctx.fillStyle = palette.edge;
      ctx.fillRect(cx - barW / 2, barY, barW, 6);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;

  const mat = new THREE.MeshPhongMaterial({
    map: tex,
    shininess: 68,
    specular: new THREE.Color(0x52525b),
    transparent: Boolean(isDropped),
    opacity: isDropped ? 0.52 : 1
  });

  engine.matCache.set(key, mat);
  return mat;
}

/**
 * Atlas 2x2 dedicado para D4 (4 faces triangulares em 1 única textura / 1 draw call).
 */
function getD4AtlasMaterial(faceCornerInfo, palette, isDropped) {
  const key = 'd4atlas|' + palette.key + '|' + (isDropped ? '1' : '0');
  if (engine.matCache.has(key)) return engine.matCache.get(key);

  const texSize = 512;
  const cell = 256;
  const canvas = document.createElement('canvas');
  canvas.width = texSize;
  canvas.height = texSize;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = palette.body;
  ctx.fillRect(0, 0, texSize, texSize);

  faceCornerInfo.forEach((info, fIdx) => {
    const ox = (fIdx % 2) * cell;
    const oy = Math.floor(fIdx / 2) * cell;
    const cx = ox + cell * 0.5;
    const cy = oy + cell * 0.5;

    const grad = ctx.createRadialGradient(
      ox + cell * 0.38,
      oy + cell * 0.34,
      14,
      cx,
      cy,
      cell * 0.72
    );
    grad.addColorStop(0, palette.accent);
    grad.addColorStop(1, palette.body);
    ctx.fillStyle = grad;
    ctx.fillRect(ox, oy, cell, cell);

    for (let i = 0; i < 3; i++) {
      const cu = info.uvs[i].u;
      const cv = info.uvs[i].v;
      const px = ox + (0.04 + cu * 0.92) * cell;
      const py = oy + (0.04 + (1 - cv) * 0.92) * cell;
      const dx = px - cx;
      const dy = py - cy;
      const tx = cx + dx * 0.58;
      const ty = cy + dy * 0.58;
      const ang = Math.atan2(dy, dx) + Math.PI / 2;

      ctx.save();
      ctx.translate(tx, ty);
      ctx.rotate(ang);
      ctx.font = '900 50px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = 6;
      ctx.fillStyle = palette.text;
      ctx.fillText(String(info.labels[i]), 0, 0);
      ctx.restore();
    }
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;

  const mat = new THREE.MeshPhongMaterial({
    map: tex,
    shininess: 68,
    specular: new THREE.Color(0x52525b),
    transparent: Boolean(isDropped),
    opacity: isDropped ? 0.52 : 1
  });

  engine.matCache.set(key, mat);
  return mat;
}

/**
 * Material leve para moeda D2 ou valor customizado (ex.: D100).
 */
function getSingleFaceMaterial(label, palette, isCoin, isDropped) {
  const key = 'single|' + palette.key + '|' + (isCoin ? 'c' : 'n') + '|' + String(label) + '|' + (isDropped ? '1' : '0');
  if (engine.matCache.has(key)) return engine.matCache.get(key);

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createRadialGradient(size * 0.36, size * 0.32, 8, size * 0.5, size * 0.5, size * 0.72);
  grad.addColorStop(0, isCoin ? '#fde047' : palette.accent);
  grad.addColorStop(1, isCoin ? '#b45309' : palette.body);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  if (isCoin) {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.44, 0, Math.PI * 2);
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 6;
    ctx.stroke();
  }

  const txt = String(label);
  const fSize = isCoin ? 62 : txt.length >= 3 ? 32 : 44;
  ctx.font = '900 ' + fSize + 'px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.68)';
  ctx.shadowBlur = 5;
  ctx.fillStyle = isCoin ? '#1c1917' : palette.text;
  ctx.fillText(txt, size / 2, size / 2 + 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const mat = new THREE.MeshPhongMaterial({
    map: tex,
    shininess: isCoin ? 110 : 68,
    specular: new THREE.Color(isCoin ? 0xfef08a : 0x52525b),
    transparent: Boolean(isDropped),
    opacity: isDropped ? 0.52 : 1
  });

  engine.matCache.set(key, mat);
  return mat;
}

function getEdgeLineMaterial(palette, isDropped) {
  const key = 'edge|' + palette.key + '|' + (isDropped ? '1' : '0');
  if (engine.matCache.has(key)) return engine.matCache.get(key);

  const mat = new THREE.LineBasicMaterial({
    color: palette.edge,
    transparent: true,
    opacity: isDropped ? 0.3 : 0.68
  });
  engine.matCache.set(key, mat);
  return mat;
}

function getBlobShadowResources() {
  if (engine.shadowGeo && engine.shadowMat) {
    return { geo: engine.shadowGeo, mat: engine.shadowMat };
  }

  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.52)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.24)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  engine.shadowGeo = new THREE.PlaneGeometry(2.35, 2.35);
  engine.shadowGeo.rotateX(-Math.PI / 2);
  engine.shadowMat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false
  });
  return { geo: engine.shadowGeo, mat: engine.shadowMat };
}

function mapToAtlasUv(cellIdx, lu, lv) {
  const col = cellIdx % 5;
  const row = Math.floor(cellIdx / 5);
  return [
    (col + 0.04 + lu * 0.92) / 5,
    1 - (row + 0.04 + (1 - lv) * 0.92) / 5
  ];
}

/**
 * Agrupa faces coplanares de poliedros convexos e já projeta os UVs direto no Atlas 5x5.
 */
function buildPolyhedronAtlasData(rawGeom, uvPad, mode) {
  const geom = rawGeom.index ? rawGeom.toNonIndexed() : rawGeom.clone();
  const posAttr = geom.getAttribute('position');
  const triCount = Math.floor(posAttr.count / 3);
  const groups = [];

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const n = new THREE.Vector3();
  const mid = new THREE.Vector3();

  for (let t = 0; t < triCount; t++) {
    a.fromBufferAttribute(posAttr, t * 3);
    b.fromBufferAttribute(posAttr, t * 3 + 1);
    c.fromBufferAttribute(posAttr, t * 3 + 2);

    e1.subVectors(b, a);
    e2.subVectors(c, a);
    n.crossVectors(e1, e2).normalize();
    mid.copy(a).add(b).add(c).multiplyScalar(1 / 3);

    const v0 = a.clone();
    let v1 = b.clone();
    let v2 = c.clone();
    if (n.dot(mid) < 0) {
      n.negate();
      const tmp = v1;
      v1 = v2;
      v2 = tmp;
    }

    let found = null;
    for (const g of groups) {
      if (g.N.dot(n) > 0.992) {
        found = g;
        break;
      }
    }
    if (!found) {
      found = { N: n.clone(), tris: [] };
      groups.push(found);
    }
    found.tris.push([v0, v1, v2]);
  }

  const positions = [];
  const normals = [];
  const uvs = [];
  const outGeom = new THREE.BufferGeometry();
  const faces = [];
  let cursor = 0;
  let face0Count = 0;

  groups.forEach((g, faceIdx) => {
    const uniq = [];
    const seen = new Set();
    g.tris.forEach((tri) => {
      tri.forEach((v) => {
        const k = Math.round(v.x * 1000) + ',' + Math.round(v.y * 1000) + ',' + Math.round(v.z * 1000);
        if (!seen.has(k)) {
          seen.add(k);
          uniq.push(v);
        }
      });
    });

    const center = new THREE.Vector3();
    uniq.forEach((v) => center.add(v));
    center.divideScalar(Math.max(1, uniq.length));

    const firstDir = uniq[0].clone().sub(center);
    firstDir.addScaledVector(g.N, -firstDir.dot(g.N));
    const B = firstDir.normalize();
    const T = new THREE.Vector3().crossVectors(B, g.N).normalize();

    let maxR = 0.001;
    uniq.forEach((v) => {
      const d = v.clone().sub(center);
      const r = Math.hypot(d.dot(T), d.dot(B));
      if (r > maxR) maxR = r;
    });

    const scale = 2 * maxR * (uvPad || 1.08);
    const start = cursor;

    g.tris.forEach((tri) => {
      tri.forEach((v) => {
        positions.push(v.x, v.y, v.z);
        normals.push(g.N.x, g.N.y, g.N.z);
        const d = v.clone().sub(center);
        const lu = 0.5 + d.dot(T) / scale;
        const lv = 0.5 + d.dot(B) / scale;

        if (mode === 'd4') {
          const col = faceIdx % 2;
          const row = Math.floor(faceIdx / 2);
          uvs.push((col + 0.04 + lu * 0.92) / 2, 1 - (row + 0.04 + (1 - lv) * 0.92) / 2);
        } else if (mode === 'custom') {
          if (faceIdx === 0) {
            uvs.push(lu, lv);
          } else {
            const pair = mapToAtlasUv(20, lu, lv);
            uvs.push(pair[0], pair[1]);
          }
        } else {
          const pair = mapToAtlasUv(faceIdx, lu, lv);
          uvs.push(pair[0], pair[1]);
        }
        cursor += 1;
      });
    });

    if (mode === 'custom' && faceIdx === 0) {
      face0Count = cursor - start;
    }

    faces.push({ N: g.N.clone(), T, B, center, uniq, scale });
  });

  if (mode === 'custom') {
    outGeom.addGroup(0, face0Count, 0);
    outGeom.addGroup(face0Count, cursor - face0Count, 1);
  }

  outGeom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  outGeom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  outGeom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  outGeom.computeBoundingSphere();
  geom.dispose();

  const edges = new THREE.EdgesGeometry(outGeom, 12);
  return { geometry: outGeom, edges, faces };
}

/**
 * D6 em 1 única BufferGeometry mapeada no Atlas 5x5 (1 draw call, faces opostas somam 7).
 */
function buildD6AtlasData(sideLen) {
  const s = sideLen / 2;
  const specs = [
    { value: 1, N: new THREE.Vector3(0, 1, 0),  B: new THREE.Vector3(0, 0, -1), T: new THREE.Vector3(1, 0, 0) },
    { value: 6, N: new THREE.Vector3(0, -1, 0), B: new THREE.Vector3(0, 0, 1),  T: new THREE.Vector3(1, 0, 0) },
    { value: 2, N: new THREE.Vector3(1, 0, 0),  B: new THREE.Vector3(0, 1, 0),  T: new THREE.Vector3(0, 0, -1) },
    { value: 5, N: new THREE.Vector3(-1, 0, 0), B: new THREE.Vector3(0, 1, 0),  T: new THREE.Vector3(0, 0, 1) },
    { value: 3, N: new THREE.Vector3(0, 0, 1),  B: new THREE.Vector3(0, 1, 0),  T: new THREE.Vector3(1, 0, 0) },
    { value: 4, N: new THREE.Vector3(0, 0, -1), B: new THREE.Vector3(0, 1, 0),  T: new THREE.Vector3(-1, 0, 0) }
  ];

  const positions = [];
  const normals = [];
  const uvs = [];

  specs.forEach((f) => {
    const c = f.N.clone().multiplyScalar(s);
    const v00 = c.clone().addScaledVector(f.T, -s).addScaledVector(f.B, -s);
    const v10 = c.clone().addScaledVector(f.T, s).addScaledVector(f.B, -s);
    const v11 = c.clone().addScaledVector(f.T, s).addScaledVector(f.B, s);
    const v01 = c.clone().addScaledVector(f.T, -s).addScaledVector(f.B, s);

    const verts = [
      [v00, 0, 0], [v10, 1, 0], [v11, 1, 1],
      [v00, 0, 0], [v11, 1, 1], [v01, 0, 1]
    ];

    verts.forEach(([v, lu, lv]) => {
      positions.push(v.x, v.y, v.z);
      normals.push(f.N.x, f.N.y, f.N.z);
      const pair = mapToAtlasUv(f.value - 1, lu, lv);
      uvs.push(pair[0], pair[1]);
    });
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeBoundingSphere();

  const edges = new THREE.EdgesGeometry(geometry, 12);
  return { geometry, edges, faces: specs, restY: s };
}

/**
 * D10 Trapezoedro Pentagonal mapeado no Atlas 5x5 (1 draw call).
 */
function buildD10AtlasData(radius) {
  const R = radius;
  const H = radius * 1.06;
  const h = H * 0.105572809;

  const topApex = new THREE.Vector3(0, H, 0);
  const botApex = new THREE.Vector3(0, -H, 0);
  const upper = [];
  const lower = [];

  for (let k = 0; k < 5; k++) {
    const aU = (k * Math.PI * 2) / 5;
    const aL = ((k + 0.5) * Math.PI * 2) / 5;
    upper.push(new THREE.Vector3(R * Math.cos(aU), h, R * Math.sin(aU)));
    lower.push(new THREE.Vector3(R * Math.cos(aL), -h, R * Math.sin(aL)));
  }

  const kites = [];
  for (let k = 0; k < 5; k++) {
    const kn = (k + 1) % 5;
    kites.push({ apex: topApex, sideA: upper[k], mid: lower[k], sideB: upper[kn], value: k * 2 + 1 });
    kites.push({ apex: botApex, sideA: lower[kn], mid: upper[kn], sideB: lower[k], value: k * 2 + 2 });
  }

  const positions = [];
  const normals = [];
  const uvs = [];
  const faces = [];

  kites.forEach((kf) => {
    const e1 = new THREE.Vector3().subVectors(kf.sideB, kf.apex);
    const e2 = new THREE.Vector3().subVectors(kf.mid, kf.apex);
    const N = new THREE.Vector3().crossVectors(e1, e2).normalize();
    const roughCenter = kf.apex
      .clone()
      .multiplyScalar(0.22)
      .addScaledVector(kf.sideA, 0.29)
      .addScaledVector(kf.sideB, 0.29)
      .addScaledVector(kf.mid, 0.2);

    const flip = N.dot(roughCenter) < 0;
    if (flip) N.negate();

    const upVec = kf.apex.clone().sub(roughCenter);
    upVec.addScaledVector(N, -upVec.dot(N));
    const B = upVec.normalize();
    const T = new THREE.Vector3().crossVectors(B, N).normalize();

    const verts = [kf.apex, kf.sideA, kf.mid, kf.sideB];
    let maxR = 0.001;
    verts.forEach((v) => {
      const d = v.clone().sub(roughCenter);
      const r = Math.hypot(d.dot(T), d.dot(B));
      if (r > maxR) maxR = r;
    });
    const scale = 2 * maxR * 1.15;

    const tris = flip
      ? [
          [kf.apex, kf.mid, kf.sideB],
          [kf.apex, kf.sideA, kf.mid]
        ]
      : [
          [kf.apex, kf.sideB, kf.mid],
          [kf.apex, kf.mid, kf.sideA]
        ];

    tris.forEach((tri) => {
      tri.forEach((v) => {
        positions.push(v.x, v.y, v.z);
        normals.push(N.x, N.y, N.z);
        const d = v.clone().sub(roughCenter);
        const lu = 0.5 + d.dot(T) / scale;
        const lv = 0.5 + d.dot(B) / scale;
        const pair = mapToAtlasUv(kf.value - 1, lu, lv);
        uvs.push(pair[0], pair[1]);
      });
    });

    faces.push({ N, T, B, value: kf.value });
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeBoundingSphere();

  const edges = new THREE.EdgesGeometry(geometry, 12);
  return { geometry, edges, faces };
}

/**
 * D3 Prisma Hexagonal mapeado no Atlas 5x5 (1 draw call).
 */
function buildD3AtlasData(radius, length) {
  const halfL = length / 2;
  const ringA = [];
  const ringB = [];
  for (let k = 0; k < 6; k++) {
    const ang = (k * Math.PI * 2) / 6;
    const x = radius * Math.cos(ang);
    const y = radius * Math.sin(ang);
    ringA.push(new THREE.Vector3(x, y, halfL));
    ringB.push(new THREE.Vector3(x, y, -halfL));
  }

  const positions = [];
  const normals = [];
  const uvs = [];
  const faces = [];

  for (let k = 0; k < 6; k++) {
    const kn = (k + 1) % 6;
    const v0 = ringA[k];
    const v1 = ringA[kn];
    const v2 = ringB[kn];
    const v3 = ringB[k];

    const center = v0.clone().add(v1).add(v2).add(v3).multiplyScalar(0.25);
    const N = new THREE.Vector3(center.x, center.y, 0).normalize();
    const B = new THREE.Vector3(0, 0, -1);
    const T = new THREE.Vector3().crossVectors(B, N).normalize();

    const e1 = new THREE.Vector3().subVectors(v1, v0);
    const e2 = new THREE.Vector3().subVectors(v2, v0);
    const flip = new THREE.Vector3().crossVectors(e1, e2).dot(N) < 0;

    const tris = flip
      ? [
          [v0, v2, v1],
          [v0, v3, v2]
        ]
      : [
          [v0, v1, v2],
          [v0, v2, v3]
        ];

    const w = v0.distanceTo(v1);
    const val = (k % 3) + 1;

    tris.forEach((tri) => {
      tri.forEach((v) => {
        positions.push(v.x, v.y, v.z);
        normals.push(N.x, N.y, N.z);
        const d = v.clone().sub(center);
        const lu = 0.5 + d.dot(T) / (w * 1.05);
        const lv = 0.5 + d.dot(B) / (length * 1.05);
        const pair = mapToAtlasUv(val - 1, lu, lv);
        uvs.push(pair[0], pair[1]);
      });
    });

    faces.push({ N, T, B, value: val });
  }

  // Tampas mapeadas na célula 20 (lisa) do atlas
  const blankUv = mapToAtlasUv(20, 0.5, 0.5);
  const cA = new THREE.Vector3(0, 0, halfL);
  const cB = new THREE.Vector3(0, 0, -halfL);
  for (let k = 0; k < 6; k++) {
    const kn = (k + 1) % 6;
    [cA, ringA[k], ringA[kn]].forEach((v) => {
      positions.push(v.x, v.y, v.z);
      normals.push(0, 0, 1);
      uvs.push(blankUv[0], blankUv[1]);
    });
    [cB, ringB[kn], ringB[k]].forEach((v) => {
      positions.push(v.x, v.y, v.z);
      normals.push(0, 0, -1);
      uvs.push(blankUv[0], blankUv[1]);
    });
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeBoundingSphere();

  const edges = new THREE.EdgesGeometry(geometry, 12);
  return { geometry, edges, faces, restY: radius * Math.cos(Math.PI / 6) };
}

function computeFaceUpQuaternion(face, yawRad) {
  const wN = new THREE.Vector3(0, 1, 0);
  const wB = new THREE.Vector3(0, 0, -1);
  const wT = new THREE.Vector3().crossVectors(wB, wN).normalize();

  const mLocal = new THREE.Matrix4().makeBasis(face.T, face.B, face.N);
  const mWorld = new THREE.Matrix4().makeBasis(wT, wB, wN);
  const mRot = mWorld.multiply(mLocal.transpose());
  const q = new THREE.Quaternion().setFromRotationMatrix(mRot);

  const yawQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawRad);
  q.premultiply(yawQ);
  return q;
}

function computeGeometryRestY(geometry, targetQuat) {
  let minY = Infinity;
  const pos = geometry.getAttribute('position');
  if (!pos) return 0.7;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyQuaternion(targetQuat);
    if (v.y < minY) minY = v.y;
  }
  return Number.isFinite(minY) ? -minY : 0.7;
}

function create3DDieObject(dieSpec) {
  const sides = Number(dieSpec.sides) || 20;
  const value = Number(dieSpec.value) || 1;
  const isDropped = dieSpec.kept === false;
  const tone = isDropped ? 'dropped' : dieSpec.crit ? 'crit' : dieSpec.fumble ? 'fumble' : 'normal';
  const palette = getThemePalette(tone);
  const yawRad = ((Math.random() - 0.5) * 32 * Math.PI) / 180;

  const group = new THREE.Group();
  let targetQuat = new THREE.Quaternion();
  let restY = 0.7;
  let cachedEdges = null;

  if (sides === 2) {
    let cached = engine.geoCache.get('d2');
    if (!cached) {
      const r = 0.72;
      const h = 0.16;
      cached = {
        bodyGeo: new THREE.CylinderGeometry(r, r, h, 28, 1, true),
        capGeo: new THREE.CircleGeometry(r, 28),
        h
      };
      engine.geoCache.set('d2', cached);
    }

    const rimKey = 'coinRim|' + (isDropped ? '1' : '0');
    let rimMat = engine.matCache.get(rimKey);
    if (!rimMat) {
      rimMat = new THREE.MeshPhongMaterial({
        color: isDropped ? 0x64748b : 0xd4a64f,
        shininess: 100,
        specular: new THREE.Color(0xfef08a),
        transparent: isDropped,
        opacity: isDropped ? 0.52 : 1
      });
      engine.matCache.set(rimKey, rimMat);
    }

    group.add(new THREE.Mesh(cached.bodyGeo, rimMat));

    const topCap = new THREE.Mesh(cached.capGeo, getSingleFaceMaterial('1', palette, true, isDropped));
    topCap.rotation.x = -Math.PI / 2;
    topCap.position.y = cached.h / 2 + 0.002;
    group.add(topCap);

    const botCap = new THREE.Mesh(cached.capGeo, getSingleFaceMaterial('2', palette, true, isDropped));
    botCap.rotation.x = Math.PI / 2;
    botCap.position.y = -cached.h / 2 - 0.002;
    group.add(botCap);

    const face =
      value === 1
        ? { N: new THREE.Vector3(0, 1, 0), B: new THREE.Vector3(0, 0, -1), T: new THREE.Vector3(1, 0, 0) }
        : { N: new THREE.Vector3(0, -1, 0), B: new THREE.Vector3(0, 0, 1), T: new THREE.Vector3(1, 0, 0) };
    targetQuat = computeFaceUpQuaternion(face, yawRad);
    restY = cached.h / 2;
  } else if (sides === 3) {
    let cached = engine.geoCache.get('d3');
    if (!cached) {
      cached = buildD3AtlasData(0.62, 1.24);
      engine.geoCache.set('d3', cached);
    }
    group.add(new THREE.Mesh(cached.geometry, getAtlasMaterial(palette, isDropped)));
    cachedEdges = cached.edges;

    const targetFace = cached.faces.find((f) => f.value === value) || cached.faces[0];
    targetQuat = computeFaceUpQuaternion(targetFace, yawRad);
    restY = cached.restY;
  } else if (sides === 4) {
    let cached = engine.geoCache.get('d4');
    if (!cached) {
      const raw = new THREE.TetrahedronGeometry(0.95, 0);
      const data = buildPolyhedronAtlasData(raw, 1.02, 'd4');
      raw.dispose();

      const verts = [];
      const seen = new Set();
      data.faces.forEach((f) => {
        f.uniq.forEach((v) => {
          const k = Math.round(v.x * 1000) + ',' + Math.round(v.y * 1000) + ',' + Math.round(v.z * 1000);
          if (!seen.has(k)) {
            seen.add(k);
            verts.push(v.clone());
          }
        });
      });

      const faceCornerInfo = data.faces.map((f) => {
        const labels = [];
        const uvs = [];
        f.uniq.forEach((v) => {
          let bestIdx = 0;
          let bestD = Infinity;
          verts.forEach((gv, idx) => {
            const d = gv.distanceToSquared(v);
            if (d < bestD) {
              bestD = d;
              bestIdx = idx;
            }
          });
          labels.push(bestIdx + 1);
          const rel = v.clone().sub(f.center);
          uvs.push({ u: 0.5 + rel.dot(f.T) / f.scale, v: 0.5 + rel.dot(f.B) / f.scale });
        });
        return { labels, uvs };
      });

      cached = {
        geometry: data.geometry,
        edges: data.edges,
        verts,
        faceCornerInfo,
        restY: null
      };
      engine.geoCache.set('d4', cached);
    }

    group.add(new THREE.Mesh(cached.geometry, getD4AtlasMaterial(cached.faceCornerInfo, palette, isDropped)));
    cachedEdges = cached.edges;

    const winIdx = Math.max(0, Math.min(3, value - 1));
    const apexDir = cached.verts[winIdx].clone().normalize();
    const otherVert = cached.verts[(winIdx + 1) % 4].clone();
    const proj = otherVert.addScaledVector(apexDir, -otherVert.dot(apexDir)).normalize();
    const faceLike = {
      N: apexDir,
      B: proj,
      T: new THREE.Vector3().crossVectors(proj, apexDir).normalize()
    };
    targetQuat = computeFaceUpQuaternion(faceLike, yawRad);
    if (cached.restY === null) cached.restY = computeGeometryRestY(cached.geometry, targetQuat);
    restY = cached.restY;
  } else if (sides === 6) {
    let cached = engine.geoCache.get('d6');
    if (!cached) {
      cached = buildD6AtlasData(1.12);
      engine.geoCache.set('d6', cached);
    }
    group.add(new THREE.Mesh(cached.geometry, getAtlasMaterial(palette, isDropped)));
    cachedEdges = cached.edges;

    const targetFace = cached.faces.find((f) => f.value === value) || cached.faces[0];
    targetQuat = computeFaceUpQuaternion(targetFace, yawRad);
    restY = cached.restY;
  } else if (sides === 8) {
    let cached = engine.geoCache.get('d8');
    if (!cached) {
      const raw = new THREE.OctahedronGeometry(0.86, 0);
      cached = buildPolyhedronAtlasData(raw, 1.08, 'atlas');
      raw.dispose();
      cached.restY = null;
      engine.geoCache.set('d8', cached);
    }
    group.add(new THREE.Mesh(cached.geometry, getAtlasMaterial(palette, isDropped)));
    cachedEdges = cached.edges;

    const targetFace = cached.faces[Math.max(0, Math.min(7, value - 1))];
    targetQuat = computeFaceUpQuaternion(targetFace, yawRad);
    if (cached.restY === null) cached.restY = computeGeometryRestY(cached.geometry, targetQuat);
    restY = cached.restY;
  } else if (sides === 10) {
    let cached = engine.geoCache.get('d10');
    if (!cached) {
      cached = buildD10AtlasData(0.84);
      cached.restY = null;
      engine.geoCache.set('d10', cached);
    }
    group.add(new THREE.Mesh(cached.geometry, getAtlasMaterial(palette, isDropped)));
    cachedEdges = cached.edges;

    const targetFace = cached.faces.find((f) => f.value === value) || cached.faces[0];
    targetQuat = computeFaceUpQuaternion(targetFace, yawRad);
    if (cached.restY === null) cached.restY = computeGeometryRestY(cached.geometry, targetQuat);
    restY = cached.restY;
  } else if (sides === 12) {
    let cached = engine.geoCache.get('d12');
    if (!cached) {
      const raw = new THREE.DodecahedronGeometry(0.84, 0);
      cached = buildPolyhedronAtlasData(raw, 1.08, 'atlas');
      raw.dispose();
      cached.restY = null;
      engine.geoCache.set('d12', cached);
    }
    group.add(new THREE.Mesh(cached.geometry, getAtlasMaterial(palette, isDropped)));
    cachedEdges = cached.edges;

    const targetFace = cached.faces[Math.max(0, Math.min(11, value - 1))];
    targetQuat = computeFaceUpQuaternion(targetFace, yawRad);
    if (cached.restY === null) cached.restY = computeGeometryRestY(cached.geometry, targetQuat);
    restY = cached.restY;
  } else if (sides === 20) {
    let cached = engine.geoCache.get('d20');
    if (!cached) {
      const raw = new THREE.IcosahedronGeometry(0.86, 0);
      cached = buildPolyhedronAtlasData(raw, 1.08, 'atlas');
      raw.dispose();
      cached.restY = null;
      engine.geoCache.set('d20', cached);
    }
    group.add(new THREE.Mesh(cached.geometry, getAtlasMaterial(palette, isDropped)));
    cachedEdges = cached.edges;

    const targetFace = cached.faces[Math.max(0, Math.min(19, value - 1))];
    targetQuat = computeFaceUpQuaternion(targetFace, yawRad);
    if (cached.restY === null) cached.restY = computeGeometryRestY(cached.geometry, targetQuat);
    restY = cached.restY;
  } else {
    // Dados livres (D100, D50, etc.): apenas 2 draw calls (face vencedora + corpo liso)
    let cached = engine.geoCache.get('dCustom');
    if (!cached) {
      const raw = new THREE.IcosahedronGeometry(0.86, 0);
      cached = buildPolyhedronAtlasData(raw, 1.08, 'custom');
      raw.dispose();
      cached.restY = null;
      engine.geoCache.set('dCustom', cached);
    }
    const mats = [
      getSingleFaceMaterial(value, palette, false, isDropped),
      getAtlasMaterial(palette, isDropped)
    ];
    group.add(new THREE.Mesh(cached.geometry, mats));
    cachedEdges = cached.edges;

    targetQuat = computeFaceUpQuaternion(cached.faces[0], yawRad);
    if (cached.restY === null) cached.restY = computeGeometryRestY(cached.geometry, targetQuat);
    restY = cached.restY;
  }

  if (cachedEdges) {
    const wire = new THREE.LineSegments(cachedEdges, getEdgeLineMaterial(palette, isDropped));
    wire.scale.setScalar(1.004);
    group.add(wire);
  }

  return { group, targetQuat, restY };
}

function initWebGLStage() {
  if (engine.renderer) return true;
  const host = document.querySelector('.board-stage') || document.body;
  engine.host = host;

  const wrapper = document.createElement('div');
  wrapper.id = 'board-dice-3d-layer';
  wrapper.className = 'board-dice-3d-layer hidden';
  wrapper.setAttribute('aria-hidden', 'true');
  host.appendChild(wrapper);
  engine.wrapper = wrapper;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      depth: true,
      stencil: false,
      powerPreference: 'high-performance'
    });
  } catch {
    wrapper.remove();
    engine.wrapper = null;
    return false;
  }

  const maxDpr = window.innerWidth <= 900 ? 1.25 : 1.5;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.shadowMap.enabled = false;
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.className = 'board-dice-3d-canvas';
  wrapper.appendChild(renderer.domElement);
  engine.renderer = renderer;

  const scene = new THREE.Scene();
  engine.scene = scene;

  const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.5, 60);
  camera.position.set(0, 14.5, 4.4);
  camera.lookAt(0, 0, 0.15);
  engine.camera = camera;

  // Iluminação leve e limpa (sem custo de shadowMap)
  scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.15));

  const keyLight = new THREE.DirectionalLight(0xfff7e6, 1.45);
  keyLight.position.set(5, 16, 7);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.68);
  rimLight.position.set(-7, 9, -6);
  scene.add(rimLight);

  const resize = () => {
    const w = Math.max(1, host.clientWidth || window.innerWidth);
    const h = Math.max(1, host.clientHeight || window.innerHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };
  resize();
  engine.resizeObs = new ResizeObserver(resize);
  engine.resizeObs.observe(host);

  return true;
}

/**
 * Pré-aquece o Three.js, o Atlas de texturas e os shaders em segundo plano para a 1ª rolagem ser instantânea.
 */
export async function preloadDice3D() {
  if (engine.warmedUp) return;
  const lib = await ensureThree();
  if (!lib) return;
  if (!initWebGLStage()) return;
  engine.warmedUp = true;

  getAtlasMaterial(getThemePalette('normal'), false);
  getBlobShadowResources();
  engine.renderer.compile(engine.scene, engine.camera);
}

function clearActiveDice() {
  if (!engine.scene) return;
  for (const item of engine.activeDice) {
    engine.scene.remove(item.group);
    if (item.shadow) engine.scene.remove(item.shadow);
  }
  engine.activeDice = [];
  if (engine.wrapper) {
    const oldBanner = engine.wrapper.querySelector('.board-dice-banner');
    if (oldBanner) oldBanner.remove();
  }
}

function stopLoop() {
  engine.running = false;
  if (engine.rafId) {
    cancelAnimationFrame(engine.rafId);
    engine.rafId = null;
  }
}

function startPhysicsLoop() {
  stopLoop();
  engine.running = true;
  let prevTime = 0;

  const step = (now) => {
    if (!engine.running) return;
    if (!prevTime) prevTime = now;
    const dt = Math.min(0.032, Math.max(0.004, (now - prevTime) / 1000));
    prevTime = now;

    const gravity = -34;
    let allSettled = true;

    for (let idx = 0; idx < engine.activeDice.length; idx++) {
      const d = engine.activeDice[idx];
      d.elapsed += dt;
      if (d.elapsed < d.delay) {
        d.group.visible = false;
        if (d.shadow) d.shadow.visible = false;
        allSettled = false;
        continue;
      }
      d.group.visible = true;
      if (d.shadow) d.shadow.visible = true;

      const t = d.elapsed - d.delay;

      if (t < d.settleTime) {
        allSettled = false;

        d.vy += gravity * dt;
        d.pos.y += d.vy * dt;
        if (d.pos.y <= d.restY) {
          d.pos.y = d.restY;
          if (d.vy < -1.1) {
            d.vy = -d.vy * 0.46;
            d.vx *= 0.74;
            d.vz *= 0.74;
            d.angVel.multiplyScalar(0.76);
          } else {
            d.vy = 0;
          }
        }

        const progress = Math.min(1, t / d.settleTime);
        if (progress < 0.62) {
          d.pos.x += d.vx * dt;
          d.pos.z += d.vz * dt;
          const drag = Math.pow(0.28, dt);
          d.vx *= drag;
          d.vz *= drag;
        } else {
          const pull = Math.min(1, dt * 8.5);
          d.pos.x += (d.targetX - d.pos.x) * pull;
          d.pos.z += (d.targetZ - d.pos.z) * pull;
        }

        const spinFactor = Math.max(0, 1 - progress * 1.18);
        if (spinFactor > 0.01) {
          scratchEuler.set(
            d.angVel.x * dt * spinFactor,
            d.angVel.y * dt * spinFactor,
            d.angVel.z * dt * spinFactor
          );
          scratchQuat.setFromEuler(scratchEuler);
          d.group.quaternion.premultiply(scratchQuat);
        }

        if (progress > 0.42) {
          const alignT = (progress - 0.42) / 0.58;
          const slerpAlpha = Math.min(1, dt * (3.5 + alignT * 14));
          d.group.quaternion.slerp(d.targetQuat, slerpAlpha);
        }
      } else {
        d.pos.set(d.targetX, d.restY, d.targetZ);
        d.group.quaternion.copy(d.targetQuat);
      }

      d.group.position.copy(d.pos);

      // Atualiza sombra leve conforme a altura do quique
      if (d.shadow) {
        const h = Math.max(0, d.pos.y - d.restY);
        const sScale = Math.max(0.55, 1.0 - h * 0.1);
        d.shadow.scale.setScalar(sScale);
        d.shadow.position.set(d.pos.x + h * 0.14, 0.01, d.pos.z + h * 0.14);
      }
    }

    // Separação suave entre dados para não sobrepor
    const minDist = 1.65;
    for (let i = 0; i < engine.activeDice.length; i++) {
      const a = engine.activeDice[i];
      if (!a.group.visible) continue;
      for (let j = i + 1; j < engine.activeDice.length; j++) {
        const b = engine.activeDice[j];
        if (!b.group.visible) continue;
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.001 && dist < minDist) {
          const push = (minDist - dist) * 0.35;
          const nx = dx / dist;
          const nz = dz / dist;
          a.pos.x -= nx * push;
          a.pos.z -= nz * push;
          b.pos.x += nx * push;
          b.pos.z += nz * push;
          a.group.position.copy(a.pos);
          b.group.position.copy(b.pos);
        }
      }
    }

    engine.renderer.render(engine.scene, engine.camera);

    if (!allSettled) {
      engine.rafId = requestAnimationFrame(step);
    } else {
      engine.running = false;
      engine.rafId = null;
    }
  };

  engine.rafId = requestAnimationFrame(step);
}

/**
 * Arremessa os dados 3D reais pelo cenário, parando no centro com os resultados para cima.
 */
export async function rollDiceOnBoard3D(visualDice = [], entry = null) {
  if (!visualDice.length) return false;
  const threeLib = await ensureThree();
  if (!threeLib) return false;
  if (!initWebGLStage()) return false;

  clearTimeout(engine.fadeTimer);
  clearTimeout(engine.clearTimer);
  stopLoop();
  clearActiveDice();

  engine.wrapper.classList.remove('hidden', 'fading-out');

  const shadowRes = getBlobShadowResources();
  const maxShow = 10;
  const shown = visualDice.slice(0, maxShow);
  const overflow = visualDice.length - shown.length;

  const isNarrow = (engine.host?.clientWidth || window.innerWidth) < 620;
  const cols = shown.length <= 4 ? shown.length : Math.ceil(shown.length / 2);
  const rows = Math.ceil(shown.length / cols);
  const spacingX = isNarrow ? 1.85 : 2.15;
  const spacingZ = isNarrow ? 1.9 : 2.15;
  const throwSide = Math.random() < 0.5 ? -1 : 1;

  shown.forEach((dieSpec, i) => {
    const { group, targetQuat, restY } = create3DDieObject(dieSpec);
    const col = i % cols;
    const row = Math.floor(i / cols);
    const itemsInRow = row === rows - 1 ? shown.length - row * cols : cols;

    const targetX = (col - (itemsInRow - 1) / 2) * spacingX + (Math.random() - 0.5) * 0.28;
    const targetZ = (row - (rows - 1) / 2) * spacingZ - 0.3 + (Math.random() - 0.5) * 0.25;

    const startX = throwSide * (isNarrow ? 6.2 : 9.4) + (Math.random() - 0.5) * 1.4;
    const startY = 3.2 + Math.random() * 1.8;
    const startZ = 2.2 + (Math.random() - 0.5) * 2.4;

    const vx = (targetX - startX) * 1.75;
    const vz = (targetZ - startZ) * 1.65;
    const vy = 3.6 + Math.random() * 2.2;

    group.position.set(startX, startY, startZ);
    group.rotation.set(
      Math.random() * Math.PI * 2,
      Math.random() * Math.PI * 2,
      Math.random() * Math.PI * 2
    );
    group.visible = false;
    engine.scene.add(group);

    const shadow = new THREE.Mesh(shadowRes.geo, shadowRes.mat);
    shadow.position.set(startX, 0.01, startZ);
    shadow.visible = false;
    engine.scene.add(shadow);

    engine.activeDice.push({
      group,
      shadow,
      pos: new THREE.Vector3(startX, startY, startZ),
      vx,
      vy,
      vz,
      angVel: new THREE.Vector3(
        (Math.random() > 0.5 ? 1 : -1) * (11 + Math.random() * 8),
        (Math.random() > 0.5 ? 1 : -1) * (9 + Math.random() * 8),
        (Math.random() > 0.5 ? 1 : -1) * (11 + Math.random() * 8)
      ),
      targetX,
      targetZ,
      restY,
      targetQuat,
      delay: i * 0.06,
      elapsed: 0,
      settleTime: 1.24 + Math.random() * 0.14
    });
  });

  if (entry) {
    const banner = document.createElement('div');
    const bannerTone = entry.hasCrit ? ' crit' : entry.hasFumble ? ' fumble' : '';
    banner.className = 'board-dice-banner glass' + bannerTone;
    banner.style.setProperty('--banner-y', Math.round(rows * 56 + 44) + 'px');

    const titleSpan = document.createElement('span');
    titleSpan.className = 'bd-banner-title';
    const extraTxt = overflow > 0 ? ' (+' + overflow + ' dados)' : '';
    titleSpan.textContent =
      (entry.speaker || 'Mesa') + ' • ' + (entry.label || entry.formula || 'Rolagem') + extraTxt;

    const totalStrong = document.createElement('strong');
    totalStrong.className = 'bd-banner-total';
    totalStrong.textContent = String(entry.total ?? 0);

    banner.appendChild(titleSpan);
    banner.appendChild(totalStrong);

    if (entry.damageResult) {
      const dmgBadge = document.createElement('span');
      dmgBadge.className = 'bd-banner-dmg';
      dmgBadge.textContent = 'Dano: ' + entry.damageResult.total;
      banner.appendChild(dmgBadge);
    }
    if (entry.secret) {
      const secBadge = document.createElement('span');
      secBadge.className = 'bd-banner-secret';
      secBadge.textContent = 'Só Mestre';
      banner.appendChild(secBadge);
    }

    engine.wrapper.appendChild(banner);
  }

  startPhysicsLoop();

  engine.fadeTimer = setTimeout(() => {
    if (engine.wrapper) engine.wrapper.classList.add('fading-out');
  }, 4200);

  engine.clearTimer = setTimeout(() => {
    stopLoop();
    clearActiveDice();
    if (engine.wrapper) {
      engine.wrapper.classList.add('hidden');
      engine.wrapper.classList.remove('fading-out');
    }
    if (engine.renderer && engine.scene && engine.camera) {
      engine.renderer.clear();
    }
  }, 4750);

  return true;
}
// FIM DO DICE3D.JS
