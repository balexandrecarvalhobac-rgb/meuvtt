/**
 * Motor WebGL de Dados 3D Reais (Three.js) sobre o tabuleiro.
 * Geometrias poliédricas reais: D2 (moeda), D3 (prisma), D4, D6, D8, D10 (trapezoedro), D12 e D20.
 * Física de arremesso, quique, colisão entre dados, sombra real no mapa e parada com o resultado exato para cima.
 */

const THREE_URLS = [
  'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js',
  'https://unpkg.com/three@0.160.0/build/three.module.js'
];

let THREE = null;
let loadPromise = null;

const engine = {
  host: null,
  wrapper: null,
  renderer: null,
  scene: null,
  camera: null,
  floor: null,
  resizeObs: null,
  rafId: null,
  fadeTimer: null,
  clearTimer: null,
  activeDice: [],
  running: false,
  geoCache: new Map(),
  texCache: new Map()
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
      text: '#ecfdf5',
      rim: '#10b981'
    };
  }
  if (stateTone === 'fumble') {
    return {
      key: 'fumble',
      body: '#7f1d1d',
      accent: '#f87171',
      edge: '#fca5a5',
      text: '#fef2f2',
      rim: '#ef4444'
    };
  }
  if (stateTone === 'dropped') {
    return {
      key: 'dropped',
      body: '#334155',
      accent: '#64748b',
      edge: '#94a3b8',
      text: '#cbd5e1',
      rim: '#475569'
    };
  }
  if (isLight) {
    return {
      key: 'light',
      body: '#1d4ed8',
      accent: '#3b82f6',
      edge: '#dbeafe',
      text: '#ffffff',
      rim: '#93c5fd'
    };
  }
  return {
    key: 'dark',
    body: '#181a20',
    accent: '#2a2e39',
    edge: '#d4a64f',
    text: '#f8e3a3',
    rim: '#c89b3c'
  };
}

function createFaceMaterial(label, palette, shapeKind, isDropped) {
  const cacheKey = palette.key + '|' + shapeKind + '|' + String(label) + '|' + (isDropped ? '1' : '0');
  if (engine.texCache.has(cacheKey)) {
    return engine.texCache.get(cacheKey);
  }

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Gradiente metálico/resina na face
  const grad = ctx.createRadialGradient(size * 0.36, size * 0.32, 16, size * 0.5, size * 0.5, size * 0.72);
  grad.addColorStop(0, palette.accent);
  grad.addColorStop(1, palette.body);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Moldura interna sutil para destaque de cada face
  if (shapeKind === 'square') {
    ctx.strokeStyle = palette.edge;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 10;
    ctx.strokeRect(14, 14, size - 28, size - 28);
    ctx.globalAlpha = 1;
  } else if (shapeKind === 'coin') {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.44, 0, Math.PI * 2);
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 10;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.37, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 4;
    ctx.stroke();
  }

  const textStr = String(label);
  if (textStr) {
    const isMulti = textStr.length >= 3;
    const baseFont =
      shapeKind === 'square'
        ? isMulti ? 76 : 112
        : shapeKind === 'coin'
        ? 118
        : shapeKind === 'kite'
        ? isMulti ? 62 : 82
        : shapeKind === 'pent'
        ? isMulti ? 62 : 82
        : isMulti ? 54 : 74;

    ctx.font = '900 ' + baseFont + 'px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = shapeKind === 'coin' ? '#1c1917' : palette.text;
    ctx.fillText(textStr, size / 2, size / 2 + 4);
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // Sublinhado clássico em 6 e 9 para leitura sem ambiguidade
    if (textStr === '6' || textStr === '9') {
      const barW = baseFont * 0.46;
      const barY = size / 2 + baseFont * 0.46;
      ctx.fillStyle = shapeKind === 'coin' ? '#1c1917' : palette.edge;
      ctx.fillRect(size / 2 - barW / 2, barY, barW, 7);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: shapeKind === 'coin' ? 0.24 : 0.32,
    metalness: shapeKind === 'coin' ? 0.65 : 0.24,
    transparent: Boolean(isDropped),
    opacity: isDropped ? 0.52 : 1
  });

  engine.texCache.set(cacheKey, mat);
  return mat;
}

/**
 * Textura específica de D4 clássico (3 números próximos aos vértices do triângulo).
 */
function createD4FaceMaterial(cornerLabels, cornerUvs, palette, isDropped) {
  const key = palette.key + '|d4|' + cornerLabels.join(',') + '|' + (isDropped ? '1' : '0');
  if (engine.texCache.has(key)) return engine.texCache.get(key);

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createRadialGradient(size * 0.38, size * 0.35, 16, size * 0.5, size * 0.5, size * 0.72);
  grad.addColorStop(0, palette.accent);
  grad.addColorStop(1, palette.body);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;

  for (let i = 0; i < 3; i++) {
    const px = cornerUvs[i].u * size;
    const py = (1 - cornerUvs[i].v) * size;
    const dx = px - cx;
    const dy = py - cy;
    const tx = cx + dx * 0.58;
    const ty = cy + dy * 0.58;
    const ang = Math.atan2(dy, dx) + Math.PI / 2;

    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(ang);
    ctx.font = '900 54px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.75)';
    ctx.shadowBlur = 7;
    ctx.fillStyle = palette.text;
    ctx.fillText(String(cornerLabels[i]), 0, 0);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.3,
    metalness: 0.24,
    transparent: Boolean(isDropped),
    opacity: isDropped ? 0.52 : 1
  });

  engine.texCache.set(key, mat);
  return mat;
}

/**
 * Agrupa triângulos coplanares de qualquer geometria convexa em faces com UVs centralizados e bases (T, B, N).
 */
function buildGroupedPolyhedronData(rawGeom, uvPad) {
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

  groups.forEach((g, faceIdx) => {
    // Deduplica vértices da face para achar o centro geométrico exato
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

    // Base ortonormal (T direita, B cima, N normal externa) com B apontando para um vértice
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

    const scale = 2 * maxR * (uvPad || 1.06);
    const start = cursor;

    g.tris.forEach((tri) => {
      tri.forEach((v) => {
        positions.push(v.x, v.y, v.z);
        normals.push(g.N.x, g.N.y, g.N.z);
        const d = v.clone().sub(center);
        uvs.push(0.5 + d.dot(T) / scale, 0.5 + d.dot(B) / scale);
        cursor += 1;
      });
    });

    outGeom.addGroup(start, cursor - start, faceIdx);
    faces.push({ N: g.N.clone(), T, B, center, uniq, scale });
  });

  outGeom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  outGeom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  outGeom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  outGeom.computeBoundingSphere();
  geom.dispose();

  return { geometry: outGeom, faces };
}

/**
 * Constrói um D10 real (Trapezoedro Pentagonal com 10 faces em pipa estritamente planas).
 */
function buildD10Data(radius) {
  const R = radius;
  const H = radius * 1.06;
  const h = H * 0.105572809; // Razão exata (1 - cos36)/(1 + cos36) para faces 100% planas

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
  const geometry = new THREE.BufferGeometry();
  const faces = [];
  let cursor = 0;

  kites.forEach((kf, idx) => {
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

    const start = cursor;
    tris.forEach((tri) => {
      tri.forEach((v) => {
        positions.push(v.x, v.y, v.z);
        normals.push(N.x, N.y, N.z);
        const d = v.clone().sub(roughCenter);
        uvs.push(0.5 + d.dot(T) / scale, 0.5 + d.dot(B) / scale);
        cursor += 1;
      });
    });

    geometry.addGroup(start, cursor - start, idx);
    faces.push({ N, T, B, value: kf.value });
  });

  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeBoundingSphere();

  return { geometry, faces };
}

/**
 * Constrói um D3 real em formato de prisma hexagonal de mesa (6 faces laterais: 1,2,3,1,2,3).
 */
function buildD3Data(radius, length) {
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
  const geometry = new THREE.BufferGeometry();
  const faces = [];
  let cursor = 0;

  // 6 faces retangulares laterais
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
    const triN = new THREE.Vector3().crossVectors(e1, e2);
    const flip = triN.dot(N) < 0;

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
    const start = cursor;
    tris.forEach((tri) => {
      tri.forEach((v) => {
        positions.push(v.x, v.y, v.z);
        normals.push(N.x, N.y, N.z);
        const d = v.clone().sub(center);
        uvs.push(0.5 + d.dot(T) / (w * 1.05), 0.5 + d.dot(B) / (length * 1.05));
        cursor += 1;
      });
    });

    geometry.addGroup(start, cursor - start, k);
    faces.push({ N, T, B, value: (k % 3) + 1 });
  }

  // Tampas hexagonais nas pontas (material índice 6)
  const capStart = cursor;
  const cA = new THREE.Vector3(0, 0, halfL);
  const cB = new THREE.Vector3(0, 0, -halfL);
  for (let k = 0; k < 6; k++) {
    const kn = (k + 1) % 6;
    [cA, ringA[k], ringA[kn]].forEach((v) => {
      positions.push(v.x, v.y, v.z);
      normals.push(0, 0, 1);
      uvs.push(0.5, 0.5);
      cursor += 1;
    });
    [cB, ringB[kn], ringB[k]].forEach((v) => {
      positions.push(v.x, v.y, v.z);
      normals.push(0, 0, -1);
      uvs.push(0.5, 0.5);
      cursor += 1;
    });
  }
  geometry.addGroup(capStart, cursor - capStart, 6);

  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeBoundingSphere();

  return { geometry, faces };
}

/**
 * Calcula a rotação exata (Quaternion) que coloca a face vencedora virada para cima e legível para o jogador.
 */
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

/**
 * Calcula exatamente a altura de repouso (restY) para o sólido encostar na mesa y=0 sem afundar nem flutuar.
 */
function computeRestY(meshOrGroup, targetQuat) {
  let minY = Infinity;
  const v = new THREE.Vector3();
  meshOrGroup.traverse((child) => {
    if (!child.isMesh || !child.geometry) return;
    const pos = child.geometry.getAttribute('position');
    if (!pos) return;
    child.updateMatrix();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      v.applyMatrix4(child.matrix);
      v.applyQuaternion(targetQuat);
      if (v.y < minY) minY = v.y;
    }
  });
  return Number.isFinite(minY) ? -minY : 0.7;
}

/**
 * Cria um dado 3D completo (malha + arestas + rotação alvo para o valor sorteado).
 */
function create3DDieObject(dieSpec) {
  const sides = Number(dieSpec.sides) || 20;
  const value = Number(dieSpec.value) || 1;
  const isDropped = dieSpec.kept === false;
  const tone = isDropped ? 'dropped' : dieSpec.crit ? 'crit' : dieSpec.fumble ? 'fumble' : 'normal';
  const palette = getThemePalette(tone);
  const yawRad = ((Math.random() - 0.5) * 34 * Math.PI) / 180;

  const group = new THREE.Group();
  let targetQuat = new THREE.Quaternion();
  let edgeGeom = null;

  if (sides === 2) {
    // D2: Moeda 3D dourada espessa com tampas 1 e 2
    const coinPalette = {
      key: 'coin_' + tone,
      body: '#b45309',
      accent: '#fde047',
      edge: '#fef08a',
      text: '#1c1917',
      rim: '#facc15'
    };
    const r = 0.72;
    const h = 0.16;
    const bodyGeo = new THREE.CylinderGeometry(r, r, h, 36, 1, true);
    const rimMat = new THREE.MeshStandardMaterial({
      color: isDropped ? 0x64748b : 0xd4a64f,
      roughness: 0.25,
      metalness: 0.78,
      transparent: isDropped,
      opacity: isDropped ? 0.52 : 1
    });
    const bodyMesh = new THREE.Mesh(bodyGeo, rimMat);
    bodyMesh.castShadow = true;
    group.add(bodyMesh);

    const capGeo = new THREE.CircleGeometry(r, 36);
    const topCap = new THREE.Mesh(capGeo, createFaceMaterial('1', coinPalette, 'coin', isDropped));
    topCap.rotation.x = -Math.PI / 2;
    topCap.position.y = h / 2 + 0.002;
    topCap.castShadow = true;
    group.add(topCap);

    const botCap = new THREE.Mesh(capGeo, createFaceMaterial('2', coinPalette, 'coin', isDropped));
    botCap.rotation.x = Math.PI / 2;
    botCap.position.y = -h / 2 - 0.002;
    botCap.castShadow = true;
    group.add(botCap);

    const face =
      value === 1
        ? { N: new THREE.Vector3(0, 1, 0), B: new THREE.Vector3(0, 0, -1), T: new THREE.Vector3(1, 0, 0) }
        : { N: new THREE.Vector3(0, -1, 0), B: new THREE.Vector3(0, 0, 1), T: new THREE.Vector3(1, 0, 0) };
    targetQuat = computeFaceUpQuaternion(face, yawRad);
  } else if (sides === 3) {
    // D3: Prisma hexagonal 3D de mesa
    let cached = engine.geoCache.get('d3');
    if (!cached) {
      cached = buildD3Data(0.62, 1.24);
      engine.geoCache.set('d3', cached);
    }
    const mats = cached.faces.map((f) => createFaceMaterial(f.value, palette, 'square', isDropped));
    mats.push(
      new THREE.MeshStandardMaterial({
        color: palette.body,
        roughness: 0.35,
        metalness: 0.3,
        transparent: isDropped,
        opacity: isDropped ? 0.52 : 1
      })
    );
    const mesh = new THREE.Mesh(cached.geometry, mats);
    mesh.castShadow = true;
    group.add(mesh);
    edgeGeom = cached.geometry;

    const targetFace = cached.faces.find((f) => f.value === value) || cached.faces[0];
    targetQuat = computeFaceUpQuaternion(targetFace, yawRad);
  } else if (sides === 4) {
    // D4: Tetraedro clássico (vértice vencedor aponta para cima com o número no topo das 3 faces visíveis)
    let cached = engine.geoCache.get('d4');
    if (!cached) {
      const raw = new THREE.TetrahedronGeometry(0.95, 0);
      const data = buildGroupedPolyhedronData(raw, 1.02);
      raw.dispose();

      // Identifica os 4 vértices únicos do tetraedro e atribui 1, 2, 3, 4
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
          uvs.push({
            u: 0.5 + rel.dot(f.T) / f.scale,
            v: 0.5 + rel.dot(f.B) / f.scale
          });
        });
        return { labels, uvs };
      });

      cached = { geometry: data.geometry, faces: data.faces, verts, faceCornerInfo };
      engine.geoCache.set('d4', cached);
    }

    const mats = cached.faceCornerInfo.map((info) =>
      createD4FaceMaterial(info.labels, info.uvs, palette, isDropped)
    );
    const mesh = new THREE.Mesh(cached.geometry, mats);
    mesh.castShadow = true;
    group.add(mesh);
    edgeGeom = cached.geometry;

    // Alinha o vértice vencedor (1..4) para cima (+Y) e uma das 3 faces visíveis de frente para o jogador (+Z)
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
  } else if (sides === 6) {
    // D6: Cubo 3D com faces opostas somando 7
    let geo = engine.geoCache.get('d6');
    if (!geo) {
      geo = new THREE.BoxGeometry(1.12, 1.12, 1.12);
      engine.geoCache.set('d6', geo);
    }
    const faceSpecs = [
      { value: 2, N: new THREE.Vector3(1, 0, 0),  B: new THREE.Vector3(0, 1, 0),  T: new THREE.Vector3(0, 0, -1) },
      { value: 5, N: new THREE.Vector3(-1, 0, 0), B: new THREE.Vector3(0, 1, 0),  T: new THREE.Vector3(0, 0, 1) },
      { value: 1, N: new THREE.Vector3(0, 1, 0),  B: new THREE.Vector3(0, 0, -1), T: new THREE.Vector3(1, 0, 0) },
      { value: 6, N: new THREE.Vector3(0, -1, 0), B: new THREE.Vector3(0, 0, 1),  T: new THREE.Vector3(1, 0, 0) },
      { value: 3, N: new THREE.Vector3(0, 0, 1),  B: new THREE.Vector3(0, 1, 0),  T: new THREE.Vector3(1, 0, 0) },
      { value: 4, N: new THREE.Vector3(0, 0, -1), B: new THREE.Vector3(0, 1, 0),  T: new THREE.Vector3(-1, 0, 0) }
    ];
    const mats = faceSpecs.map((f) => createFaceMaterial(f.value, palette, 'square', isDropped));
    const mesh = new THREE.Mesh(geo, mats);
    mesh.castShadow = true;
    group.add(mesh);
    edgeGeom = geo;

    const targetFace = faceSpecs.find((f) => f.value === value) || faceSpecs[0];
    targetQuat = computeFaceUpQuaternion(targetFace, yawRad);
  } else if (sides === 8) {
    // D8: Octaedro 3D real
    let cached = engine.geoCache.get('d8');
    if (!cached) {
      const raw = new THREE.OctahedronGeometry(0.86, 0);
      cached = buildGroupedPolyhedronData(raw, 1.08);
      raw.dispose();
      engine.geoCache.set('d8', cached);
    }
    const mats = cached.faces.map((_, idx) => createFaceMaterial(idx + 1, palette, 'tri', isDropped));
    const mesh = new THREE.Mesh(cached.geometry, mats);
    mesh.castShadow = true;
    group.add(mesh);
    edgeGeom = cached.geometry;

    const targetFace = cached.faces[Math.max(0, Math.min(7, value - 1))];
    targetQuat = computeFaceUpQuaternion(targetFace, yawRad);
  } else if (sides === 10) {
    // D10: Trapezoedro Pentagonal 3D real
    let cached = engine.geoCache.get('d10');
    if (!cached) {
      cached = buildD10Data(0.84);
      engine.geoCache.set('d10', cached);
    }
    const mats = cached.faces.map((f) => createFaceMaterial(f.value, palette, 'kite', isDropped));
    const mesh = new THREE.Mesh(cached.geometry, mats);
    mesh.castShadow = true;
    group.add(mesh);
    edgeGeom = cached.geometry;

    const targetFace = cached.faces.find((f) => f.value === value) || cached.faces[0];
    targetQuat = computeFaceUpQuaternion(targetFace, yawRad);
  } else if (sides === 12) {
    // D12: Dodecaedro 3D real (12 faces pentagonais)
    let cached = engine.geoCache.get('d12');
    if (!cached) {
      const raw = new THREE.DodecahedronGeometry(0.84, 0);
      cached = buildGroupedPolyhedronData(raw, 1.08);
      raw.dispose();
      engine.geoCache.set('d12', cached);
    }
    const mats = cached.faces.map((_, idx) => createFaceMaterial(idx + 1, palette, 'pent', isDropped));
    const mesh = new THREE.Mesh(cached.geometry, mats);
    mesh.castShadow = true;
    group.add(mesh);
    edgeGeom = cached.geometry;

    const targetFace = cached.faces[Math.max(0, Math.min(11, value - 1))];
    targetQuat = computeFaceUpQuaternion(targetFace, yawRad);
  } else {
    // D20 (e dados livres como D100, D50): Icosaedro 3D real (20 faces triangulares)
    let cached = engine.geoCache.get('d20');
    if (!cached) {
      const raw = new THREE.IcosahedronGeometry(0.86, 0);
      cached = buildGroupedPolyhedronData(raw, 1.08);
      raw.dispose();
      engine.geoCache.set('d20', cached);
    }
    const isStandard20 = sides === 20;
    const winFaceIdx = isStandard20 ? Math.max(0, Math.min(19, value - 1)) : 0;
    const mats = cached.faces.map((_, idx) => {
      const lbl = isStandard20
        ? idx + 1
        : idx === 0
        ? value
        : Math.max(1, ((value + idx * 7) % sides) + 1);
      return createFaceMaterial(lbl, palette, 'tri', isDropped);
    });
    const mesh = new THREE.Mesh(cached.geometry, mats);
    mesh.castShadow = true;
    group.add(mesh);
    edgeGeom = cached.geometry;

    const targetFace = cached.faces[winFaceIdx];
    targetQuat = computeFaceUpQuaternion(targetFace, yawRad);
  }

  // Arestas brilhantes para ressaltar o volume 3D sobre qualquer mapa
  if (edgeGeom) {
    const edges = new THREE.EdgesGeometry(edgeGeom, 12);
    const lineMat = new THREE.LineBasicMaterial({
      color: palette.edge,
      transparent: true,
      opacity: isDropped ? 0.35 : 0.72
    });
    const wire = new THREE.LineSegments(edges, lineMat);
    wire.scale.setScalar(1.004);
    group.add(wire);
  }

  const restY = computeRestY(group, targetQuat);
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
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch {
    wrapper.remove();
    engine.wrapper = null;
    return false;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.className = 'board-dice-3d-canvas';
  wrapper.appendChild(renderer.domElement);
  engine.renderer = renderer;

  const scene = new THREE.Scene();
  engine.scene = scene;

  // Câmera de mesa levemente inclinada (mostra o volume 3D real e lê perfeitamente a face superior)
  const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.5, 80);
  camera.position.set(0, 14.5, 4.4);
  camera.lookAt(0, 0, 0.15);
  engine.camera = camera;

  // Iluminação 3D de estúdio
  const hemi = new THREE.HemisphereLight(0xffffff, 0x334155, 1.05);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xfff7e6, 1.55);
  keyLight.position.set(5, 16, 7);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.width = 1024;
  keyLight.shadow.mapSize.height = 1024;
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 36;
  keyLight.shadow.camera.left = -10;
  keyLight.shadow.camera.right = 10;
  keyLight.shadow.camera.top = 10;
  keyLight.shadow.camera.bottom = -10;
  keyLight.shadow.bias = -0.001;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.72);
  rimLight.position.set(-7, 9, -6);
  scene.add(rimLight);

  // Chão invisível que recebe a sombra 3D real direto em cima do mapa
  const floorGeo = new THREE.PlaneGeometry(40, 40);
  const floorMat = new THREE.ShadowMaterial({ opacity: 0.42 });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0;
  floor.receiveShadow = true;
  scene.add(floor);
  engine.floor = floor;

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

function clearActiveDice() {
  if (!engine.scene) return;
  for (const item of engine.activeDice) {
    engine.scene.remove(item.group);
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
  let prevTime = performance.now();

  const step = (now) => {
    if (!engine.running) return;
    const dt = Math.min(0.032, Math.max(0.004, (now - prevTime) / 1000));
    prevTime = now;

    const gravity = -34;
    let allSettled = true;

    for (const d of engine.activeDice) {
      d.elapsed += dt;
      if (d.elapsed < d.delay) {
        d.group.visible = false;
        allSettled = false;
        continue;
      }
      d.group.visible = true;

      const t = d.elapsed - d.delay;

      if (t < d.settleTime) {
        allSettled = false;

        // Física vertical (gravidade + quique realista na mesa)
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

        // Movimento horizontal + frenagem suave rumo ao centro do cenário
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

        // Giro 3D livre no início, desacelerando e alinhando exatamente a face vencedora para cima
        const spinFactor = Math.max(0, 1 - progress * 1.18);
        if (spinFactor > 0.01) {
          const stepQ = new THREE.Quaternion().setFromEuler(
            new THREE.Euler(
              d.angVel.x * dt * spinFactor,
              d.angVel.y * dt * spinFactor,
              d.angVel.z * dt * spinFactor
            )
          );
          d.group.quaternion.premultiply(stepQ);
        }

        if (progress > 0.42) {
          const alignT = (progress - 0.42) / 0.58;
          const slerpAlpha = Math.min(1, dt * (3.5 + alignT * 14));
          d.group.quaternion.slerp(d.targetQuat, slerpAlpha);
        }
      } else {
        // Pousado: trava exata no resultado para cima
        d.pos.set(d.targetX, d.restY, d.targetZ);
        d.group.quaternion.copy(d.targetQuat);
      }

      d.group.position.copy(d.pos);
    }

    // Colisão leve entre dados no plano XZ durante o rolamento para nunca entrarem um no outro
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
 * Retorna true se o motor WebGL 3D executou, ou false para permitir fallback CSS.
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

    // Velocidade inicial mirando o ponto de pouso no centro do cenário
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

    engine.activeDice.push({
      group,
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
      delay: i * 0.065,
      elapsed: 0,
      settleTime: 1.28 + Math.random() * 0.14
    });
  });

  // Banner discreto com o total logo abaixo dos dados 3D no centro do cenário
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

  // Fica visível sobre o mapa por 4,2s após o arremesso e some suavemente liberando a GPU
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
