/**
 * Módulo de Personagens (Jogadores).
 * Inclui criação com 4 sprites direcionais + Imagem para Conversa,
 * Ficha Automática de D&D 5e (2014), Inventário (itens, moedas e documentos)
 * e Diário de Campanha com salvamento automático offline.
 */

import {
  state,
  getSceneById,
  addPlayerPin,
  updatePin,
  removePin,
  getPinCombatIndex,
  setSelectedPin,
  setActivePlayerPin
} from '../core/state.js';
import { compressImage, formatBytes } from '../core/media.js';
import { saveMediaRecord, getMediaRecord } from '../core/storage.js';
import { showToast, showModalConfirm } from './ui.js';
import { attachColorPicker } from './colorpicker.js';
import { renderIconPicker, getIconMarkup, getDefaultIconForPin, getUiIcon } from './icons.js';
import { DND_SIZES, triggerMacroRoll } from './npcs.js';
import { openDocumentViewer } from './documents.js';

export const DND_ABILITIES = [
  { key: 'str', short: 'FOR', label: 'Força' },
  { key: 'dex', short: 'DES', label: 'Destreza' },
  { key: 'con', short: 'CON', label: 'Constituição' },
  { key: 'int', short: 'INT', label: 'Inteligência' },
  { key: 'wis', short: 'SAB', label: 'Sabedoria' },
  { key: 'cha', short: 'CAR', label: 'Carisma' }
];

export const DND_SKILLS = [
  { key: 'acrobatics',     label: 'Acrobacia',        ab: 'dex' },
  { key: 'arcana',         label: 'Arcanismo',        ab: 'int' },
  { key: 'athletics',      label: 'Atletismo',        ab: 'str' },
  { key: 'performance',    label: 'Atuação',          ab: 'cha' },
  { key: 'deception',      label: 'Enganação',        ab: 'cha' },
  { key: 'stealth',        label: 'Furtividade',      ab: 'dex' },
  { key: 'history',        label: 'História',         ab: 'int' },
  { key: 'intimidation',   label: 'Intimidação',      ab: 'cha' },
  { key: 'insight',        label: 'Intuição',         ab: 'wis' },
  { key: 'investigation',  label: 'Investigação',     ab: 'int' },
  { key: 'animalHandling', label: 'Lidar com Animais',ab: 'wis' },
  { key: 'medicine',       label: 'Medicina',         ab: 'wis' },
  { key: 'nature',         label: 'Natureza',         ab: 'int' },
  { key: 'perception',     label: 'Percepção',        ab: 'wis' },
  { key: 'persuasion',     label: 'Persuasão',        ab: 'cha' },
  { key: 'sleightOfHand',  label: 'Prestidigitação',  ab: 'dex' },
  { key: 'religion',       label: 'Religião',         ab: 'int' },
  { key: 'survival',       label: 'Sobrevivência',    ab: 'wis' }
];

export function createDefaultDnd5eSheet() {
  return {
    system: 'dnd5e-2014',
    className: '',
    level: 1,
    race: '',
    background: '',
    alignment: '',
    xp: 0,
    speed: '9m',
    tempHp: 0,
    hitDice: '1d8',
    inspiration: false,
    initMisc: 0,
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    saves: { str: false, dex: false, con: false, int: false, wis: false, cha: false },
    skills: {}, // skillKey -> 0 (nenhuma) | 1 (proficiente) | 2 (especialista)
    deathSaves: { success: 0, fail: 0 },
    proficiencies: '',
    features: ''
  };
}

function ensurePlayerData(pin) {
  const def = createDefaultDnd5eSheet();
  if (!pin.sheet) {
    pin.sheet = def;
  } else {
    pin.sheet.abilities = { ...def.abilities, ...(pin.sheet.abilities || {}) };
    pin.sheet.saves = { ...def.saves, ...(pin.sheet.saves || {}) };
    pin.sheet.skills = { ...(pin.sheet.skills || {}) };
    pin.sheet.deathSaves = { ...def.deathSaves, ...(pin.sheet.deathSaves || {}) };
  }
  if (!pin.bag) {
    pin.bag = { coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [] };
  } else {
    pin.bag.coins = { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0, ...(pin.bag.coins || {}) };
    if (!Array.isArray(pin.bag.items)) pin.bag.items = [];
  }
  if (!Array.isArray(pin.journal)) pin.journal = [];
  if (!Array.isArray(pin.macros)) pin.macros = [];
}

function calcMod(score) {
  const n = Number(score);
  return Math.floor(((Number.isFinite(n) ? n : 10) - 10) / 2);
}

function calcProfBonus(level) {
  const lv = Math.max(1, Math.min(20, Math.floor(Number(level) || 1)));
  return Math.ceil(lv / 4) + 1;
}

function fmtSigned(n) {
  return n >= 0 ? `+${n}` : `${n}`;
}

function rollD20Check(charName, label, bonus) {
  const nat = 1 + Math.floor(Math.random() * 20);
  const total = nat + bonus;
  const tag = nat === 20 ? ' • CRÍTICO' : nat === 1 ? ' • FALHA CRÍTICA' : '';
    const msg = `${charName} • ${label}: ${total} (d20[${nat}] ${fmtSigned(bonus)})${tag}`;
  showToast(msg);
  window.dispatchEvent(new CustomEvent('vtt:dice-roll', { detail: { text: msg } }));
}

/**
 * Processa a Imagem para Conversa preservando transparência de .png.
 */
async function processDialogueImage(file) {
  const isPng = file.type === 'image/png' || /\.png$/i.test(file.name || '');
  const imgUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Falha ao ler imagem.'));
      el.src = imgUrl;
    });

    const maxSide = 1024;
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const id = `media_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    if (isPng && scale === 1 && file.size <= 700 * 1024) {
      return { id, blob: file, mimeType: 'image/png', width, height, originalSize: file.size, compressedSize: file.size };
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);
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

async function getMediaPreviewUrl(id) {
  if (!id) return null;
  const rec = await getMediaRecord(id);
  return rec?.blob ? URL.createObjectURL(rec.blob) : null;
}

let activePlayerHubCleanup = null;

function getOrCreatePlayerPopupRoot() {
  let el = document.getElementById('player-hub-popup');
  if (!el) {
    el = document.createElement('div');
    el.id = 'player-hub-popup';
    el.className = 'player-hub-popup hidden';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  }
  return el;
}

/**
 * Hub Completo do Jogador em janela pop-up flutuante (não bloqueia o mapa nem cobre o pin).
 */
export async function openPlayerHub({ pin, sceneId, board, initialTab = 'sheet' }) {
  if (activePlayerHubCleanup) activePlayerHubCleanup();
  ensurePlayerData(pin);
  const root = getOrCreatePlayerPopupRoot();
  const isGM = state.role === 'gm';
  const tempUrls = [];

  const dialogueUrl = await getMediaPreviewUrl(pin.dialogueImageId);
  if (dialogueUrl) tempUrls.push(dialogueUrl);
  const mainSpriteId = pin.sprites?.front || pin.sprites?.right || pin.sprites?.left || pin.sprites?.back;
  const spriteUrl = await getMediaPreviewUrl(mainSpriteId);
  if (spriteUrl) tempUrls.push(spriteUrl);

  const headerImg = dialogueUrl || spriteUrl;
  const combatPos = getPinCombatIndex(sceneId, pin.id);
  const sizeLabel = DND_SIZES[pin.sizeKey]?.label || 'Médio (1,5m)';

  // Pré-carrega miniaturas dos documentos guardados no inventário global
  const docThumbs = new Map();
  for (const doc of state.inventory || []) {
    if (doc.imageId) {
      const u = await getMediaPreviewUrl(doc.imageId);
      if (u) {
        docThumbs.set(doc.id, u);
        tempUrls.push(u);
      }
    }
  }

    root.classList.remove('minimized');
  root.innerHTML = `
    <div class="modal-card player-hub-card">
      <div class="pin-viewer-header player-hub-header" id="pl-hub-drag-handle" title="Arraste para mover a janela">
        <div class="pin-avatar" style="border-color:${pin.color || '#2563eb'}; background:${pin.color || '#2563eb'}22;">
          ${headerImg ? `<img src="${headerImg}" alt="" />` : `<span class="pin-avatar-svg" style="color:${pin.color || '#2563eb'}">${getIconMarkup(pin.iconId || getDefaultIconForPin(pin), 28)}</span>`}
        </div>
        <div class="pin-viewer-title">
          <h3 id="pl-hub-name"></h3>
          <div class="pin-badges">
            <span class="mini-badge">Jogador</span>
            <span class="mini-badge" id="pl-hub-class-badge"></span>
            <span class="mini-badge">${sizeLabel}</span>
            ${combatPos > 0 ? `<span class="mini-badge badge-lock">Combate #${combatPos}</span>` : ''}
          </div>
        </div>
        <div class="player-hub-win-controls">
          <button type="button" class="mini-btn" id="pl-hub-minimize" title="Minimizar / Expandir">${getUiIcon('minus', 14)}</button>
          <button type="button" class="mini-btn" id="pl-hub-close-top" title="Fechar">${getUiIcon('close', 14)}</button>
        </div>
      </div>

      <div class="modal-tabs modal-tabs-4" role="tablist">
        <button type="button" class="modal-tab ${initialTab === 'sheet' ? 'active' : ''}" data-tab="sheet">${getUiIcon('fileText', 14)}<span>Ficha 5e</span></button>
        <button type="button" class="modal-tab ${initialTab === 'inventory' ? 'active' : ''}" data-tab="inventory">${getUiIcon('backpack', 14)}<span>Inventário</span></button>
        <button type="button" class="modal-tab ${initialTab === 'journal' ? 'active' : ''}" data-tab="journal">${getUiIcon('bookOpen', 14)}<span>Diário</span></button>
        <button type="button" class="modal-tab ${initialTab === 'profile' ? 'active' : ''}" data-tab="profile">${getUiIcon('user', 14)}<span>Perfil</span></button>
      </div>

      <div class="modal-scroll-body">
        <!-- SUBABA 1: FICHA AUTOMÁTICA D&D 5e (2014) -->
        <div class="tab-pane ${initialTab === 'sheet' ? 'active' : ''}" data-pane="sheet">
          <div class="dnd-header-grid">
            <label class="field">
              <span>Classe</span>
              <input class="modal-input" id="sh-class" type="text" placeholder="Ex.: Guerreiro" />
            </label>
            <label class="field">
              <span>Nível</span>
              <input class="modal-input" id="sh-level" type="number" min="1" max="20" />
            </label>
            <label class="field">
              <span>Raça</span>
              <input class="modal-input" id="sh-race" type="text" placeholder="Ex.: Meio-Elfo" />
            </label>
            <label class="field">
              <span>Antecedente</span>
              <input class="modal-input" id="sh-bg" type="text" placeholder="Ex.: Soldado" />
            </label>
            <label class="field">
              <span>Tendência</span>
              <input class="modal-input" id="sh-align" type="text" placeholder="Ex.: Neutro e Bom" />
            </label>
            <label class="field">
              <span>XP</span>
              <input class="modal-input" id="sh-xp" type="number" min="0" />
            </label>
          </div>

          <!-- Faixa de Combate e Automáticos -->
          <div class="dnd-vitals-strip">
            <div class="dnd-stat-box">
              <span class="dnd-stat-label">Proficiência</span>
              <strong class="dnd-stat-big" id="sh-prof-val">+2</strong>
            </div>
            <div class="dnd-stat-box">
              <span class="dnd-stat-label">CA</span>
              <input class="dnd-stat-input" id="sh-ac" type="number" min="0" max="99" />
            </div>
            <button type="button" class="dnd-stat-box dnd-stat-roll" id="sh-init-roll" title="Clique para rolar Iniciativa">
              <span class="dnd-stat-label">${getUiIcon('d20', 12)} Iniciativa</span>
              <strong class="dnd-stat-big" id="sh-init-val">+0</strong>
            </button>
            <div class="dnd-stat-box">
              <span class="dnd-stat-label">Deslocamento</span>
              <input class="dnd-stat-input" id="sh-speed" type="text" placeholder="9m" />
            </div>
            <div class="dnd-stat-box">
              <span class="dnd-stat-label">Perc. Passiva</span>
              <strong class="dnd-stat-big" id="sh-passive-perc">10</strong>
            </div>
            <label class="dnd-stat-box dnd-insp-box">
              <span class="dnd-stat-label">Inspiração</span>
              <input type="checkbox" id="sh-inspiration" />
            </label>
          </div>

          <!-- Bloco de Vida & Testes contra a Morte -->
          <div class="dnd-hp-panel">
            <div class="dnd-hp-inputs">
              <label class="field">
                <span>HP Atual</span>
                <input class="modal-input" id="sh-hp" type="number" min="0" max="9999" />
              </label>
              <label class="field">
                <span>HP Máximo</span>
                <input class="modal-input" id="sh-maxhp" type="number" min="1" max="9999" />
              </label>
              <label class="field">
                <span>HP Temp.</span>
                <input class="modal-input" id="sh-temphp" type="number" min="0" max="9999" />
              </label>
              <label class="field">
                <span>Dados de Vida</span>
                <input class="modal-input" id="sh-hitdice" type="text" placeholder="1d10" />
              </label>
            </div>
            <div class="dnd-death-row">
              <div class="dnd-death-group">
                <span>Sucessos (Morte)</span>
                <div class="death-dots" id="sh-ds-success"></div>
              </div>
              <div class="dnd-death-group">
                <span>Falhas (Morte)</span>
                <div class="death-dots" id="sh-ds-fail"></div>
              </div>
            </div>
          </div>

          <!-- 6 Atributos com Modificadores Automáticos -->
          <div class="dnd-abilities-grid" id="sh-abilities-grid"></div>

          <!-- Salvaguardas + Perícias (18 oficiais D&D 5e) -->
          <div class="dnd-columns-2">
            <div class="dnd-card">
              <div class="dnd-card-title">Testes de Resistência</div>
              <div id="sh-saves-list" class="dnd-check-list"></div>

              <div class="dnd-card-title" style="margin-top:12px;">Ataques & Habilidades</div>
              <div id="sh-attacks-list" class="macro-roll-list"></div>
              <div class="dnd-quick-atk">
                <input class="modal-input" id="sh-atk-name" type="text" placeholder="Ataque / Magia" />
                <input class="modal-input" id="sh-atk-form" type="text" placeholder="1d20+5" />
                <input class="modal-input" id="sh-atk-dmg" type="text" placeholder="1d8+3" />
                <button type="button" class="btn btn-primary btn-sm" id="sh-atk-add">${getUiIcon('plus', 13)}</button>
              </div>
            </div>

            <div class="dnd-card">
              <div class="dnd-card-title">
                <span>Perícias (clique no ícone para alternar proficiência)</span>
              </div>
              <div id="sh-skills-list" class="dnd-check-list"></div>
            </div>
          </div>

          <!-- Proficiências & Características -->
          <div class="dnd-columns-2">
            <label class="field">
              <span>Idiomas & Proficiências</span>
              <textarea class="modal-textarea" id="sh-proficiencies" rows="3" placeholder="Armas simples, armaduras leves, Comum, Élfico..."></textarea>
            </label>
            <label class="field">
              <span>Características, Talentos & Traços</span>
              <textarea class="modal-textarea" id="sh-features" rows="3" placeholder="Visão no Escuro, Retomar Fôlego, Ataque Furtivo..."></textarea>
            </label>
          </div>
        </div>

        <!-- SUBABA 2: INVENTÁRIO (MOEDAS + ITENS + DOCUMENTOS GUARDADOS) -->
        <div class="tab-pane ${initialTab === 'inventory' ? 'active' : ''}" data-pane="inventory">
          <div class="dnd-card">
            <div class="dnd-card-title">${getUiIcon('coins', 14)}<span>Moedas</span></div>
            <div class="bag-coins-grid">
              ${[
                ['cp', 'PC (Cobre)'],
                ['sp', 'PP (Prata)'],
                ['ep', 'PE (Electro)'],
                ['gp', 'PO (Ouro)'],
                ['pp', 'PL (Platina)']
              ]
                .map(
                  ([k, lbl]) => `
                <label class="field">
                  <span>${lbl}</span>
                  <input class="modal-input bag-coin-input" data-coin="${k}" type="number" min="0" />
                </label>`
                )
                .join('')}
            </div>
          </div>

          <div class="dnd-card">
            <div class="dnd-card-title dnd-title-spread">
              <span>Equipamentos & Itens</span>
              <span class="mini-badge" id="bag-total-weight">0 kg</span>
            </div>
            <div class="bag-add-row">
              <input class="modal-input" id="bag-item-name" type="text" placeholder="Nome do item (ex.: Corda 15m)" />
              <input class="modal-input" id="bag-item-qty" type="number" min="1" value="1" placeholder="Qtd" />
              <input class="modal-input" id="bag-item-weight" type="number" min="0" step="0.1" placeholder="kg" />
              <button type="button" class="btn btn-primary btn-sm" id="bag-item-add">${getUiIcon('plus', 13)}<span>Adicionar</span></button>
            </div>
            <div id="bag-items-list" class="bag-items-list"></div>
          </div>

          <div class="dnd-card">
            <div class="dnd-card-title">
              <span>Documentos Guardados do Mapa</span>
            </div>
            <div id="bag-docs-grid" class="inventory-grid"></div>
          </div>
        </div>

        <!-- SUBABA 3: DIÁRIO DE CAMPANHA -->
        <div class="tab-pane ${initialTab === 'journal' ? 'active' : ''}" data-pane="journal">
          <div class="macro-add-box">
            <div class="field-grid-2">
              <label class="field">
                <span>Título da Anotação</span>
                <input class="modal-input" id="jr-title" type="text" placeholder="Ex.: Sessão 01 — Pista na Taverna" />
              </label>
              <label class="field">
                <span>Data / Sessão</span>
                <input class="modal-input" id="jr-date" type="text" placeholder="Ex.: Dia 4 • Sessão 2" />
              </label>
            </div>
            <label class="field">
              <span>Anotação</span>
              <textarea class="modal-textarea" id="jr-body" rows="3" placeholder="Registre NPCs, pistas, missões e eventos da campanha..."></textarea>
            </label>
            <button type="button" class="btn btn-primary btn-sm" id="jr-add-btn">${getUiIcon('plus', 13)}<span>Salvar no Diário</span></button>
          </div>
          <div id="jr-list" class="journal-list"></div>
        </div>

        <!-- SUBABA 4: PERFIL, IMAGEM DE CONVERSA & MACROS -->
        <div class="tab-pane ${initialTab === 'profile' ? 'active' : ''}" data-pane="profile">
          <div class="dialogue-portrait-card">
            <div class="dialogue-portrait-box doc-thumb-checkered">
              ${
                dialogueUrl
                  ? `<img src="${dialogueUrl}" alt="" />`
                  : `<span class="thumb-empty">SEM RETRATO</span>`
              }
            </div>
            <div class="dialogue-portrait-info">
              <strong>${getUiIcon('message', 14)}<span>Imagem para Conversa</span></strong>
              <span class="hint-text">
                ${
                  dialogueUrl
                    ? 'Retrato configurado e pronto para o sistema de diálogos.'
                    : 'Nenhuma imagem para conversa cadastrada ainda. O Mestre pode subir no botão Editar Pin.'
                }
              </span>
            </div>
          </div>

          <div class="pin-description-box" id="pl-view-desc"></div>

          ${
            isGM && pin.gmNotes?.trim()
              ? `<div class="gm-secret-box">
                   <strong>Nota Secreta do Mestre</strong>
                   <p id="pl-view-gm-notes"></p>
                 </div>`
              : ''
          }

          <div class="macro-viewer-section">
            <span class="cp-label">Macros / Habilidades</span>
            <div class="macro-roll-list" id="pl-profile-macros"></div>
          </div>
        </div>
      </div>

      <div class="modal-actions modal-actions-spread">
        <div class="modal-actions-group">
          <button class="btn btn-secondary" id="pl-hub-edit">${getUiIcon('edit', 14)}<span>Editar Pin / Sprites</span></button>
          ${
            !isGM
              ? `<button class="btn btn-secondary" id="pl-hub-switch">${getUiIcon('users', 14)}<span>Trocar / Novo</span></button>`
              : ''
          }
        </div>
        <button class="btn btn-primary" id="pl-hub-close">Fechar</button>
      </div>
    </div>
  `;

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  // Controle das 4 subabas
  root.querySelectorAll('.modal-tab').forEach((btn) => {
    btn.onclick = () => {
      const target = btn.dataset.tab;
      root.querySelectorAll('.modal-tab').forEach((b) => b.classList.toggle('active', b === btn));
      root.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('active', p.dataset.pane === target));
    };
  });

  const persistPlayer = (extra = {}) => {
    updatePin(sceneId, pin.id, {
      sheet: pin.sheet,
      bag: pin.bag,
      journal: pin.journal,
      macros: pin.macros,
      ...extra
    });
    if (board) board.requestRender();
  };

  // Cabeçalho
  document.getElementById('pl-hub-name').textContent = pin.name || 'Personagem';
  const syncHeaderClassBadge = () => {
    const cls = pin.sheet.className?.trim() || 'Sem classe';
    document.getElementById('pl-hub-class-badge').textContent = `${cls} • Nv ${pin.sheet.level || 1}`;
  };
  syncHeaderClassBadge();

  // ========================
  // 1. FICHA AUTOMÁTICA 5e
  // ========================
  const shClass = document.getElementById('sh-class');
  const shLevel = document.getElementById('sh-level');
  const shRace = document.getElementById('sh-race');
  const shBg = document.getElementById('sh-bg');
  const shAlign = document.getElementById('sh-align');
  const shXp = document.getElementById('sh-xp');
  const shAc = document.getElementById('sh-ac');
  const shSpeed = document.getElementById('sh-speed');
  const shInsp = document.getElementById('sh-inspiration');
  const shHp = document.getElementById('sh-hp');
  const shMaxHp = document.getElementById('sh-maxhp');
  const shTempHp = document.getElementById('sh-temphp');
  const shHitDice = document.getElementById('sh-hitdice');
  const shProfText = document.getElementById('sh-proficiencies');
  const shFeatures = document.getElementById('sh-features');

  shClass.value = pin.sheet.className || '';
  shLevel.value = pin.sheet.level || 1;
  shRace.value = pin.sheet.race || '';
  shBg.value = pin.sheet.background || '';
  shAlign.value = pin.sheet.alignment || '';
  shXp.value = pin.sheet.xp || 0;
  shAc.value = pin.ac ?? 12;
  shSpeed.value = pin.sheet.speed || '9m';
  shInsp.checked = Boolean(pin.sheet.inspiration);
  shHp.value = pin.hp ?? 20;
  shMaxHp.value = pin.maxHp ?? 20;
  shTempHp.value = pin.sheet.tempHp || 0;
  shHitDice.value = pin.sheet.hitDice || '1d8';
  shProfText.value = pin.sheet.proficiencies || '';
  shFeatures.value = pin.sheet.features || '';

  // Monta os 6 cards de atributos
  const abGrid = document.getElementById('sh-abilities-grid');
  DND_ABILITIES.forEach((ab) => {
    const card = document.createElement('div');
    card.className = 'dnd-ability-card';
    card.innerHTML = `
      <span class="dnd-ab-short">${ab.short}</span>
      <button type="button" class="dnd-ab-mod" id="sh-mod-${ab.key}" title="Rolar teste de ${ab.label}">+0</button>
      <input class="dnd-ab-score" id="sh-score-${ab.key}" type="number" min="1" max="30" />
    `;
    abGrid.appendChild(card);
    const input = card.querySelector(`#sh-score-${ab.key}`);
    input.value = pin.sheet.abilities[ab.key] ?? 10;
    input.oninput = () => {
      pin.sheet.abilities[ab.key] = Math.max(1, Math.min(30, Number(input.value) || 10));
      recalcSheetDom();
      persistPlayer();
    };
    card.querySelector(`#sh-mod-${ab.key}`).onclick = () => {
      rollD20Check(pin.name, ab.label, calcMod(pin.sheet.abilities[ab.key]));
    };
  });

  // Monta as 6 salvaguardas
  const savesList = document.getElementById('sh-saves-list');
  DND_ABILITIES.forEach((ab) => {
    const row = document.createElement('div');
    row.className = 'dnd-check-row';
    row.innerHTML = `
      <button type="button" class="dnd-prof-dot" id="sh-save-prof-${ab.key}" title="Alternar proficiência"></button>
      <button type="button" class="dnd-check-roll" id="sh-save-roll-${ab.key}">
        <span>${ab.label}</span>
        <strong id="sh-save-val-${ab.key}">+0</strong>
      </button>
    `;
    savesList.appendChild(row);
    row.querySelector(`#sh-save-prof-${ab.key}`).onclick = () => {
      pin.sheet.saves[ab.key] = !pin.sheet.saves[ab.key];
      recalcSheetDom();
      persistPlayer();
    };
    row.querySelector(`#sh-save-roll-${ab.key}`).onclick = () => {
      const pb = calcProfBonus(pin.sheet.level);
      const total = calcMod(pin.sheet.abilities[ab.key]) + (pin.sheet.saves[ab.key] ? pb : 0);
      rollD20Check(pin.name, `Resistência (${ab.short})`, total);
    };
  });

  // Monta as 18 perícias oficiais D&D 5e
  const skillsList = document.getElementById('sh-skills-list');
  const abShortMap = Object.fromEntries(DND_ABILITIES.map((a) => [a.key, a.short]));
  DND_SKILLS.forEach((sk) => {
    const row = document.createElement('div');
    row.className = 'dnd-check-row';
    row.innerHTML = `
      <button type="button" class="dnd-prof-dot" id="sh-sk-prof-${sk.key}" title="Clique: Sem proficiência / Proficiente / Especialista (2x)"></button>
      <button type="button" class="dnd-check-roll" id="sh-sk-roll-${sk.key}">
        <span>${sk.label} <em class="dnd-sk-ab">(${abShortMap[sk.ab]})</em></span>
        <strong id="sh-sk-val-${sk.key}">+0</strong>
      </button>
    `;
    skillsList.appendChild(row);
    row.querySelector(`#sh-sk-prof-${sk.key}`).onclick = () => {
      const cur = Number(pin.sheet.skills[sk.key] || 0);
      pin.sheet.skills[sk.key] = (cur + 1) % 3; // 0 -> 1 -> 2 -> 0
      recalcSheetDom();
      persistPlayer();
    };
    row.querySelector(`#sh-sk-roll-${sk.key}`).onclick = () => {
      const pb = calcProfBonus(pin.sheet.level);
      const rank = Number(pin.sheet.skills[sk.key] || 0);
      const total = calcMod(pin.sheet.abilities[sk.ab]) + pb * rank;
      rollD20Check(pin.name, sk.label, total);
    };
  });

  // Testes contra a morte (3 bolinhas cada)
  const renderDeathSaves = () => {
    for (const kind of ['success', 'fail']) {
      const box = document.getElementById(`sh-ds-${kind}`);
      box.innerHTML = '';
      const count = Number(pin.sheet.deathSaves[kind] || 0);
      for (let i = 1; i <= 3; i++) {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = `death-dot ${kind} ${i <= count ? 'filled' : ''}`;
        dot.onclick = () => {
          pin.sheet.deathSaves[kind] = count === i ? i - 1 : i;
          renderDeathSaves();
          persistPlayer();
        };
        box.appendChild(dot);
      }
    }
  };
  renderDeathSaves();

  // Recalcula todos os números automáticos da ficha D&D 5e
  const recalcSheetDom = () => {
    const pb = calcProfBonus(pin.sheet.level);
    document.getElementById('sh-prof-val').textContent = fmtSigned(pb);

    const dexMod = calcMod(pin.sheet.abilities.dex);
    const initTotal = dexMod + (Number(pin.sheet.initMisc) || 0);
    document.getElementById('sh-init-val').textContent = fmtSigned(initTotal);

    DND_ABILITIES.forEach((ab) => {
      const mod = calcMod(pin.sheet.abilities[ab.key]);
      document.getElementById(`sh-mod-${ab.key}`).textContent = fmtSigned(mod);

      const isSaveProf = Boolean(pin.sheet.saves[ab.key]);
      const saveTotal = mod + (isSaveProf ? pb : 0);
      document.getElementById(`sh-save-val-${ab.key}`).textContent = fmtSigned(saveTotal);
      const sDot = document.getElementById(`sh-save-prof-${ab.key}`);
      sDot.classList.toggle('is-prof', isSaveProf);
    });

    let percTotal = 0;
    DND_SKILLS.forEach((sk) => {
      const rank = Number(pin.sheet.skills[sk.key] || 0);
      const total = calcMod(pin.sheet.abilities[sk.ab]) + pb * rank;
      if (sk.key === 'perception') percTotal = total;
      document.getElementById(`sh-sk-val-${sk.key}`).textContent = fmtSigned(total);
      const kDot = document.getElementById(`sh-sk-prof-${sk.key}`);
      kDot.classList.toggle('is-prof', rank === 1);
      kDot.classList.toggle('is-expert', rank === 2);
    });

    document.getElementById('sh-passive-perc').textContent = String(10 + percTotal);
  };
  recalcSheetDom();

  document.getElementById('sh-init-roll').onclick = () => {
    const initTotal = calcMod(pin.sheet.abilities.dex) + (Number(pin.sheet.initMisc) || 0);
    rollD20Check(pin.name, 'Iniciativa', initTotal);
  };

  // Listeners dos campos de texto / números da Ficha
  shClass.oninput = () => { pin.sheet.className = shClass.value; syncHeaderClassBadge(); persistPlayer(); };
  shLevel.oninput = () => {
    pin.sheet.level = Math.max(1, Math.min(20, Number(shLevel.value) || 1));
    syncHeaderClassBadge();
    recalcSheetDom();
    persistPlayer();
  };
  shRace.oninput = () => { pin.sheet.race = shRace.value; persistPlayer(); };
  shBg.oninput = () => { pin.sheet.background = shBg.value; persistPlayer(); };
  shAlign.oninput = () => { pin.sheet.alignment = shAlign.value; persistPlayer(); };
  shXp.oninput = () => { pin.sheet.xp = Math.max(0, Number(shXp.value) || 0); persistPlayer(); };
  shSpeed.oninput = () => { pin.sheet.speed = shSpeed.value; persistPlayer(); };
  shInsp.onchange = () => { pin.sheet.inspiration = shInsp.checked; persistPlayer(); };
  shTempHp.oninput = () => { pin.sheet.tempHp = Math.max(0, Number(shTempHp.value) || 0); persistPlayer(); };
  shHitDice.oninput = () => { pin.sheet.hitDice = shHitDice.value; persistPlayer(); };
  shProfText.oninput = () => { pin.sheet.proficiencies = shProfText.value; persistPlayer(); };
  shFeatures.oninput = () => { pin.sheet.features = shFeatures.value; persistPlayer(); };

    const emitSheetStats = () => {
    window.dispatchEvent(
      new CustomEvent('vtt:pin-stats-changed', {
        detail: {
          sceneId,
          pinId: pin.id,
          hp: pin.hp,
          maxHp: pin.maxHp,
          ac: pin.ac
        }
      })
    );
  };

  shAc.oninput = () => {
    const ac = Math.max(0, Number(shAc.value) || 10);
    pin.ac = ac;
    persistPlayer({ ac });
    emitSheetStats();
  };
  shHp.oninput = () => {
    const maxHp = Math.max(1, Number(pin.maxHp) || 1);
    const hp = Math.max(0, Math.min(maxHp, Number(shHp.value) || 0));
    pin.hp = hp;
    persistPlayer({ hp });
    emitSheetStats();
  };
  shMaxHp.oninput = () => {
    const maxHp = Math.max(1, Number(shMaxHp.value) || 1);
    pin.maxHp = maxHp;
    if (pin.hp > maxHp) {
      pin.hp = maxHp;
      shHp.value = maxHp;
    }
    persistPlayer({ maxHp, hp: pin.hp });
    emitSheetStats();
  };

  // Lista de Ataques / Macros (sincronizada entre Ficha e Perfil)
  const renderAttackMacros = () => {
    for (const boxId of ['sh-attacks-list', 'pl-profile-macros']) {
      const box = document.getElementById(boxId);
      if (!box) continue;
      box.innerHTML = '';
      if (!pin.macros.length) {
        box.innerHTML = `<p class="hint-text">Nenhum ataque ou macro cadastrado.</p>`;
        continue;
      }
      pin.macros.forEach((m, idx) => {
        const row = document.createElement('div');
        row.className = 'macro-roll-wrap';
        row.innerHTML = `
          <button type="button" class="macro-roll-btn">
            <strong>${getUiIcon('d20', 14)}<span></span></strong>
            <span class="macro-formula-lbl"></span>
          </button>
          ${boxId === 'sh-attacks-list' ? `<button type="button" class="mini-btn" title="Remover ataque">${getUiIcon('close', 12)}</button>` : ''}
        `;
        row.querySelector('.macro-roll-btn strong span').textContent = m.name;
        row.querySelector('.macro-formula-lbl').textContent = [m.formula, m.damage].filter(Boolean).join(' • ');
        row.querySelector('.macro-roll-btn').onclick = () => triggerMacroRoll(pin.name, m);
        const del = row.querySelector('.mini-btn');
        if (del) {
          del.onclick = () => {
            pin.macros.splice(idx, 1);
            renderAttackMacros();
            persistPlayer();
          };
        }
        box.appendChild(row);
      });
    }
  };
  renderAttackMacros();

  document.getElementById('sh-atk-add').onclick = () => {
    const name = document.getElementById('sh-atk-name').value.trim();
    const formula = document.getElementById('sh-atk-form').value.trim();
    const damage = document.getElementById('sh-atk-dmg').value.trim();
    if (!name) {
      showToast('Informe o nome do ataque ou magia.', 'error');
      return;
    }
    pin.macros.push({ id: `mac_${Date.now()}`, name, formula, damage });
    document.getElementById('sh-atk-name').value = '';
    document.getElementById('sh-atk-form').value = '';
    document.getElementById('sh-atk-dmg').value = '';
    renderAttackMacros();
    persistPlayer();
  };

  // ========================
  // 2. INVENTÁRIO DO PERSONAGEM
  // ========================
  root.querySelectorAll('.bag-coin-input').forEach((inp) => {
    const k = inp.dataset.coin;
    inp.value = pin.bag.coins[k] ?? 0;
    inp.oninput = () => {
      pin.bag.coins[k] = Math.max(0, Number(inp.value) || 0);
      persistPlayer();
    };
  });

  const bagListEl = document.getElementById('bag-items-list');
  const bagWeightEl = document.getElementById('bag-total-weight');

  const renderBagItems = () => {
    bagListEl.innerHTML = '';
    let totalWeight = 0;
    if (!pin.bag.items.length) {
      bagListEl.innerHTML = `<p class="hint-text">Mochila vazia. Adicione equipamentos acima.</p>`;
    } else {
      pin.bag.items.forEach((it, idx) => {
        const qty = Math.max(1, Number(it.qty) || 1);
        const w = Math.max(0, Number(it.weight) || 0);
        totalWeight += qty * w;

        const row = document.createElement('div');
        row.className = 'scene-item';
        row.innerHTML = `
          <div class="macro-row-info">
            <strong></strong>
            <span class="hint-text"></span>
          </div>
          <div class="scene-item-actions">
            <button type="button" class="mini-btn bag-dec" title="Diminuir">${getUiIcon('minus', 12)}</button>
            <span class="bag-qty-pill">${qty}</span>
            <button type="button" class="mini-btn bag-inc" title="Aumentar">${getUiIcon('plus', 12)}</button>
            <button type="button" class="mini-btn bag-del" title="Remover">${getUiIcon('trash', 12)}</button>
          </div>
        `;
        row.querySelector('strong').textContent = it.name;
        row.querySelector('.hint-text').textContent = w > 0 ? `${(qty * w).toFixed(1).replace('.', ',')} kg (${w} kg/un)` : 'Sem peso informado';
        row.querySelector('.bag-dec').onclick = () => {
          it.qty = Math.max(1, qty - 1);
          renderBagItems();
          persistPlayer();
        };
        row.querySelector('.bag-inc').onclick = () => {
          it.qty = qty + 1;
          renderBagItems();
          persistPlayer();
        };
        row.querySelector('.bag-del').onclick = () => {
          pin.bag.items.splice(idx, 1);
          renderBagItems();
          persistPlayer();
        };
        bagListEl.appendChild(row);
      });
    }
    bagWeightEl.textContent = `${totalWeight.toFixed(1).replace('.', ',')} kg`;
  };
  renderBagItems();

  document.getElementById('bag-item-add').onclick = () => {
    const name = document.getElementById('bag-item-name').value.trim();
    const qty = Math.max(1, Number(document.getElementById('bag-item-qty').value) || 1);
    const weight = Math.max(0, Number(document.getElementById('bag-item-weight').value) || 0);
    if (!name) {
      showToast('Digite o nome do item.', 'error');
      return;
    }
    pin.bag.items.push({ id: `item_${Date.now()}`, name, qty, weight });
    document.getElementById('bag-item-name').value = '';
    document.getElementById('bag-item-qty').value = '1';
    document.getElementById('bag-item-weight').value = '';
    renderBagItems();
    persistPlayer();
  };

  // Documentos guardados no mapa
  const bagDocsGrid = document.getElementById('bag-docs-grid');
  const savedDocs = Array.isArray(state.inventory) ? state.inventory : [];
  if (!savedDocs.length) {
    bagDocsGrid.innerHTML = `<p class="hint-text">Nenhum documento guardado no mapa ainda.</p>`;
  } else {
    savedDocs.forEach((doc) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'inventory-card';
      const thumb = docThumbs.get(doc.id);
      card.innerHTML = `
        <div class="inventory-thumb doc-thumb-checkered" style="border-color:${doc.color || '#d4a64f'}">
          ${thumb ? `<img src="${thumb}" alt="" />` : `<span class="pin-avatar-svg" style="color:${doc.color || '#d4a64f'}">${getIconMarkup(doc.iconId || 'scroll', 26)}</span>`}
        </div>
        <div class="inventory-info">
          <strong></strong>
          <span class="hint-text"></span>
        </div>
      `;
      card.querySelector('strong').textContent = doc.name || 'Documento';
      const snippet = (doc.description || '').trim();
      card.querySelector('.hint-text').textContent = snippet ? snippet.slice(0, 64) + (snippet.length > 64 ? '…' : '') : 'Abrir documento';
      card.onclick = () => {
        close();
        openDocumentViewer({ pin: doc, board, fromInventory: true });
      };
      bagDocsGrid.appendChild(card);
    });
  }

  // ========================
  // 3. DIÁRIO DE CAMPANHA
  // ========================
  const jrListEl = document.getElementById('jr-list');
  const renderJournal = () => {
    jrListEl.innerHTML = '';
    if (!pin.journal.length) {
      jrListEl.innerHTML = `<p class="hint-text">Nenhuma anotação no diário ainda.</p>`;
      return;
    }
    pin.journal.forEach((entry, idx) => {
      const card = document.createElement('div');
      card.className = 'journal-entry-card';
      card.innerHTML = `
        <div class="journal-entry-head">
          <div>
            <strong></strong>
            <span class="mini-badge"></span>
          </div>
          <button type="button" class="mini-btn jr-del-btn" title="Excluir anotação">${getUiIcon('trash', 13)}</button>
        </div>
        <p class="journal-entry-body"></p>
      `;
      card.querySelector('strong').textContent = entry.title || 'Anotação';
      const dateBadge = card.querySelector('.mini-badge');
      if (entry.date?.trim()) {
        dateBadge.textContent = entry.date;
      } else {
        dateBadge.style.display = 'none';
      }
      card.querySelector('.journal-entry-body').textContent = entry.body || '';
      card.querySelector('.jr-del-btn').onclick = () => {
        pin.journal.splice(idx, 1);
        renderJournal();
        persistPlayer();
      };
      jrListEl.appendChild(card);
    });
  };
  renderJournal();

  document.getElementById('jr-add-btn').onclick = () => {
    const title = document.getElementById('jr-title').value.trim();
    const date = document.getElementById('jr-date').value.trim();
    const body = document.getElementById('jr-body').value.trim();
    if (!title && !body) {
      showToast('Escreva um título ou anotação para salvar no diário.', 'error');
      return;
    }
    pin.journal.unshift({
      id: `jr_${Date.now()}`,
      title: title || 'Anotação de Campanha',
      date: date || new Date().toLocaleDateString('pt-BR'),
      body
    });
    document.getElementById('jr-title').value = '';
    document.getElementById('jr-date').value = '';
    document.getElementById('jr-body').value = '';
    renderJournal();
    persistPlayer();
    showToast('Anotação salva no diário.');
  };

  // ========================
  // 4. PERFIL
  // ========================
  const descEl = document.getElementById('pl-view-desc');
  if (pin.description?.trim()) {
    descEl.textContent = pin.description;
  } else {
    descEl.textContent = 'Sem descrição cadastrada.';
    descEl.classList.add('empty');
  }
  const gmNotesEl = document.getElementById('pl-view-gm-notes');
  if (gmNotesEl) gmNotesEl.textContent = pin.gmNotes;

    // Posiciona o pop-up no lado oposto ao pin para nunca tampá-lo no mapa
  const positionPopup = () => {
    const isSmall = window.innerWidth <= 640;
    const popW = root.offsetWidth || Math.min(isSmall ? 350 : 410, window.innerWidth - 20);
    let initLeft = window.innerWidth - popW - 14;
    let initTop = 68;

    if (!isSmall && board && typeof board.worldToScreen === 'function') {
      const pinScreen = board.worldToScreen(pin.x, pin.y);
      if (pinScreen.x > window.innerWidth * 0.5) {
        const sidebarEl = document.getElementById('sidebar');
        const sidebarW = isGM && sidebarEl && sidebarEl.offsetWidth > 0 && !sidebarEl.classList.contains('collapsed')
          ? sidebarEl.offsetWidth
          : 0;
        initLeft = sidebarW + 14;
      }
    } else if (isSmall) {
      initLeft = Math.round((window.innerWidth - popW) / 2);
      initTop = Math.max(64, Math.round(window.innerHeight * 0.34));
    }

    root.style.left = `${Math.max(8, Math.min(window.innerWidth - popW - 8, Math.round(initLeft)))}px`;
    root.style.top = `${Math.max(60, Math.min(window.innerHeight - 80, Math.round(initTop)))}px`;
  };
  positionPopup();

  // Arraste fluido da janela pelo cabeçalho (PC e toque no tablet/celular)
  const dragHandle = document.getElementById('pl-hub-drag-handle');
  let dragging = false;
  let dragOffX = 0;
  let dragOffY = 0;

  const onDragStart = (e) => {
    if (e.target.closest('button')) return;
    dragging = true;
    const rect = root.getBoundingClientRect();
    dragOffX = e.clientX - rect.left;
    dragOffY = e.clientY - rect.top;
    dragHandle.setPointerCapture?.(e.pointerId);
  };

  const onDragMove = (e) => {
    if (!dragging) return;
    const maxL = Math.max(8, window.innerWidth - root.offsetWidth - 8);
    const maxT = Math.max(60, window.innerHeight - 64);
    root.style.left = `${Math.max(8, Math.min(maxL, Math.round(e.clientX - dragOffX)))}px`;
    root.style.top = `${Math.max(60, Math.min(maxT, Math.round(e.clientY - dragOffY)))}px`;
  };

  const onDragEnd = (e) => {
    if (!dragging) return;
    dragging = false;
    dragHandle.releasePointerCapture?.(e.pointerId);
  };

  const clampOnResize = () => {
    const maxL = Math.max(8, window.innerWidth - root.offsetWidth - 8);
    const maxT = Math.max(60, window.innerHeight - 64);
    const curL = parseFloat(root.style.left) || 14;
    const curT = parseFloat(root.style.top) || 68;
    root.style.left = `${Math.max(8, Math.min(maxL, Math.round(curL)))}px`;
    root.style.top = `${Math.max(60, Math.min(maxT, Math.round(curT)))}px`;
  };

  dragHandle.addEventListener('pointerdown', onDragStart);
  dragHandle.addEventListener('pointermove', onDragMove);
  dragHandle.addEventListener('pointerup', onDragEnd);
  dragHandle.addEventListener('pointercancel', onDragEnd);
    const onExternalStatsSync = () => {
    const live = getSceneById(sceneId)?.pins?.find((p) => p.id === pin.id);
    if (!live) return;
    pin.hp = live.hp;
    pin.maxHp = live.maxHp;
    pin.ac = live.ac;
    if (document.activeElement !== shHp) shHp.value = live.hp ?? 20;
    if (document.activeElement !== shMaxHp) shMaxHp.value = live.maxHp ?? 20;
    if (document.activeElement !== shAc) shAc.value = live.ac ?? 12;
  };

  window.addEventListener('resize', clampOnResize);
  window.addEventListener('vtt:remote-sync', onExternalStatsSync);
  window.addEventListener('vtt:pin-stats-changed', onExternalStatsSync);

  const minBtn = document.getElementById('pl-hub-minimize');
  minBtn.onclick = () => {
    const minimized = root.classList.toggle('minimized');
    minBtn.innerHTML = getUiIcon(minimized ? 'plus' : 'minus', 14);
    minBtn.title = minimized ? 'Expandir janela' : 'Minimizar janela';
    clampOnResize();
  };

    const close = () => {
    window.removeEventListener('resize', clampOnResize);
    window.removeEventListener('vtt:remote-sync', onExternalStatsSync);
    window.removeEventListener('vtt:pin-stats-changed', onExternalStatsSync);
    tempUrls.forEach((u) => URL.revokeObjectURL(u));
    root.classList.add('hidden');
    root.classList.remove('minimized');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
    if (activePlayerHubCleanup === close) activePlayerHubCleanup = null;
  };
  activePlayerHubCleanup = close;

  document.getElementById('pl-hub-close').onclick = close;
  document.getElementById('pl-hub-close-top').onclick = close;

    const editBtn = document.getElementById('pl-hub-edit');
  if (editBtn) {
    editBtn.onclick = () => {
      close();
      openPlayerEditor({ mode: 'edit', sceneId, pin, board });
    };
  }

  const switchBtn = document.getElementById('pl-hub-switch');
  if (switchBtn) {
    switchBtn.onclick = () => {
      close();
      openPlayerJoinModal({ sceneId, board });
    };
  }
}

/**
 * Editor de Criação/Edição do Pin Personagem (Jogador).
 * Igual ao Pin NPC/Inimigo + opção extra de "Imagem para Conversa".
 */
export async function openPlayerEditor({ mode = 'create', sceneId, pin = null, position = null, board }) {
  const root = document.getElementById('modal-root');
  const isEdit = mode === 'edit' && Boolean(pin);
  const isGM = state.role === 'gm';

  let draftIconId = isEdit ? pin.iconId || getDefaultIconForPin(pin) : 'star';
  let draftDialogueId = isEdit ? pin.dialogueImageId || null : null;
  const draftSprites = {
    front: isEdit ? pin.sprites?.front || null : null,
    back: isEdit ? pin.sprites?.back || null : null,
    left: isEdit ? pin.sprites?.left || null : null,
    right: isEdit ? pin.sprites?.right || null : null
  };
  const draftMacros = isEdit && Array.isArray(pin.macros)
    ? pin.macros.map((m) => ({ ...m }))
    : [];

  const tempUrls = [];
  let dialogueUrl = await getMediaPreviewUrl(draftDialogueId);
  if (dialogueUrl) tempUrls.push(dialogueUrl);

  const previewUrls = {
    front: await getMediaPreviewUrl(draftSprites.front),
    back: await getMediaPreviewUrl(draftSprites.back),
    left: await getMediaPreviewUrl(draftSprites.left),
    right: await getMediaPreviewUrl(draftSprites.right)
  };
  Object.values(previewUrls).forEach((u) => u && tempUrls.push(u));

  const sizeOptions = Object.entries(DND_SIZES)
    .map(([key, spec]) => `<option value="${key}">${spec.label}</option>`)
    .join('');

  root.innerHTML = `
    <div class="modal-card modal-card-wide">
      <h3>${isEdit ? 'Editar Personagem (Jogador)' : 'Novo Personagem (Jogador)'}</h3>

      <div class="modal-tabs" role="tablist">
        <button type="button" class="modal-tab active" data-tab="general">Geral & Sprites</button>
        <button type="button" class="modal-tab" data-tab="stats">Vida & CA</button>
        <button type="button" class="modal-tab" data-tab="macros">Macros</button>
      </div>

      <div class="modal-scroll-body">
        <!-- SUBABA 1: Geral, Imagem para Conversa & 4 Sprites -->
        <div class="tab-pane active" data-pane="general">
          <div class="field-grid-2">
            <label class="field">
              <span>Nome do Personagem</span>
              <input class="modal-input" id="pl-ed-name" type="text" placeholder="Ex.: Lyra / Kaelen" />
            </label>
            <label class="field">
              <span>Tamanho (D&D 5e)</span>
              <select id="pl-ed-size" class="modal-select">${sizeOptions}</select>
            </label>
          </div>

          <label class="field field-inline">
            <span>Cor do Pin</span>
            <input type="color" id="pl-ed-color" />
          </label>

          <!-- OPÇÃO EXTRA: IMAGEM PARA CONVERSA -->
          <div class="media-upload-card">
            <div class="media-thumb doc-thumb-checkered" id="pl-ed-dialogue-prev"></div>
            <div class="media-upload-info">
              <strong>Imagem para Conversa (PNG / WebP)</strong>
              <span class="hint-text" id="pl-ed-dialogue-status"></span>
              <div class="btn-row">
                <button type="button" class="btn btn-primary btn-sm" id="btn-upload-pl-dialogue">Escolher Retrato</button>
                <button type="button" class="btn btn-danger-ghost btn-sm" id="btn-clear-pl-dialogue">Remover</button>
                <input type="file" id="input-upload-pl-dialogue" accept="image/png,image/webp,image/jpeg,image/*" hidden />
              </div>
            </div>
          </div>

          <div class="field">
            <span>Ícone Exclusivo (usado quando não houver sprites)</span>
            <div id="pl-ed-icon-picker"></div>
          </div>

                    <label class="field">
            <span>Descrição</span>
            <textarea class="modal-textarea" id="pl-ed-desc" rows="2" placeholder="Aparência, história breve..."></textarea>
          </label>

          ${
            isGM
              ? `<label class="field">
                   <span>Nota para o Mestre (oculta dos jogadores)</span>
                   <textarea class="modal-textarea" id="pl-ed-notes" rows="2" placeholder="Ganchos de campanha, segredos..."></textarea>
                 </label>`
              : ''
          }

          <div class="field">
            <span>Imagens Direcionais (alternam conforme o movimento)</span>
            <div class="sprite-grid-4">
              ${[
                ['front', 'Frente'],
                ['back', 'Costas'],
                ['left', 'Esquerda'],
                ['right', 'Direita']
              ]
                .map(
                  ([dir, label]) => `
                <div class="sprite-slot" data-dir="${dir}">
                  <div class="sprite-preview" id="pl-sp-prev-${dir}"></div>
                  <span class="sprite-label">${label}</span>
                  <div class="sprite-actions">
                    <button type="button" class="btn btn-primary btn-sm pl-sp-up" data-dir="${dir}">Subir</button>
                    <button type="button" class="btn btn-danger-ghost btn-sm pl-sp-clr" data-dir="${dir}">${getUiIcon('close', 12)}</button>
                  </div>
                </div>`
                )
                .join('')}
            </div>
            <input type="file" id="pl-sprite-file" accept="image/*" hidden />
          </div>
        </div>

        <!-- SUBABA 2: Vida & CA -->
        <div class="tab-pane" data-pane="stats">
          <div class="field-grid-2">
            <label class="field">
              <span>Vida Atual (HP)</span>
              <input class="modal-input" id="pl-ed-hp" type="number" min="0" max="9999" />
            </label>
            <label class="field">
              <span>Vida Máxima</span>
              <input class="modal-input" id="pl-ed-maxhp" type="number" min="1" max="9999" />
            </label>
          </div>
          <label class="field">
            <span>Classe de Armadura (CA)</span>
            <input class="modal-input" id="pl-ed-ac" type="number" min="0" max="99" />
          </label>
          <p class="hint-text">Atributos, perícias, moedas, equipamentos e diário ficam acessíveis dentro da Ficha 5e ao abrir o pin do personagem.</p>
        </div>

        <!-- SUBABA 3: Macros -->
        <div class="tab-pane" data-pane="macros">
          <div class="macro-add-box">
            <label class="field">
              <span>Nome da Habilidade / Ataque</span>
              <input class="modal-input" id="pl-mac-name" type="text" placeholder="Ex.: Arco Longo" />
            </label>
            <div class="field-grid-2">
              <label class="field">
                <span>Rolagem (dados)</span>
                <input class="modal-input" id="pl-mac-form" type="text" placeholder="Ex.: 1d20+6" />
              </label>
              <label class="field">
                <span>Dano / Efeito (opcional)</span>
                <input class="modal-input" id="pl-mac-dmg" type="text" placeholder="Ex.: 1d8+4" />
              </label>
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="pl-btn-add-mac">${getUiIcon('plus', 13)}<span>Adicionar Macro</span></button>
          </div>
          <div id="pl-macro-list" class="macro-editor-list"></div>
        </div>
      </div>

            <div class="modal-actions modal-actions-spread">
        <div>${isEdit && isGM ? `<button class="btn btn-danger-ghost" id="pl-ed-delete">Excluir</button>` : ''}</div>
        <div class="modal-actions-group">
          <button class="btn btn-secondary" id="pl-ed-cancel">Cancelar</button>
          <button class="btn btn-primary" id="pl-ed-save">${isEdit ? 'Salvar Alterações' : 'Criar Jogador'}</button>
        </div>
      </div>
    </div>
  `;

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  root.querySelectorAll('.modal-tab').forEach((tabBtn) => {
    tabBtn.onclick = () => {
      const target = tabBtn.dataset.tab;
      root.querySelectorAll('.modal-tab').forEach((b) => b.classList.toggle('active', b === tabBtn));
      root.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('active', p.dataset.pane === target));
    };
  });

  const nameInput = document.getElementById('pl-ed-name');
  const sizeSelect = document.getElementById('pl-ed-size');
  const colorInput = document.getElementById('pl-ed-color');
  const descInput = document.getElementById('pl-ed-desc');
  const notesInput = document.getElementById('pl-ed-notes');
  const hpInput = document.getElementById('pl-ed-hp');
  const maxHpInput = document.getElementById('pl-ed-maxhp');
  const acInput = document.getElementById('pl-ed-ac');

  nameInput.value = isEdit ? pin.name : `Jogador ${(getSceneById(sceneId)?.pins?.length || 0) + 1}`;
  sizeSelect.value = isEdit ? pin.sizeKey || 'medium' : 'medium';
  colorInput.value = isEdit ? pin.color || '#2563eb' : '#2563eb';
  attachColorPicker(colorInput);
  renderIconPicker(document.getElementById('pl-ed-icon-picker'), {
    selectedId: draftIconId,
    defaultCategory: 'npc',
    onChange: (id) => (draftIconId = id)
  });

  if (descInput) descInput.value = isEdit ? pin.description || '' : '';
  if (notesInput) notesInput.value = isEdit ? pin.gmNotes || '' : '';
  hpInput.value = isEdit ? pin.hp ?? 20 : 20;
  maxHpInput.value = isEdit ? pin.maxHp ?? 20 : 20;
  acInput.value = isEdit ? pin.ac ?? 14 : 14;

  // Preview da Imagem para Conversa
  const diagPrev = document.getElementById('pl-ed-dialogue-prev');
  const diagStatus = document.getElementById('pl-ed-dialogue-status');
  const renderDialoguePrev = () => {
    diagPrev.innerHTML = dialogueUrl ? `<img src="${dialogueUrl}" alt="" />` : `<span class="thumb-empty">RETRATO</span>`;
    diagStatus.textContent = dialogueUrl
      ? 'Retrato salvo (transparência .png preservada).'
      : 'Usado nas caixas de conversa e no perfil do personagem.';
  };
  renderDialoguePrev();

  const diagInput = document.getElementById('input-upload-pl-dialogue');
  document.getElementById('btn-upload-pl-dialogue').onclick = () => diagInput.click();
  diagInput.onchange = async (e) => {
    const file = e.target.files?.[0];
    diagInput.value = '';
    if (!file) return;
    try {
      const media = await processDialogueImage(file);
      await saveMediaRecord(media);
      draftDialogueId = media.id;
      dialogueUrl = URL.createObjectURL(media.blob);
      tempUrls.push(dialogueUrl);
      renderDialoguePrev();
      showToast(`Imagem para conversa salva (${formatBytes(media.compressedSize)}).`);
    } catch {
      showToast('Erro ao processar imagem para conversa.', 'error');
    }
  };
  document.getElementById('btn-clear-pl-dialogue').onclick = () => {
    draftDialogueId = null;
    dialogueUrl = null;
    renderDialoguePrev();
  };

  // Preview dos 4 sprites
  const renderSprites = () => {
    for (const dir of ['front', 'back', 'left', 'right']) {
      const box = document.getElementById(`pl-sp-prev-${dir}`);
      if (!box) continue;
      box.innerHTML = previewUrls[dir]
        ? `<img src="${previewUrls[dir]}" alt="" />`
        : `<span class="thumb-empty">${dir.toUpperCase()}</span>`;
    }
  };
  renderSprites();

  const spFile = document.getElementById('pl-sprite-file');
  let pendingDir = 'front';
  root.querySelectorAll('.pl-sp-up').forEach((btn) => {
    btn.onclick = () => { pendingDir = btn.dataset.dir; spFile.click(); };
  });
  root.querySelectorAll('.pl-sp-clr').forEach((btn) => {
    btn.onclick = () => {
      draftSprites[btn.dataset.dir] = null;
      previewUrls[btn.dataset.dir] = null;
      renderSprites();
    };
  });

  spFile.onchange = async (e) => {
    const file = e.target.files?.[0];
    spFile.value = '';
    if (!file) return;
    try {
      const media = await compressImage(file, { maxSide: 512, quality: 0.88 });
      await saveMediaRecord(media);
      draftSprites[pendingDir] = media.id;
      const url = URL.createObjectURL(media.blob);
      previewUrls[pendingDir] = url;
      tempUrls.push(url);
      renderSprites();
      showToast(`Sprite (${pendingDir}) salvo (${formatBytes(media.compressedSize)}).`);
    } catch {
      showToast('Erro ao processar sprite.', 'error');
    }
  };

  // Lista de Macros
  const macListEl = document.getElementById('pl-macro-list');
  const renderMacros = () => {
    macListEl.innerHTML = '';
    if (!draftMacros.length) {
      macListEl.innerHTML = `<p class="hint-text">Nenhuma macro cadastrada.</p>`;
      return;
    }
    draftMacros.forEach((m, idx) => {
      const row = document.createElement('div');
      row.className = 'scene-item';
      row.innerHTML = `
        <div class="macro-row-info">
          <strong></strong>
          <span class="hint-text"></span>
        </div>
        <div class="scene-item-actions">
          <button type="button" class="mini-btn pl-mac-test" title="Testar">${getUiIcon('d20', 13)}</button>
          <button type="button" class="mini-btn pl-mac-del" title="Remover">${getUiIcon('close', 12)}</button>
        </div>
      `;
      row.querySelector('strong').textContent = m.name;
      row.querySelector('.hint-text').textContent = [m.formula, m.damage].filter(Boolean).join(' • ');
      row.querySelector('.pl-mac-test').onclick = () => triggerMacroRoll(nameInput.value || 'Jogador', m);
      row.querySelector('.pl-mac-del').onclick = () => {
        draftMacros.splice(idx, 1);
        renderMacros();
      };
      macListEl.appendChild(row);
    });
  };
  renderMacros();

  document.getElementById('pl-btn-add-mac').onclick = () => {
    const mName = document.getElementById('pl-mac-name').value.trim();
    const mForm = document.getElementById('pl-mac-form').value.trim();
    const mDmg = document.getElementById('pl-mac-dmg').value.trim();
    if (!mName) {
      showToast('Dê um nome para a macro.', 'error');
      return;
    }
    draftMacros.push({ id: `mac_${Date.now()}`, name: mName, formula: mForm, damage: mDmg });
    document.getElementById('pl-mac-name').value = '';
    document.getElementById('pl-mac-form').value = '';
    document.getElementById('pl-mac-dmg').value = '';
    renderMacros();
  };

  const close = () => {
    tempUrls.forEach((u) => URL.revokeObjectURL(u));
    root.classList.add('hidden');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
  };

  document.getElementById('pl-ed-cancel').onclick = close;

  const delBtn = document.getElementById('pl-ed-delete');
  if (delBtn) {
    delBtn.onclick = async () => {
      close();
      const ok = await showModalConfirm({
        title: 'Excluir Personagem',
        message: `Remover "${pin.name}" (incluindo ficha, mochila e diário) deste mapa?`,
        confirmText: 'Excluir'
      });
      if (ok) {
        removePin(sceneId, pin.id);
        board.requestRender();
        showToast(`"${pin.name}" removido.`);
      }
    };
  }

    document.getElementById('pl-ed-save').onclick = () => {
    const maxHp = Math.max(1, Number(maxHpInput.value) || 20);
    const hp = Math.max(0, Math.min(maxHp, Number(hpInput.value) || 0));
    const payload = {
      name: nameInput.value.trim() || 'Personagem',
      roleTag: 'player',
      sizeKey: sizeSelect.value,
      color: colorInput.value,
      description: descInput ? descInput.value.trim() : '',
      gmNotes: notesInput ? notesInput.value.trim() : (isEdit ? pin.gmNotes || '' : ''),
      iconId: draftIconId,
      dialogueImageId: draftDialogueId,
      sprites: { ...draftSprites },
      hp,
      maxHp,
      ac: Math.max(0, Number(acInput.value) || 12),
      macros: draftMacros.map((m) => ({ ...m })),
      hidden: false
    };

    let savedPin = pin;
    if (isEdit) {
      updatePin(sceneId, pin.id, payload);
      showToast(`Personagem "${payload.name}" atualizado.`);
    } else {
      const sc = getSceneById(sceneId);
      const jitterX = (Math.random() - 0.5) * 90;
      const jitterY = (Math.random() - 0.5) * 90;
      const spawnX = position?.x ?? Math.max(40, Math.min((sc?.width || 800) - 40, (sc?.width || 800) / 2 + jitterX));
      const spawnY = position?.y ?? Math.max(40, Math.min((sc?.height || 600) - 40, (sc?.height || 600) / 2 + jitterY));

      const created = addPlayerPin(sceneId, {
        ...payload,
        x: spawnX,
        y: spawnY,
        sheet: createDefaultDnd5eSheet()
      });
      savedPin = created;
      if (created) {
        if (isGM) setSelectedPin(created.id);
        else setActivePlayerPin(created.id);
      }
      showToast(`Personagem "${payload.name}" criado com Ficha 5e!`);
    }

    const mediaIds = [
      draftDialogueId,
      ...Object.values(draftSprites)
    ].filter(Boolean);
    window.dispatchEvent(new CustomEvent('vtt:player-pin-saved', { detail: { sceneId, pin: savedPin, mediaIds } }));

    close();
    board.requestRender();

    // Ao criar pelo lado do Jogador, já abre a Ficha 5e para preenchimento
    if (!isGM && !isEdit && savedPin) {
      openPlayerHub({ pin: savedPin, sceneId, board, initialTab: 'sheet' });
    }
  };

    nameInput.focus();
  nameInput.select();
}

/**
 * Modal de boas-vindas / escolha do Jogador (abre ao entrar na sala ou pelo botão da barra superior).
 */
export async function openPlayerJoinModal({ sceneId, board }) {
  const root = document.getElementById('modal-root');
  const scene = getSceneById(sceneId);
  if (!root || !scene) return;

  const existingPlayers = (scene.pins || []).filter(
    (p) => p.type === 'player' || (p.type === 'npc' && p.roleTag === 'player')
  );
  const tempUrls = [];
  const thumbs = new Map();

  for (const p of existingPlayers) {
    const imgId = p.dialogueImageId || p.sprites?.front || p.sprites?.right || p.sprites?.left || p.sprites?.back;
    if (imgId) {
      const u = await getMediaPreviewUrl(imgId);
      if (u) {
        thumbs.set(p.id, u);
        tempUrls.push(u);
      }
    }
  }

  root.innerHTML = `
    <div class="modal-card modal-card-wide">
      <div class="pin-viewer-header">
        <div class="pin-avatar doc-avatar">
          <span class="pin-avatar-svg" style="color:var(--accent-bright)">${getUiIcon('user', 26)}</span>
        </div>
        <div class="pin-viewer-title">
          <h3>Seu Personagem na Mesa</h3>
          <div class="pin-badges">
            <span class="mini-badge">Ficha D&D 5e • Inventário • Diário</span>
          </div>
        </div>
      </div>

      <div class="modal-scroll-body">
        <div class="mp-card">
          <div class="dnd-card-title">${getUiIcon('plus', 14)}<span>Criar Novo Personagem</span></div>
          <p class="hint-text">Crie seu próprio Pin no mapa com sprites direcionais, retrato de conversa, Ficha 5e automática, mochila e diário de campanha.</p>
          <button type="button" class="btn btn-primary" id="pl-join-create">${getUiIcon('plus', 14)}<span>Criar Novo Personagem</span></button>
        </div>

        ${
          existingPlayers.length
            ? `<div class="mp-card">
                 <div class="dnd-card-title">${getUiIcon('users', 14)}<span>Ou assumir um Personagem já no mapa</span></div>
                 <div id="pl-join-list" class="bag-items-list"></div>
               </div>`
            : ''
        }
      </div>

      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" id="pl-join-close">Ver Mapa Primeiro</button>
      </div>
    </div>
  `;

  const close = () => {
    tempUrls.forEach((u) => URL.revokeObjectURL(u));
    root.classList.add('hidden');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
  };

  const listEl = document.getElementById('pl-join-list');
  if (listEl) {
    existingPlayers.forEach((p) => {
      const row = document.createElement('div');
      row.className = 'scene-item';
      const url = thumbs.get(p.id);
      row.innerHTML = `
        <div style="display:flex;align-items:center;gap:10px;min-width:0;">
          <div class="pin-avatar" style="width:36px;height:36px;border-color:${p.color || '#2563eb'};">
            ${url ? `<img src="${url}" alt="" />` : `<span class="pin-avatar-svg" style="color:${p.color || '#2563eb'}">${getIconMarkup(p.iconId || getDefaultIconForPin(p), 18)}</span>`}
          </div>
          <div class="macro-row-info">
            <strong></strong>
            <span class="hint-text"></span>
          </div>
        </div>
        <button type="button" class="btn btn-primary btn-sm pl-claim-btn">Assumir</button>
      `;
      row.querySelector('strong').textContent = p.name || 'Personagem';
      const cls = p.sheet?.className?.trim() ? `${p.sheet.className} • Nv ${p.sheet.level || 1}` : 'Personagem Jogador';
      row.querySelector('.hint-text').textContent = cls;
      row.querySelector('.pl-claim-btn').onclick = () => {
        setActivePlayerPin(p.id);
        close();
        showToast(`Você assumiu "${p.name}".`);
        openPlayerHub({ pin: p, sceneId: scene.id, board });
      };
      listEl.appendChild(row);
    });
  }

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  document.getElementById('pl-join-close').onclick = close;
  document.getElementById('pl-join-create').onclick = () => {
    close();
    openPlayerEditor({ mode: 'create', sceneId: scene.id, board });
  };
}
// FIM DO PLAYERS.JS

