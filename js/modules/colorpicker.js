/**
 * Seletor de cores modular (Esfera HSV + Brilho + 10 cores rápidas).
 * Substitui visualmente qualquer <input type="color"> mantendo compatibilidade total.
 */

const PRESET_COLORS = [
  '#ffffff', // Branco
  '#1b2230', // Ardósia
  '#0f172a', // Noite
  '#2563eb', // Azul Real
  '#38bdf8', // Ciano
  '#10b981', // Esmeralda
  '#d4a64f', // Dourado
  '#f97316', // Âmbar
  '#ef4444', // Carmesim
  '#a855f7'  // Ametista
];

const attachedInputs = new Set();
let popoverEl = null;
let activeInput = null;
let activeHsv = { h: 220, s: 0.6, v: 1 };
let wheelCanvas = null;
let wheelCache = null;

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function hsvToHex(h, s, v) {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;

  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  const toHex = (val) => Math.round((val + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function hexToHsv(hex) {
  const clean = (hex || '#2563eb').replace('#', '').trim();
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);

  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { h: 220, s: 0.8, v: 0.9 };

  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  if (h < 0) h += 360;

  return { h, s: max === 0 ? 0 : d / max, v: max };
}

function buildWheelCache(size) {
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const ctx = off.getContext('2d');
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const r = size / 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - r;
      const dy = y - r;
      const dist = Math.hypot(dx, dy);
      if (dist > r) continue;

      let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (deg < 0) deg += 360;

      const s = dist / r;
      const c = s;
      const xv = c * (1 - Math.abs(((deg / 60) % 2) - 1));
      const m = 1 - c;
      let rr = 0, gg = 0, bb = 0;

      if (deg < 60) [rr, gg, bb] = [c, xv, 0];
      else if (deg < 120) [rr, gg, bb] = [xv, c, 0];
      else if (deg < 180) [rr, gg, bb] = [0, c, xv];
      else if (deg < 240) [rr, gg, bb] = [0, xv, c];
      else if (deg < 300) [rr, gg, bb] = [xv, 0, c];
      else [rr, gg, bb] = [c, 0, xv];

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((rr + m) * 255);
      data[idx + 1] = Math.round((gg + m) * 255);
      data[idx + 2] = Math.round((bb + m) * 255);
      data[idx + 3] = dist > r - 1.2 ? Math.round((r - dist) * 210) : 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return off;
}

function drawWheel() {
  if (!wheelCanvas) return;
  const ctx = wheelCanvas.getContext('2d');
  const size = wheelCanvas.width;
  const r = size / 2;

  if (!wheelCache) wheelCache = buildWheelCache(size);

  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(wheelCache, 0, 0);

  // Escurecimento conforme o brilho (V)
  if (activeHsv.v < 1) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(r, r, r - 0.5, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(0, 0, 0, ${1 - activeHsv.v})`;
    ctx.fill();
    ctx.restore();
  }

  // Marcador da cor selecionada na esfera
  const rad = (activeHsv.h * Math.PI) / 180;
  const px = r + Math.cos(rad) * (activeHsv.s * (r - 4));
  const py = r + Math.sin(rad) * (activeHsv.s * (r - 4));

  ctx.save();
  ctx.beginPath();
  ctx.arc(px, py, 7, 0, Math.PI * 2);
  ctx.fillStyle = hsvToHex(activeHsv.h, activeHsv.s, activeHsv.v);
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(px, py, 8.5, 0, Math.PI * 2);
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.stroke();
  ctx.restore();
}

function applyColorToActive(hex, fromHexInput = false) {
  if (!activeInput) return;
  activeInput.value = hex;
  activeInput.dispatchEvent(new Event('input', { bubbles: true }));
  activeInput.dispatchEvent(new Event('change', { bubbles: true }));
  updateTriggerSwatch(activeInput);

  if (popoverEl) {
    const hexEl = popoverEl.querySelector('#cp-hex-input');
    const previewEl = popoverEl.querySelector('#cp-preview-dot');
    if (hexEl && !fromHexInput) hexEl.value = hex.toUpperCase();
    if (previewEl) previewEl.style.background = hex;
  }
}

function ensurePopover() {
  if (popoverEl) return popoverEl;

  popoverEl = document.createElement('div');
  popoverEl.className = 'cp-popover glass hidden';
  popoverEl.innerHTML = `
    <div class="cp-wheel-wrap">
      <canvas id="cp-wheel-canvas" width="176" height="176"></canvas>
    </div>
    <div class="cp-brightness-row">
      <span class="cp-label">Brilho</span>
      <input type="range" id="cp-val-slider" min="0" max="100" value="100" />
    </div>
    <div class="cp-presets" id="cp-presets"></div>
    <div class="cp-footer">
      <span class="cp-preview-dot" id="cp-preview-dot"></span>
      <input type="text" id="cp-hex-input" class="cp-hex-input" maxlength="7" />
      <button type="button" class="btn btn-primary btn-sm" id="cp-close-btn">OK</button>
    </div>
  `;
  document.body.appendChild(popoverEl);

  wheelCanvas = popoverEl.querySelector('#cp-wheel-canvas');
  const valSlider = popoverEl.querySelector('#cp-val-slider');
  const hexInput = popoverEl.querySelector('#cp-hex-input');
  const presetsBox = popoverEl.querySelector('#cp-presets');

  // 10 quadradinhos discretos de cores padrão
  for (const col of PRESET_COLORS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cp-preset-sq';
    btn.style.background = col;
    btn.title = col.toUpperCase();
    btn.onclick = () => {
      activeHsv = hexToHsv(col);
      valSlider.value = Math.round(activeHsv.v * 100);
      drawWheel();
      applyColorToActive(col);
    };
    presetsBox.appendChild(btn);
  }

  // Interação mouse + toque na esfera
  const pickFromPointer = (e) => {
    const rect = wheelCanvas.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const dx = e.clientX - rect.left - cx;
    const dy = e.clientY - rect.top - cy;
    const dist = Math.min(cx, Math.hypot(dx, dy));

    let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (deg < 0) deg += 360;

    activeHsv.h = deg;
    activeHsv.s = clamp(dist / cx, 0, 1);
    drawWheel();
    applyColorToActive(hsvToHex(activeHsv.h, activeHsv.s, activeHsv.v));
  };

  let dragging = false;
  wheelCanvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    wheelCanvas.setPointerCapture(e.pointerId);
    pickFromPointer(e);
  });
  wheelCanvas.addEventListener('pointermove', (e) => {
    if (dragging) pickFromPointer(e);
  });
  wheelCanvas.addEventListener('pointerup', () => (dragging = false));
  wheelCanvas.addEventListener('pointercancel', () => (dragging = false));

  valSlider.oninput = () => {
    activeHsv.v = clamp(Number(valSlider.value) / 100, 0, 1);
    drawWheel();
    applyColorToActive(hsvToHex(activeHsv.h, activeHsv.s, activeHsv.v));
  };

  hexInput.oninput = () => {
    const val = hexInput.value.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(val)) {
      activeHsv = hexToHsv(val);
      valSlider.value = Math.round(activeHsv.v * 100);
      drawWheel();
      applyColorToActive(val.toLowerCase(), true);
    }
  };

  popoverEl.querySelector('#cp-close-btn').onclick = closeColorPicker;

  document.addEventListener('pointerdown', (e) => {
    if (!popoverEl || popoverEl.classList.contains('hidden')) return;
    if (popoverEl.contains(e.target)) return;
    if (e.target.closest('.cp-trigger')) return;
    closeColorPicker();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeColorPicker();
  });

  return popoverEl;
}

export function closeColorPicker() {
  if (popoverEl) popoverEl.classList.add('hidden');
  activeInput = null;
}

function openColorPickerFor(inputEl, triggerBtn) {
  const pop = ensurePopover();

  if (activeInput === inputEl && !pop.classList.contains('hidden')) {
    closeColorPicker();
    return;
  }

  activeInput = inputEl;
  const currentHex = inputEl.value || '#2563eb';
  activeHsv = hexToHsv(currentHex);

  pop.querySelector('#cp-val-slider').value = Math.round(activeHsv.v * 100);
  pop.querySelector('#cp-hex-input').value = currentHex.toUpperCase();
  pop.querySelector('#cp-preview-dot').style.background = currentHex;
  pop.classList.remove('hidden');
  drawWheel();

  // Posiciona perto do botão sem sair da tela
  const rect = triggerBtn.getBoundingClientRect();
  const popW = pop.offsetWidth || 236;
  const popH = pop.offsetHeight || 310;
  const pad = 12;

  let left = rect.left;
  if (left + popW > window.innerWidth - pad) left = window.innerWidth - popW - pad;
  if (left < pad) left = pad;

  let top = rect.bottom + 8;
  if (top + popH > window.innerHeight - pad) top = rect.top - popH - 8;
  if (top < pad) top = pad;

  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
}

function updateTriggerSwatch(inputEl) {
  const btn = inputEl._cpTrigger;
  if (!btn) return;
  const color = inputEl.value || '#2563eb';
  btn.querySelector('.cp-trigger-swatch').style.background = color;
  btn.querySelector('.cp-trigger-hex').textContent = color.toUpperCase();
}

export function attachColorPicker(inputEl) {
  if (!inputEl || inputEl._cpTrigger) return;

  inputEl.classList.add('cp-native-hidden');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'cp-trigger';
  btn.innerHTML = `
    <span class="cp-trigger-swatch"></span>
    <span class="cp-trigger-hex"></span>
  `;

  inputEl.insertAdjacentElement('afterend', btn);
  inputEl._cpTrigger = btn;
  attachedInputs.add(inputEl);
  updateTriggerSwatch(inputEl);

  btn.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    openColorPickerFor(inputEl, btn);
  };
}

export function syncAllColorPickers() {
  for (const inputEl of attachedInputs) {
    if (!document.body.contains(inputEl)) {
      attachedInputs.delete(inputEl);
      continue;
    }
    updateTriggerSwatch(inputEl);
  }
}
// FIM DO COLORPICKER.JS
