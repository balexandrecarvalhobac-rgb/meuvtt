/**
 * Catálogo Oficial de Magias D&D 5e (2014) — 361 magias + Magias Criadas pelo Mestre.
 * Pop-up flutuante arrastável com filtros, conjuração integrada ao Chat 3D,
 * cálculo automático de CD/Ataque Mágico, escala por círculo superior e Grimório na Ficha.
 */

import { SPELLS_0_2_RAW } from '../data/spells_0_2.js';
import { SPELLS_3_5_RAW } from '../data/spells_3_5.js';
import { SPELLS_6_9_RAW } from '../data/spells_6_9.js';
import {
  state,
  getActiveScene,
  updatePin,
  getCombatTarget,
  addCustomSpell,
  removeCustomSpell
} from '../core/state.js';
import { rollMacroToChat, castTargetedSpellToChat } from './chat.js';
import { showToast, showModalConfirm } from './ui.js';
import { getUiIcon } from './icons.js';

export const SPELL_CLASS_MAP = {
  Ba: 'Bardo',
  Br: 'Bruxo',
  Cl: 'Clérigo',
  Dr: 'Druida',
  Fe: 'Feiticeiro',
  Ma: 'Mago',
  Pa: 'Paladino',
  Pt: 'Patrulheiro'
};

export const SPELL_SCHOOLS = [
  'Abjuração',
  'Adivinhação',
  'Conjuração',
  'Encantamento',
  'Evocação',
  'Ilusão',
  'Necromancia',
  'Transmutação'
];

const CLASS_SPELL_ABILITY = {
  Ba: 'cha',
  Br: 'cha',
  Cl: 'wis',
  Dr: 'wis',
  Fe: 'cha',
  Ma: 'int',
  Pa: 'cha',
  Pt: 'wis',
  EK: 'int',
  AT: 'int'
};

const AB_SHORT = { str: 'FOR', dex: 'DES', con: 'CON', int: 'INT', wis: 'SAB', cha: 'CAR' };

const SVG_SPARKLE =
  '<svg class="ui-svg-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M12 3l1.9 5.3L19 10l-5.1 1.7L12 17l-1.9-5.3L5 10l5.1-1.7L12 3z"/>' +
    '<path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z"/>' +
  '</svg>';

const SVG_CAST =
  '<svg class="ui-svg-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>' +
  '</svg>';

function unpackRawSpell(row) {
  const [
    id, name, level, school, classesStr, castingTime, range,
    components, duration, action, save, formula, damageType, scale, summary, flags
  ] = row;
  const fl = String(flags || '');
  return {
    id,
    name,
    level: Number(level) || 0,
    school: school || 'Evocação',
    classes: String(classesStr || '').split(',').map((c) => c.trim()).filter(Boolean),
    castingTime: castingTime || '1 ação',
    range: range || 'Pessoal',
    components: components || 'V, S',
    duration: duration || 'Instantânea',
    action: action || 'util',
    save: save || '',
    formula: formula || '',
    damageType: damageType || '',
    scale: scale || '',
    summary: summary || '',
    ritual: fl.includes('R'),
    emitsLight: fl.includes('L'),
    concentration: String(duration || '').startsWith('Conc.'),
    isCustom: false
  };
}

export const OFFICIAL_SPELLS = [
  ...SPELLS_0_2_RAW,
  ...SPELLS_3_5_RAW,
  ...SPELLS_6_9_RAW
].map(unpackRawSpell);

let activeSpellPopupCleanup = null;

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normStr(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function fmtSigned(n) {
  return n >= 0 ? '+' + n : String(n);
}

function calcMod(score) {
  const n = Number(score);
  return Math.floor(((Number.isFinite(n) ? n : 10) - 10) / 2);
}

function calcProfBonus(level) {
  const lv = Math.max(1, Math.min(20, Math.floor(Number(level) || 1)));
  return Math.ceil(lv / 4) + 1;
}

export function getCustomSpells() {
  return Array.isArray(state.customSpells) ? state.customSpells : [];
}

export function getAllSpells() {
  return [...getCustomSpells(), ...OFFICIAL_SPELLS];
}

export function getSpellById(id) {
  if (!id) return null;
  return (
    getCustomSpells().find((s) => s.id === id) ||
    OFFICIAL_SPELLS.find((s) => s.id === id) ||
    null
  );
}

export function detectSpellClassCode(pin) {
  const raw = normStr(pin?.sheet?.classId || pin?.sheet?.className || '');
  if (raw.includes('bardo') || raw.includes('bard')) return 'Ba';
  if (raw.includes('bruxo') || raw.includes('warlock')) return 'Br';
  if (raw.includes('clerigo') || raw.includes('cleric')) return 'Cl';
  if (raw.includes('druida') || raw.includes('druid')) return 'Dr';
  if (raw.includes('feiticeiro') || raw.includes('sorcerer')) return 'Fe';
  if (raw.includes('mago') || raw.includes('wizard')) return 'Ma';
  if (raw.includes('paladino') || raw.includes('paladin')) return 'Pa';
  if (raw.includes('patrulheiro') || raw.includes('ranger')) return 'Pt';

  const sub = normStr(pin?.sheet?.subclassId || pin?.sheet?.subclassName || '');
  if (sub.includes('cavaleiro arcano') || sub.includes('eldritch')) return 'EK';
  if (sub.includes('trapaceiro arcano') || sub.includes('arcane trickster')) return 'AT';
  return '';
}
export function getCasterSpellStats(pin) {
  if (!pin) {
    return {
      level: 1,
      profBonus: 2,
      ability: 'int',
      abilityShort: 'INT',
      mod: 3,
      attackBonus: 5,
      saveDc: 13,
      classCode: ''
    };
  }
  const sheet = pin.sheet || {};
  const level = Math.max(1, Math.min(20, Math.floor(Number(sheet.level) || 1)));
  const profBonus = calcProfBonus(level);
  const classCode = detectSpellClassCode(pin);
  const abs = sheet.abilities || { int: 10, wis: 10, cha: 10 };

  let ability = CLASS_SPELL_ABILITY[classCode] || '';
  if (!ability) {
    const candidates = ['int', 'wis', 'cha'];
    ability = candidates.reduce((best, k) => ((Number(abs[k]) || 10) > (Number(abs[best]) || 10) ? k : best), 'int');
  }
  const mod = calcMod(abs[ability] ?? 10);
  return {
    level,
    profBonus,
    ability,
    abilityShort: AB_SHORT[ability] || 'INT',
    mod,
    attackBonus: profBonus + mod,
    saveDc: 8 + profBonus + mod,
    classCode
  };
}

// ========================================================
// ESCALA DE FÓRMULAS (TRUQUES POR NÍVEL & CÍRCULO SUPERIOR)
// ========================================================
export function computeScaledSpellFormula(spell, castLevel, casterStats) {
  const raw = String(spell?.formula || '').trim();
  if (!raw) return { formula: '', extraNote: '' };

  const baseLvl = Number(spell.level) || 0;
  const effectiveCast = Math.max(baseLvl, Math.min(9, Number(castLevel) || baseLvl));
  const diff = Math.max(0, effectiveCast - baseLvl);
  const scale = String(spell.scale || '');
  let formula = raw;
  let extraNote = '';

  // Substitui MOD pelo modificador de conjuração real
  if (formula.includes('MOD')) {
    const m = Number(casterStats?.mod) || 0;
    if (m > 0) formula = formula.replace(/\+MOD/g, '+' + m).replace(/\bMOD\b/g, String(m));
    else if (m < 0) formula = formula.replace(/\+MOD/g, String(m)).replace(/\bMOD\b/g, String(m));
    else formula = formula.replace(/\+MOD/g, '').replace(/\bMOD\b/g, '0');
  }

  // Escala de Truques pelo nível do conjurador (5 / 11 / 17)
  if (baseLvl === 0 && scale === 'cantrip') {
    const lv = Number(casterStats?.level) || 1;
    const mult = lv >= 17 ? 4 : lv >= 11 ? 3 : lv >= 5 ? 2 : 1;
    if (mult > 1) {
      formula = formula.replace(/^(\d+)d(\d+)/i, (_, n, d) => (Number(n) * mult) + 'd' + d);
      extraNote = 'Nv ' + lv + ' (' + mult + '× dados)';
    }
  } else if (baseLvl === 0 && scale.startsWith('feixes:')) {
    const lv = Number(casterStats?.level) || 1;
    const beams = lv >= 17 ? 4 : lv >= 11 ? 3 : lv >= 5 ? 2 : 1;
    extraNote = beams + (beams === 1 ? ' feixe' : ' feixes (role cada ataque)');
  } else if (diff > 0 && scale) {
    // Casos especiais conhecidos do PHB 2014
    if (spell.id === 'arma-elemental') {
      if (effectiveCast >= 7) { formula = '3d4'; extraNote = '+3 ataque / +3d4'; }
      else if (effectiveCast >= 5) { formula = '2d4'; extraNote = '+2 ataque / +2d4'; }
    } else if (/^\+1d4\+1\/nv/i.test(scale)) {
      // Mísseis Mágicos: +1 dardo (1d4+1) por círculo
      const m = formula.match(/^(\d+)d4\+(\d+)$/i);
      if (m) {
        const cnt = Number(m[1]) + diff;
        const flat = Number(m[2]) + diff;
        formula = cnt + 'd4+' + flat;
        extraNote = cnt + ' dardos';
      }
    } else {
      const everyTwo = scale.match(/^\+(\d+)d(\d+)\s+a\s+cada\s+2/i);
      const perLvDice = scale.match(/^\+(\d+)d(\d+)/i);
      const perLvFlat = scale.match(/^\+(\d+)\s*PV/i);

      if (everyTwo) {
        const steps = Math.floor(diff / 2);
        if (steps > 0) {
          const addCnt = Number(everyTwo[1]) * steps;
          const die = everyTwo[2];
          formula = addDiceToFormula(formula, addCnt, die);
          extraNote = '+' + addCnt + 'd' + die;
        }
      } else if (perLvDice) {
        let addCnt = Number(perLvDice[1]) * diff;
        const die = perLvDice[2];
        const maxMatch = scale.match(/m[áa]x\s+(\d+)d/i);
        if (maxMatch) {
          const baseMatch = formula.match(new RegExp('(\\d+)d' + die, 'i'));
          const baseCnt = baseMatch ? Number(baseMatch[1]) : 0;
          addCnt = Math.max(0, Math.min(addCnt, Number(maxMatch[1]) - baseCnt));
        }
        if (addCnt > 0) {
          formula = addDiceToFormula(formula, addCnt, die);
          extraNote = '+' + addCnt + 'd' + die;
        }
      } else if (perLvFlat) {
        const addVal = Number(perLvFlat[1]) * diff;
        if (/^\d+$/.test(formula)) {
          formula = String(Number(formula) + addVal);
        } else {
          const flatMatch = formula.match(/\+(\d+)$/);
          if (flatMatch) {
            formula = formula.replace(/\+(\d+)$/, '+' + (Number(flatMatch[1]) + addVal));
          } else {
            formula += '+' + addVal;
          }
        }
        extraNote = '+' + addVal + ' PV';
      }
    }
  }

  return { formula, extraNote };
}

function addDiceToFormula(formula, addCount, dieSides) {
  const re = new RegExp('(\\d+)d' + dieSides + '\\b', 'i');
  if (re.test(formula)) {
    return formula.replace(re, (_, n) => (Number(n) + addCount) + 'd' + dieSides);
  }
  return formula + '+' + addCount + 'd' + dieSides;
}

function hasDiceTerm(formula) {
  return /\d*d\d+/i.test(String(formula || ''));
}

function postSpellCardToChat({ speaker, color, label, detailText, summary, secret = false }) {
  const body = [detailText, summary].filter(Boolean).join(' — ');
  const text = speaker + ' conjurou ' + label + (body ? ': ' + body : '');
  window.dispatchEvent(
    new CustomEvent('vtt:legacy-roll', {
      detail: {
        speaker,
        color,
        label,
        detailText: body,
        text,
        secret
      }
    })
  );
}

/**
 * Executa a ação real de qualquer magia do catálogo ou grimório, integrada ao Chat 3D e alvos.
 */
function findSceneIdForPin(pin, hintSceneId = null) {
  if (hintSceneId) return hintSceneId;
  if (!pin?.id) return null;
  const active = getActiveScene();
  if (active?.pins?.some((p) => p.id === pin.id)) return active.id;
  const found = (state.scenes || []).find((s) => (s.pins || []).some((p) => p.id === pin.id));
  return found?.id || null;
}

export function getPinCircleSlotStatus(pin, circle) {
  const c = Number(circle) || 0;
  if (!pin || c <= 0) return { tracked: false, max: Infinity, used: 0, remaining: Infinity, effectiveCircle: c };
  if (!isPinSpellcaster(pin)) return { tracked: false, max: Infinity, used: 0, remaining: Infinity, effectiveCircle: c };

  const sb = ensureSpellbookData(pin);
  const prog = getPinSpellProgression(pin);

  if (prog.isPactMagic && c <= prog.pactLevel) {
    const max = prog.pactMax;
    const used = Math.min(max, Math.max(0, Number(sb.pactUsed) || 0));
    return {
      tracked: true,
      isPact: true,
      max,
      used,
      remaining: Math.max(0, max - used),
      effectiveCircle: prog.pactLevel
    };
  }

  const max = Math.max(0, Number(prog.maxSlots[c]) || 0);
  const used = Math.min(max, Math.max(0, Number(sb.usedSlots[c]) || 0));
  return {
    tracked: true,
    isPact: false,
    max,
    used,
    remaining: Math.max(0, max - used),
    effectiveCircle: c
  };
}

export function spendPinSpellSlot(pin, circle, sceneId = null) {
  const st = getPinCircleSlotStatus(pin, circle);
  if (!st.tracked) return { ok: true, spent: false, ...st };

  if (st.max <= 0) {
    return {
      ok: false,
      spent: false,
      reason: 'O ' + circle + 'º círculo ainda não está liberado para ' + (pin.name || 'este personagem') + '.',
      ...st
    };
  }

  if (st.remaining <= 0) {
    return {
      ok: false,
      spent: false,
      reason: st.isPact
        ? 'Espaços de Pacto esgotados (' + st.used + '/' + st.max + ' usados)! Faça Descanso Curto ou Longo.'
        : 'Espaços do ' + circle + 'º círculo esgotados (' + st.used + '/' + st.max + ' usados)! Faça Descanso Longo ou use um círculo superior.',
      ...st
    };
  }

  const sb = ensureSpellbookData(pin);
  let nextUsed;
  if (st.isPact) {
    sb.pactUsed = st.used + 1;
    nextUsed = sb.pactUsed;
  } else {
    sb.usedSlots[circle] = st.used + 1;
    nextUsed = sb.usedSlots[circle];
  }

  const clonedSb = {
    ...sb,
    manualMaxSlots: { ...sb.manualMaxSlots },
    usedSlots: { ...sb.usedSlots }
  };
  pin.spellbook = clonedSb;

  const sid = findSceneIdForPin(pin, sceneId);
  if (sid) {
    updatePin(sid, pin.id, { spellbook: clonedSb });
  }
  window.dispatchEvent(new CustomEvent('vtt:spells-updated', { detail: { sceneId: sid, pinId: pin.id } }));

  return {
    ok: true,
    spent: true,
    isPact: st.isPact,
    effectiveCircle: st.effectiveCircle,
    max: st.max,
        used: nextUsed,
    remaining: Math.max(0, st.max - nextUsed)
  };
}

export function resetPinSpellSlots(pin, sceneId = null, type = 'long', source = null) {
  if (!pin) return null;
  const sid = findSceneIdForPin(pin, sceneId);
  const scenePin = sid
    ? (state.scenes || []).find((s) => s.id === sid)?.pins?.find((p) => p.id === pin.id)
    : null;

  const applyReset = (target) => {
    if (!target) return null;
    const sb = ensureSpellbookData(target);
    sb.pactUsed = 0;
    if (type !== 'short') {
      sb.usedSlots = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0 };
    }
    const fresh = {
      ...sb,
      manualMaxSlots: { ...sb.manualMaxSlots },
      usedSlots: { ...sb.usedSlots }
    };
    target.spellbook = fresh;
    return fresh;
  };

  const freshSb = applyReset(pin);
  if (scenePin && scenePin !== pin) {
    applyReset(scenePin);
  }
  if (sid && freshSb) {
    updatePin(sid, pin.id, { spellbook: freshSb });
  }
  window.dispatchEvent(
    new CustomEvent('vtt:spells-updated', { detail: { sceneId: sid, pinId: pin.id, source } })
  );
  return freshSb;
}

// Base oficial D&D 5e (2014): efeito do sucesso na resistência sobre o dano ('half' | 'none' | 'full' | 'condition')
const SPELL_SAVE_DAMAGE_RULES = {
  'desintegrar': 'none',
  'cordao-de-flechas': 'none',
  'forca-fantasmagorica': 'none',
  'fome-de-hadar': 'none',
  'assassino-fantasmagorico': 'none',
  'tentaculos-negros-de-evard': 'none',
  'contato-extraplanar': 'none',
  'missao': 'none',
  'sonho': 'none',
  'encarnacao-fantasmagorica': 'none',
  'teia': 'none',
  'terremoto': 'none',
  'enfraquecer-intelecto': 'full',
  'destruicao-colerica': 'full',
  'destruicao-lancinante': 'full',
  'destruicao-trovejante': 'full',
  'destruicao-cegante': 'full',
  'destruicao-estonteante': 'full',
  'esquentar-metal': 'full',
  'golpe-constritor': 'full',
  'bracos-de-hadar': 'half',
  'maos-flamejantes': 'half',
  'onda-trovejante': 'half',
  'repreensao-infernal': 'half',
  'saraivada-de-espinhos': 'half',
  'sussurros-dissonantes': 'half',
  'despedacar': 'half',
  'esfera-flamejante': 'half',
  'raio-lunar': 'half',
  'bola-de-fogo': 'half',
  'conjurar-rajada': 'half',
  'convocar-relampagos': 'half',
  'espirito-guardiao': 'half',
  'flecha-relampejante': 'half',
  'glifo-de-vigilancia': 'half',
  'muralha-de-vento': 'half',
  'relampago': 'half',
  'controlar-a-agua': 'half',
  'guardiao-da-fe': 'half',
  'malogro': 'half',
  'muralha-de-fogo': 'half',
  'tempestade-de-gelo': 'half',
  'coluna-de-chamas': 'half',
  'cone-de-frio': 'half',
  'conjurar-saraivada': 'half',
  'enxame-de-insetos': 'half',
  'nevoa-mortal': 'half',
  'onda-destrutiva': 'half',
  'barreira-de-laminas': 'half',
  'circulo-da-morte': 'half',
  'corrente-de-relampagos': 'half',
  'doenca-plena': 'half',
  'esfera-congelante-de-otiluke': 'half',
  'muralha-de-espinhos': 'half',
  'muralha-de-gelo': 'half',
  'raio-solar': 'half',
  'bola-de-fogo-controlavel': 'half',
  'dedo-da-morte': 'half',
  'rajada-prismatica': 'half',
  'simbolo': 'half',
  'tempestade-de-fogo': 'half',
  'explosao-solar': 'half',
  'nuvem-incendiaria': 'half',
  'tsunami': 'half',
  'chuva-de-meteoros': 'half',
  'muralha-prismatica': 'half',
  'tempestade-da-vinganca': 'half'
};

const NON_DAMAGE_AUTO_SPELLS = new Set([
  'orientacao', 'resistencia', 'bencao', 'leque-cromatico', 'sono',
  'reflexos', 'contramagica', 'dissipar-magia', 'piscar',
  'reencarnacao', 'telecinese', 'teletransporte', 'parar-o-tempo'
]);

const TEMP_HP_AUTO_SPELLS = new Set([
  'vitalidade-falsa', 'aprimorar-habilidade', 'armadura-de-agathys'
]);

// Configurações oficiais D&D 5e (2014) para magias que emitem luz no mapa
const SPELL_LIGHT_CONFIGS = {
  'luz':               { bright: 6,  dim: 6,  shape: 'circle', color: '#fff4c2', flicker: false },
  'globos-de-luz':     { bright: 0,  dim: 3,  shape: 'circle', color: '#bae6fd', flicker: true },
  'produzir-chamas':   { bright: 3,  dim: 3,  shape: 'circle', color: '#ffa940', flicker: true },
  'fogo-das-fadas':    { bright: 0,  dim: 3,  shape: 'circle', color: '#c084fc', flicker: false },
  'chama-continua':    { bright: 6,  dim: 6,  shape: 'circle', color: '#ff922b', flicker: true },
  'esfera-flamejante': { bright: 6,  dim: 6,  shape: 'circle', color: '#ff7b29', flicker: true },
  'lamina-flamejante': { bright: 3,  dim: 3,  shape: 'circle', color: '#ff7b29', flicker: true },
  'marca-da-punicao':  { bright: 0,  dim: 1.5, shape: 'circle', color: '#fde047', flicker: false },
  'luz-do-dia':        { bright: 18, dim: 18, shape: 'circle', color: '#fff9db', flicker: false },
  'escudo-de-fogo':    { bright: 3,  dim: 3,  shape: 'circle', color: '#fb923c', flicker: true },
  'muralha-de-fogo':   { bright: 6,  dim: 6,  shape: 'circle', color: '#f97316', flicker: true },
  'aura-sagrada':      { bright: 0,  dim: 1.5, shape: 'circle', color: '#fef08a', flicker: false },
  'raio-solar':        { bright: 9,  dim: 9,  shape: 'circle', color: '#fef08a', flicker: false },
  'explosao-solar':    { bright: 18, dim: 18, shape: 'circle', color: '#fffbeb', flicker: false }
};

export function getSpellLightConfig(spell) {
  if (!spell) return null;
  if (SPELL_LIGHT_CONFIGS[spell.id]) return SPELL_LIGHT_CONFIGS[spell.id];
  if (spell.emitsLight) {
    return { bright: 6, dim: 6, shape: 'circle', color: '#fff4c2', flicker: false };
  }
  return null;
}

function applySpellLightIfNeeded(spell, targetPin, sceneId) {
  const cfg = getSpellLightConfig(spell);
  if (!cfg || !targetPin || !sceneId) return false;
  const payload = {
    spellId: spell.id,
    name: spell.name || 'Luz Mágica',
    bright: cfg.bright,
    dim: cfg.dim,
    shape: cfg.shape || 'circle',
    color: cfg.color || '#fff4c2',
    flicker: Boolean(cfg.flicker)
  };
  targetPin.spellLight = payload;
  updatePin(sceneId, targetPin.id, { spellLight: payload });
  return true;
}

export function getSpellSaveDamageRule(spell) {
  if (!spell || !spell.save) return 'none';
  if (!String(spell.formula || '').trim()) return 'condition';
  if (SPELL_SAVE_DAMAGE_RULES[spell.id]) return SPELL_SAVE_DAMAGE_RULES[spell.id];
  if (Number(spell.level) === 0) return 'none';
  const sum = String(spell.summary || '');
  if (/metade/i.test(sum)) return 'half';
  if (/anula|0 se passar|sem dano/i.test(sum)) return 'none';
  return 'half';
}

export function castSpellFromData(spell, {
  pin = null,
  sceneId = null,
  castLevel = null,
  advMode = 'normal',
  secret = false,
  spendSlot = true,
  onSlotSpent = null
} = {}) {
  if (!spell) return false;
  const stats = getCasterSpellStats(pin);
  const speaker = pin?.name || (state.role === 'gm' ? 'Mestre' : 'Conjurador');
  const color = pin?.color || '#a855f7';
  const baseLvl = Number(spell.level) || 0;
  let usedLvl = baseLvl === 0 ? 0 : Math.max(baseLvl, Math.min(9, Number(castLevel) || baseLvl));

  let slotRes = { ok: true, spent: false };
  if (spendSlot && pin && usedLvl > 0 && isPinSpellcaster(pin)) {
    slotRes = spendPinSpellSlot(pin, usedLvl, sceneId);
    if (!slotRes.ok) {
      showToast(slotRes.reason, 'error');
      return false;
    }
    if (slotRes.effectiveCircle && slotRes.effectiveCircle > usedLvl) {
      usedLvl = slotRes.effectiveCircle;
    }
    if (slotRes.spent) {
      onSlotSpent?.(slotRes);
    }
  }

  const lvlTag = usedLvl === 0 ? 'Truque' : usedLvl + 'º Círculo';
  const upcastTag = baseLvl > 0 && usedLvl > baseLvl ? ' (↑' + usedLvl + 'º)' : '';
  const spellTitle = spell.name + upcastTag;
  const slotToastSuffix = slotRes.spent
    ? ' • ' + slotRes.effectiveCircle + 'º: ' + slotRes.used + '/' + slotRes.max + ' usado' + (slotRes.used === 1 ? '' : 's')
    : '';

  const { formula, extraNote } = computeScaledSpellFormula(spell, usedLvl, stats);
  const activeScene = getActiveScene();
  const targetInfo = getCombatTarget();
  const aimedPin =
    targetInfo && activeScene && targetInfo.sceneId === activeScene.id && targetInfo.pin
      ? targetInfo.pin
      : null;
  const targetSceneId = aimedPin ? targetInfo.sceneId : (sceneId || activeScene?.id || null);

  const saveNote = spell.save ? 'CD ' + stats.saveDc + ' ' + spell.save : '';
  const descMeta = [
    lvlTag,
    spell.school,
    saveNote,
    extraNote,
    spell.range,
    spell.duration
  ].filter(Boolean).join(' • ');

    // Se a magia emite luz (Luz, Luz do Dia, Chama Contínua, Fogo das Fadas, etc.), acende no motor de iluminação
  const lightTargetPin = aimedPin || pin;
  if (lightTargetPin && targetSceneId && getSpellLightConfig(spell)) {
    applySpellLightIfNeeded(spell, lightTargetPin, targetSceneId);
  }

  // 1. ATAQUE MÁGICO (atk) — integrado à Mira, CA, Crítico 2×, Dano Manual e Save secundário
  if (spell.action === 'atk') {
    const dicePart = advMode === 'adv' ? '2d20kh1' : advMode === 'dis' ? '2d20kl1' : '1d20';
    const atkFormula = dicePart + (stats.attackBonus !== 0 ? fmtSigned(stats.attackBonus) : '');
    const modeTag = advMode === 'adv' ? ' • Vantagem' : advMode === 'dis' ? ' • Desvantagem' : '';
    const dmgSuffix = [spell.damageType, saveNote, extraNote].filter(Boolean).join(' • ');

    rollMacroToChat(
      speaker,
      {
        name: spellTitle + modeTag + (dmgSuffix ? ' [' + dmgSuffix + ']' : ''),
        formula: atkFormula,
        damage: formula || ''
      },
      {
        color,
        secret,
        attackerPinId: pin?.id || null,
        damageType: spell.damageType || '',
        description: spell.summary || '',
        metaText: descMeta,
        saveChallenge: spell.save
          ? { abilityShort: spell.save, dc: stats.saveDc, spellName: spellTitle }
          : null
      }
    );
    showToast('Conjurou ' + spellTitle + '!' + slotToastSuffix);
    return true;
  }

  // 2. TESTE DE RESISTÊNCIA (save) — envia botão de teste para o alvo mirado (Jogador ou Mestre)
  if (spell.action === 'save') {
    const saveEffect = getSpellSaveDamageRule(spell);
    const saveTarget = aimedPin && (!pin || aimedPin.id !== pin.id) ? aimedPin : aimedPin;
    const headInfo = [saveNote, spell.damageType, extraNote].filter(Boolean).join(' • ');

    castTargetedSpellToChat({
      speaker,
      color,
      casterPinId: pin?.id || null,
      label: spellTitle + (headInfo ? ' (' + headInfo + ')' : ''),
      spellName: spellTitle,
      mode: saveTarget && spell.save ? 'save' : 'util',
      formula,
      damageType: spell.damageType || '',
      saveAbility: spell.save || '',
      saveDc: stats.saveDc,
      saveEffect,
      description: spell.summary || '',
      metaText: descMeta,
      targetPin: saveTarget,
      targetSceneId,
      secret
    });
    showToast(
      spellTitle +
        (saveTarget ? ' → Teste ' + spell.save + ' enviado para ' + saveTarget.name : (saveNote ? ' — ' + saveNote : '')) +
        slotToastSuffix
    );
    return true;
  }

  // 3. CURA / VIDA (heal) — cura direto no alvo mirado (outro jogador, aliado ou em si mesmo)
  if (spell.action === 'heal') {
    const isMaxHpBoost = /pv\s*m[áa]x/i.test(spell.damageType || '');
    const healTarget = aimedPin || (spell.range === 'Pessoal' ? pin : null);
    const healLabel =
      spellTitle +
      ' — ' +
      (spell.damageType || 'Cura') +
      (extraNote ? ' (' + extraNote + ')' : '') +
      (healTarget ? ' → ' + healTarget.name : '');

    castTargetedSpellToChat({
      speaker,
      color,
      casterPinId: pin?.id || null,
      label: healLabel,
      spellName: spellTitle,
      mode: healTarget ? 'heal' : 'util',
      formula,
      damageType: spell.damageType || 'Cura',
      isMaxHpBoost,
      description: spell.summary || '',
      metaText: descMeta,
      targetPin: healTarget,
      targetSceneId,
      secret
    });
    showToast(
      'Conjurou ' +
        spellTitle +
        (healTarget ? ' em ' + healTarget.name : ' (mire um aliado para aplicar direto na vida)') +
        '!' +
        slotToastSuffix
    );
    return true;
  }

  // 4. DANO AUTOMÁTICO / PV TEMPORÁRIOS / ROLAGEM ESPECIAL (auto)
  if (spell.action === 'auto') {
    const isTemp = TEMP_HP_AUTO_SPELLS.has(spell.id) || /pv\s*temp/i.test(spell.damageType || '');
    const isAutoDmg = !isTemp && !NON_DAMAGE_AUTO_SPELLS.has(spell.id);
    const autoTarget = isTemp ? (aimedPin || pin) : (isAutoDmg ? aimedPin : null);

    const autoLabel =
      spellTitle +
      ' (' +
      [spell.damageType || 'Efeito', extraNote].filter(Boolean).join(' • ') +
      ')';

    castTargetedSpellToChat({
      speaker,
      color,
      casterPinId: pin?.id || null,
      label: autoLabel,
      spellName: spellTitle,
      mode: isTemp && autoTarget ? 'heal' : isAutoDmg && autoTarget ? 'auto_damage' : 'util',
      formula,
      damageType: spell.damageType || '',
      isTempHp: isTemp,
      description: spell.summary || '',
      metaText: descMeta,
      targetPin: autoTarget,
      targetSceneId,
      secret
    });
    showToast('Conjurou ' + spellTitle + '!' + slotToastSuffix);
    return true;
  }

  // 5. UTILIDADE / BUFF / CONTROLE (util)
  const isFullHealUtil = spell.id === 'palavra-de-poder-curar' && aimedPin;
  castTargetedSpellToChat({
    speaker,
    color,
    casterPinId: pin?.id || null,
    label: spellTitle + (aimedPin ? ' → ' + aimedPin.name : ''),
    spellName: spellTitle,
    mode: isFullHealUtil ? 'heal' : 'util',
    formula: isFullHealUtil ? String(Math.max(1, Number(aimedPin.maxHp) || 1)) : '',
    damageType: isFullHealUtil ? 'Cura Total' : '',
    description: spell.summary || '',
    metaText: descMeta,
    targetPin: aimedPin,
    targetSceneId,
    secret
  });
  showToast('Conjurou ' + spellTitle + '!' + slotToastSuffix);
  return true;
}

function addSpellToPinGrimoire(pin, sceneId, spellId) {
  if (!pin || !spellId) return false;
  if (!Array.isArray(pin.spells)) pin.spells = [];
  if (pin.spells.includes(spellId)) {
    showToast('"' + (getSpellById(spellId)?.name || 'Magia') + '" já está no grimório de ' + pin.name + '.');
    return false;
  }
  pin.spells.push(spellId);
  if (sceneId) {
    updatePin(sceneId, pin.id, { spells: [...pin.spells] });
  }
  window.dispatchEvent(new CustomEvent('vtt:spells-updated', { detail: { sceneId, pinId: pin.id } }));
  showToast('"' + (getSpellById(spellId)?.name || 'Magia') + '" adicionada ao grimório de ' + pin.name + '!');
  return true;
}

// ========================================================
// SIDEBAR ESQUERDA DO MESTRE
// ========================================================
export function bindSpellsSidebar(board) {
  const sec = document.getElementById('sidebar-spells-section');
  if (!sec) return;

  const btnOpen = document.getElementById('btn-open-spell-catalog');
  if (btnOpen) {
    btnOpen.onclick = () => openSpellCatalogModal({ board });
  }

  sec.querySelectorAll('[data-spell-range]').forEach((btn) => {
    btn.onclick = () =>
      openSpellCatalogModal({
        board,
        initialLevelFilter: btn.dataset.spellRange || 'all'
      });
  });

  const btnCustom = document.getElementById('btn-open-custom-spells');
  if (btnCustom) {
    btnCustom.onclick = () =>
      openSpellCatalogModal({
        board,
        initialLevelFilter: 'custom'
      });
  }
}

export function syncSpellsSidebar() {
  const totalEl = document.getElementById('sidebar-spells-total-count');
  if (totalEl) totalEl.textContent = String(OFFICIAL_SPELLS.length + getCustomSpells().length);

  const customEl = document.getElementById('sidebar-custom-spells-count');
  if (customEl) customEl.textContent = String(getCustomSpells().length);
}

// ========================================================
// POP-UP FLUTUANTE ARRASTÁVEL DO CATÁLOGO DE MAGIAS
// ========================================================
function getOrCreateSpellPopupRoot() {
  let el = document.getElementById('spell-catalog-popup');
  if (!el) {
    el = document.createElement('div');
    el.id = 'spell-catalog-popup';
    el.className = 'catalog-popup spell-catalog-popup hidden';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  }
  return el;
}

export function openSpellCatalogModal({
  pin = null,
  sceneId = null,
  board = null,
  initialLevelFilter = 'all',
  initialClassFilter = 'all',
  onAddSpell = null
} = {}) {
  if (activeSpellPopupCleanup) activeSpellPopupCleanup();
  const root = getOrCreateSpellPopupRoot();
  const isGM = state.role === 'gm';
  const scene = getActiveScene();
  const activeSceneId = sceneId || scene?.id || null;

  const sceneChars = (scene?.pins || []).filter((p) => p.type === 'player' || p.type === 'npc');
  let selectedCasterId =
    pin?.id ||
    (!isGM && state.activePlayerPinId) ||
    (isGM && state.selectedPinId && sceneChars.some((c) => c.id === state.selectedPinId) ? state.selectedPinId : '') ||
    '';

  const getSelectedPin = () => {
    if (pin && (!selectedCasterId || selectedCasterId === pin.id)) return pin;
    return (getActiveScene()?.pins || []).find((p) => p.id === selectedCasterId) || null;
  };

  let levelFilter = initialLevelFilter || 'all'; // 'all' | '0'..'9' | '1-3' | '4-6' | '7-9' | 'custom'
  let classFilter =
    initialClassFilter && initialClassFilter !== 'all'
      ? initialClassFilter
      : (pin ? detectSpellClassCode(pin) || 'all' : 'all');
  let schoolFilter = 'all';
  let searchTerm = '';
  let advMode = 'normal';
  let secretCast = false;
  const selectedCastLevels = new Map();
  let showCreatorForm = levelFilter === 'custom' && getCustomSpells().length === 0 && isGM;

  const LEVEL_TABS = [
    { key: 'all', label: 'Todas' },
    { key: '0', label: 'Truq.' },
    { key: '1', label: '1º' },
    { key: '2', label: '2º' },
    { key: '3', label: '3º' },
    { key: '4', label: '4º' },
    { key: '5', label: '5º' },
    { key: '6', label: '6º' },
    { key: '7', label: '7º' },
    { key: '8', label: '8º' },
    { key: '9', label: '9º' },
    { key: 'custom', label: 'Criadas' }
  ];

  const casterOptsHtml =
    '<option value="">' + (isGM ? 'Mestre / Conjuração Livre' : 'Conjuração Livre') + '</option>' +
    sceneChars
      .map(
        (c) =>
          '<option value="' + escHtml(c.id) + '"' + (c.id === selectedCasterId ? ' selected' : '') + '>' +
          escHtml(c.name || 'Personagem') +
          (c.sheet?.className ? ' (' + escHtml(c.sheet.className) + ' Nv ' + (c.sheet.level || 1) + ')' : '') +
          '</option>'
      )
      .join('');

  const classOptsHtml =
    '<option value="all">Todas Classes</option>' +
    Object.entries(SPELL_CLASS_MAP)
      .map(([k, lbl]) => '<option value="' + k + '"' + (k === classFilter ? ' selected' : '') + '>' + lbl + '</option>')
      .join('');

  const schoolOptsHtml =
    '<option value="all">Todas Escolas</option>' +
    SPELL_SCHOOLS.map((sc) => '<option value="' + sc + '">' + sc + '</option>').join('');

  root.classList.remove('minimized');
  root.innerHTML =
    '<div class="modal-card catalog-popup-card cat-compact spcat-card">' +
      '<div class="pin-viewer-header player-hub-header cat-compact-header" id="spcat-drag-handle" title="Arraste para mover o Catálogo de Magias">' +
        '<div class="cat-head-inline">' +
          '<span class="cat-head-icon spcat-head-icon">' + SVG_SPARKLE + '</span>' +
          '<h3>Catálogo de Magias 5e</h3>' +
          '<span class="mini-badge" id="spcat-total-badge">361</span>' +
        '</div>' +
        '<div class="player-hub-win-controls">' +
          (isGM
            ? '<button type="button" class="btn btn-primary btn-sm pcat-head-btn" id="spcat-btn-new" title="Criar magia personalizada">' + getUiIcon('plus', 11) + '<span>Nova Magia</span></button>'
            : '') +
          '<button type="button" class="mini-btn" id="spcat-minimize" title="Minimizar / Expandir">' + getUiIcon('minus', 13) + '</button>' +
          '<button type="button" class="mini-btn" id="spcat-close-top" title="Fechar">' + getUiIcon('close', 13) + '</button>' +
        '</div>' +
      '</div>' +

      '<div class="spcat-caster-bar">' +
        '<select id="spcat-caster-sel" class="modal-select" title="Conjurador ativo (define CD, Ataque Mágico e Grimório)">' +
          casterOptsHtml +
        '</select>' +
        '<span class="mini-badge spcat-stats-pill" id="spcat-stats-pill">CD 13 • Atq +5</span>' +
        '<div class="spcat-adv-group">' +
          '<button type="button" class="spcat-adv-btn active" data-sp-adv="normal" title="Rolagem Normal">N</button>' +
          '<button type="button" class="spcat-adv-btn" data-sp-adv="adv" title="Vantagem">V</button>' +
          '<button type="button" class="spcat-adv-btn" data-sp-adv="dis" title="Desvantagem">D</button>' +
        '</div>' +
        (isGM
          ? '<label class="spcat-sec-chk" title="Rolar oculto no Chat (visível só para o Mestre)"><input type="checkbox" id="spcat-secret-chk" /><span>Oculto</span></label>'
          : '') +
      '</div>' +

      '<div class="spcat-level-tabs" id="spcat-level-tabs" role="tablist">' +
        LEVEL_TABS.map(
          (t) =>
            '<button type="button" class="modal-tab' + (levelFilter === t.key ? ' active' : '') + '" data-sp-lvl="' + t.key + '">' +
              t.label +
            '</button>'
        ).join('') +
      '</div>' +

      '<div class="catalog-toolbar spcat-toolbar">' +
        '<input type="text" id="spcat-search" class="modal-input" placeholder="Buscar magia por nome, escola ou efeito..." />' +
        '<select id="spcat-class-sel" class="modal-select">' + classOptsHtml + '</select>' +
        '<select id="spcat-school-sel" class="modal-select">' + schoolOptsHtml + '</select>' +
      '</div>' +

      '<div class="modal-scroll-body catalog-scroll-body">' +
        '<div id="spcat-creator-panel" class="pcat-inline-panel hidden"></div>' +
        '<div id="spcat-list" class="spcat-grid"></div>' +
      '</div>' +

      '<div class="modal-actions modal-actions-spread cat-compact-footer">' +
        '<span class="hint-text" id="spcat-count-hint"></span>' +
        '<button type="button" class="btn btn-secondary btn-sm" id="spcat-close-btn">Fechar</button>' +
      '</div>' +
    '</div>';

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  const casterSel = document.getElementById('spcat-caster-sel');
  const statsPill = document.getElementById('spcat-stats-pill');
  const totalBadge = document.getElementById('spcat-total-badge');
  const levelTabsEl = document.getElementById('spcat-level-tabs');
  const searchInp = document.getElementById('spcat-search');
  const classSel = document.getElementById('spcat-class-sel');
  const schoolSel = document.getElementById('spcat-school-sel');
  const creatorPanel = document.getElementById('spcat-creator-panel');
  const listEl = document.getElementById('spcat-list');
  const countHint = document.getElementById('spcat-count-hint');

  const syncCasterStatsBadge = () => {
    const p = getSelectedPin();
    const st = getCasterSpellStats(p);
    statsPill.textContent = 'CD ' + st.saveDc + ' • Atq ' + fmtSigned(st.attackBonus) + ' (' + st.abilityShort + ')';
  };

  const renderCreator = () => {
    if (!showCreatorForm || !isGM) {
      creatorPanel.classList.add('hidden');
      creatorPanel.innerHTML = '';
      return;
    }
    creatorPanel.classList.remove('hidden');
    creatorPanel.innerHTML =
      '<div class="dnd-card pcat-panel-box">' +
        '<div class="dnd-card-title dnd-title-spread">' +
          '<span>Criar Nova Magia (Mestre)</span>' +
          '<button type="button" class="mini-btn" id="spcr-close">' + getUiIcon('close', 11) + '</button>' +
        '</div>' +
        '<div class="spcr-grid">' +
          '<label class="field"><span>Nome da Magia</span><input class="modal-input" id="spcr-name" type="text" placeholder="Ex.: Raio Solar Arcano" /></label>' +
          '<label class="field"><span>Círculo</span><select class="modal-select" id="spcr-lvl">' +
            '<option value="0">Truque (0)</option>' +
            [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => '<option value="' + n + '">' + n + 'º Círculo</option>').join('') +
          '</select></label>' +
          '<label class="field"><span>Escola</span><select class="modal-select" id="spcr-school">' +
            SPELL_SCHOOLS.map((s) => '<option value="' + s + '">' + s + '</option>').join('') +
          '</select></label>' +
          '<label class="field"><span>Tipo de Ação</span><select class="modal-select" id="spcr-action">' +
            '<option value="atk">Ataque Mágico</option>' +
            '<option value="save">Teste de Resistência</option>' +
            '<option value="heal">Cura</option>' +
            '<option value="auto">Dano / Dado Automático</option>' +
            '<option value="util">Utilidade / Efeito</option>' +
          '</select></label>' +
          '<label class="field"><span>Salvaguarda</span><select class="modal-select" id="spcr-save">' +
            '<option value="">Nenhuma</option><option value="FOR">FOR</option><option value="DES">DES</option><option value="CON">CON</option><option value="INT">INT</option><option value="SAB">SAB</option><option value="CAR">CAR</option>' +
          '</select></label>' +
          '<label class="field"><span>Fórmula (opcional)</span><input class="modal-input" id="spcr-formula" type="text" placeholder="Ex.: 3d8 ou 1d8+MOD" /></label>' +
          '<label class="field"><span>Tipo Dano / Efeito</span><input class="modal-input" id="spcr-dmgtype" type="text" placeholder="Ex.: Fogo, Cura" /></label>' +
          '<label class="field"><span>Escala (opcional)</span><input class="modal-input" id="spcr-scale" type="text" placeholder="Ex.: +1d6/nv ou cantrip" /></label>' +
          '<label class="field"><span>Tempo</span><input class="modal-input" id="spcr-time" type="text" value="1 ação" /></label>' +
          '<label class="field"><span>Alcance</span><input class="modal-input" id="spcr-range" type="text" value="18m" /></label>' +
          '<label class="field"><span>Duração</span><input class="modal-input" id="spcr-dur" type="text" value="Instantânea" /></label>' +
          '<label class="field"><span>Componentes</span><input class="modal-input" id="spcr-comp" type="text" value="V, S" /></label>' +
        '</div>' +
        '<div class="pcat-inline-row">' +
          '<input class="modal-input" id="spcr-summary" type="text" placeholder="Descrição / regras resumidas da magia..." style="flex:1;" />' +
          '<button type="button" class="btn btn-primary btn-sm" id="spcr-save-btn">Salvar Magia</button>' +
        '</div>' +
      '</div>';

    document.getElementById('spcr-close').onclick = () => {
      showCreatorForm = false;
      renderCreator();
    };
    document.getElementById('spcr-save-btn').onclick = () => {
      const name = document.getElementById('spcr-name').value.trim();
      if (!name) {
        showToast('Digite o nome da magia.', 'error');
        return;
      }
      const created = {
        id: 'cspell_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
        name,
        level: Math.max(0, Math.min(9, Number(document.getElementById('spcr-lvl').value) || 0)),
        school: document.getElementById('spcr-school').value || 'Evocação',
        classes: Object.keys(SPELL_CLASS_MAP),
        castingTime: document.getElementById('spcr-time').value.trim() || '1 ação',
        range: document.getElementById('spcr-range').value.trim() || '18m',
        components: document.getElementById('spcr-comp').value.trim() || 'V, S',
        duration: document.getElementById('spcr-dur').value.trim() || 'Instantânea',
        action: document.getElementById('spcr-action').value || 'util',
        save: document.getElementById('spcr-save').value || '',
        formula: document.getElementById('spcr-formula').value.trim(),
        damageType: document.getElementById('spcr-dmgtype').value.trim(),
        scale: document.getElementById('spcr-scale').value.trim(),
        summary: document.getElementById('spcr-summary').value.trim() || 'Magia personalizada do Mestre.',
        ritual: false,
        emitsLight: false,
        concentration: /^conc/i.test(document.getElementById('spcr-dur').value.trim()),
        isCustom: true
      };
      addCustomSpell(created);
      showCreatorForm = false;
      levelFilter = 'custom';
      syncTabsAndRender();
      showToast('Magia "' + name + '" salva em Magias Criadas!');
    };
    document.getElementById('spcr-name').focus();
  };

  const renderList = () => {
    const all = getAllSpells();
    totalBadge.textContent = String(all.length);
    const activePin = getSelectedPin();
    const stats = getCasterSpellStats(activePin);
    const q = normStr(searchTerm);

    const filtered = all.filter((sp) => {
      if (levelFilter === 'custom') {
        if (!sp.isCustom) return false;
      } else if (levelFilter === '1-3') {
        if (sp.level < 1 || sp.level > 3) return false;
      } else if (levelFilter === '4-6') {
        if (sp.level < 4 || sp.level > 6) return false;
      } else if (levelFilter === '7-9') {
        if (sp.level < 7 || sp.level > 9) return false;
      } else if (levelFilter !== 'all') {
        if (sp.level !== Number(levelFilter)) return false;
      }

      if (classFilter !== 'all' && !sp.isCustom && !sp.classes.includes(classFilter)) {
        return false;
      }
      if (schoolFilter !== 'all' && sp.school !== schoolFilter) {
        return false;
      }
      if (q) {
        const hay = normStr(
          sp.name + ' ' + sp.school + ' ' + sp.damageType + ' ' + sp.summary + ' ' + sp.save
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name, 'pt-BR'));

    countHint.textContent =
      filtered.length + (filtered.length === 1 ? ' magia encontrada' : ' magias encontradas');
    listEl.innerHTML = '';

    if (!filtered.length) {
      listEl.innerHTML =
        '<p class="hint-text" style="grid-column:1/-1;margin:8px 2px;">' +
        (levelFilter === 'custom'
          ? 'Nenhuma magia criada ainda. Clique em <strong>+ Nova Magia</strong> acima para adicionar.'
          : 'Nenhuma magia encontrada para este filtro.') +
        '</p>';
      return;
    }

    const frag = document.createDocumentFragment();

        const buildActionTag = (sp, castLvl) => {
      const { formula } = computeScaledSpellFormula(sp, castLvl, stats);
      if (sp.action === 'atk') {
        return 'Atq ' + fmtSigned(stats.attackBonus) + (formula ? ' • ' + formula : '');
      }
      if (sp.action === 'save') {
        return 'CD ' + stats.saveDc + ' ' + (sp.save || '') + (formula ? ' • ' + formula : '');
      }
      if (sp.action === 'heal') {
        return 'Cura ' + (formula || 'Total');
      }
      if (sp.action === 'auto') {
        return formula || 'Auto';
      }
      return 'Efeito';
    };

    filtered.forEach((sp) => {
      const inGrimoire = Boolean(activePin && Array.isArray(activePin.spells) && activePin.spells.includes(sp.id));
      const canUpcast = sp.level > 0 && sp.level < 9 && Boolean(sp.scale && sp.scale.trim());
      const chosenLevel = canUpcast
        ? Math.max(sp.level, Math.min(9, Number(selectedCastLevels.get(sp.id)) || sp.level))
        : sp.level;
      const actionTag = buildActionTag(sp, chosenLevel);

      let upcastSelectHtml = '';
      if (canUpcast) {
        const opts = [];
        for (let lv = sp.level; lv <= 9; lv++) {
          opts.push(
            '<option value="' + lv + '"' + (lv === chosenLevel ? ' selected' : '') + '>' +
              lv + 'º' +
            '</option>'
          );
        }
        upcastSelectHtml =
          '<select class="spcat-upcast-sel" title="Círculo de conjuração (' + escHtml(sp.scale) + ')">' +
            opts.join('') +
          '</select>';
      }

      const card = document.createElement('div');
      card.className = 'spcat-item-card';

      card.innerHTML =
        '<div class="spcat-card-top">' +
          '<div class="spcat-card-info">' +
            '<div class="spcat-head-row">' +
              '<strong class="spcat-spell-name"></strong>' +
              '<span class="spcat-lvl-pill">' + (sp.level === 0 ? 'Truque' : sp.level + 'º') + '</span>' +
              (sp.concentration ? '<span class="spcat-flag-pill" title="Requer Concentração">C</span>' : '') +
              (sp.ritual ? '<span class="spcat-flag-pill is-ritual" title="Ritual">R</span>' : '') +
              (sp.emitsLight ? '<span class="spcat-flag-pill is-light" title="Emite Luz">☀</span>' : '') +
            '</div>' +
            '<div class="spcat-stats-row">' +
              '<span class="cat-stat-pill">' + escHtml(sp.school) + '</span>' +
              '<span class="cat-stat-pill spcat-act-pill is-' + escHtml(sp.action) + '">' + escHtml(actionTag) + '</span>' +
              '<span class="cat-stat-pill">' + escHtml(sp.castingTime) + ' • ' + escHtml(sp.range) + ' • ' + escHtml(sp.duration) + '</span>' +
            '</div>' +
          '</div>' +
          '<div class="spcat-card-actions">' +
            upcastSelectHtml +
            '<button type="button" class="btn btn-primary btn-sm spcat-cast-btn" title="Conjurar magia (rola no Chat 3D)">' +
              SVG_CAST + '<span>Conjurar</span>' +
            '</button>' +
            (activePin || onAddSpell
              ? '<button type="button" class="mini-btn spcat-add-btn' + (inGrimoire ? ' is-in-grim' : '') + '" title="' +
                  (inGrimoire ? 'Já está no grimório' : 'Adicionar ao grimório do personagem') + '">' +
                  (inGrimoire ? '✓' : getUiIcon('plus', 11)) +
                '</button>'
              : '') +
            (sp.isCustom && isGM
              ? '<button type="button" class="mini-btn spcat-del-btn" title="Excluir magia criada">' + getUiIcon('trash', 11) + '</button>'
              : '') +
          '</div>' +
        '</div>' +
        '<p class="spcat-summary"></p>' +
        (sp.scale
          ? '<span class="spcat-scale-hint">Círculo superior: ' + escHtml(sp.scale) + '</span>'
          : '');

      const nameEl = card.querySelector('.spcat-spell-name');
      nameEl.textContent = sp.name;
      nameEl.title = sp.name;

      card.querySelector('.spcat-summary').textContent = sp.summary;

            const upSel = card.querySelector('.spcat-upcast-sel');
      const castBtn = card.querySelector('.spcat-cast-btn');

      const syncCatalogCastBtnState = (lvl) => {
        if (!castBtn) return;
        const slotInfo = getPinCircleSlotStatus(activePin, lvl);
        if (slotInfo.tracked && slotInfo.remaining <= 0) {
          castBtn.disabled = true;
          castBtn.title =
            slotInfo.max <= 0
              ? lvl + 'º círculo bloqueado neste nível'
              : 'Sem espaços disponíveis (' + slotInfo.used + '/' + slotInfo.max + ' usados)';
          castBtn.querySelector('span').textContent = slotInfo.max <= 0 ? 'Bloq.' : '0/' + slotInfo.max;
        } else {
          castBtn.disabled = false;
          castBtn.title = 'Conjurar magia (rola no Chat 3D)';
          castBtn.querySelector('span').textContent =
            slotInfo.tracked ? 'Conjurar (' + slotInfo.remaining + '/' + slotInfo.max + ')' : 'Conjurar';
        }
      };
      syncCatalogCastBtnState(chosenLevel);

      if (upSel) {
        upSel.onchange = (e) => {
          e.stopPropagation();
          const nextLvl = Math.max(sp.level, Math.min(9, Number(upSel.value) || sp.level));
          selectedCastLevels.set(sp.id, nextLvl);
          const actPill = card.querySelector('.spcat-act-pill');
          if (actPill) actPill.textContent = buildActionTag(sp, nextLvl);
          syncCatalogCastBtnState(nextLvl);
        };
      }

      castBtn.onclick = (e) => {
        e.stopPropagation();
        const castLvl = upSel ? Number(upSel.value) : sp.level;
        const ok = castSpellFromData(sp, {
          pin: getSelectedPin(),
          sceneId: activeSceneId,
          castLevel: castLvl,
          advMode,
          secret: isGM && secretCast,
          spendSlot: true
        });
        if (ok) renderList();
      };

      const addBtn = card.querySelector('.spcat-add-btn');
      if (addBtn) {
        addBtn.onclick = (e) => {
          e.stopPropagation();
          if (typeof onAddSpell === 'function') {
            onAddSpell(sp);
            renderList();
            return;
          }
          const targetPin = getSelectedPin();
          if (targetPin) {
            addSpellToPinGrimoire(targetPin, activeSceneId, sp.id);
            renderList();
          }
        };
      }

      const delBtn = card.querySelector('.spcat-del-btn');
      if (delBtn) {
        delBtn.onclick = async (e) => {
          e.stopPropagation();
          const ok = await showModalConfirm({
            title: 'Excluir Magia Criada',
            message: 'Remover "' + sp.name + '" das Magias Criadas?',
            confirmText: 'Excluir'
          });
          if (ok) {
            removeCustomSpell(sp.id);
            renderList();
          }
        };
      }

      frag.appendChild(card);
    });

    listEl.appendChild(frag);
  };

  const syncTabsAndRender = () => {
    levelTabsEl.querySelectorAll('[data-sp-lvl]').forEach((b) => {
      b.classList.toggle('active', b.dataset.spLvl === levelFilter);
    });
    syncCasterStatsBadge();
    renderCreator();
    renderList();
  };

  levelTabsEl.querySelectorAll('[data-sp-lvl]').forEach((btn) => {
    btn.onclick = () => {
      levelFilter = btn.dataset.spLvl;
      if (levelFilter !== 'custom') showCreatorForm = false;
      syncTabsAndRender();
    };
  });

  casterSel.onchange = () => {
    selectedCasterId = casterSel.value;
    syncCasterStatsBadge();
    renderList();
  };

  classSel.onchange = () => {
    classFilter = classSel.value;
    renderList();
  };

  schoolSel.onchange = () => {
    schoolFilter = schoolSel.value;
    renderList();
  };

  searchInp.oninput = () => {
    searchTerm = searchInp.value;
    renderList();
  };

  root.querySelectorAll('[data-sp-adv]').forEach((btn) => {
    btn.onclick = () => {
      advMode = btn.dataset.spAdv || 'normal';
      root.querySelectorAll('[data-sp-adv]').forEach((b) => b.classList.toggle('active', b === btn));
    };
  });

  const secChk = document.getElementById('spcat-secret-chk');
  if (secChk) {
    secChk.onchange = () => {
      secretCast = secChk.checked;
    };
  }

  const newBtn = document.getElementById('spcat-btn-new');
  if (newBtn) {
    newBtn.onclick = () => {
      showCreatorForm = !showCreatorForm;
      renderCreator();
    };
  }

  syncTabsAndRender();

  // Posição inicial e arraste
  const isSmall = window.innerWidth <= 640;
  const popW = root.offsetWidth || Math.min(isSmall ? window.innerWidth - 16 : 660, window.innerWidth - 20);
  root.style.left = Math.max(8, Math.round((window.innerWidth - popW) / 2)) + 'px';
  root.style.top = '64px';

  const dragHandle = document.getElementById('spcat-drag-handle');
  let dragging = false;
  let dragOffX = 0;
  let dragOffY = 0;

  dragHandle.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button') || e.target.closest('input') || e.target.closest('select')) return;
    dragging = true;
    const rect = root.getBoundingClientRect();
    dragOffX = e.clientX - rect.left;
    dragOffY = e.clientY - rect.top;
    dragHandle.setPointerCapture?.(e.pointerId);
  });
  dragHandle.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const maxL = Math.max(8, window.innerWidth - root.offsetWidth - 8);
    const maxT = Math.max(60, window.innerHeight - 64);
    root.style.left = Math.max(8, Math.min(maxL, Math.round(e.clientX - dragOffX))) + 'px';
    root.style.top = Math.max(60, Math.min(maxT, Math.round(e.clientY - dragOffY))) + 'px';
  });
  const endDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    dragHandle.releasePointerCapture?.(e.pointerId);
  };
  dragHandle.addEventListener('pointerup', endDrag);
  dragHandle.addEventListener('pointercancel', endDrag);

  const minBtn = document.getElementById('spcat-minimize');
  minBtn.onclick = () => {
    const minimized = root.classList.toggle('minimized');
    minBtn.innerHTML = getUiIcon(minimized ? 'plus' : 'minus', 13);
  };

    const onSpellsUpdated = () => {
    if (root.classList.contains('hidden')) return;
    syncCasterStatsBadge();
    renderList();
  };
  window.addEventListener('vtt:spells-updated', onSpellsUpdated);

  const close = () => {
    window.removeEventListener('vtt:spells-updated', onSpellsUpdated);
    root.classList.add('hidden');
    root.classList.remove('minimized');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
    if (activeSpellPopupCleanup === close) activeSpellPopupCleanup = null;
  };
  activeSpellPopupCleanup = close;

  document.getElementById('spcat-close-btn').onclick = close;
  document.getElementById('spcat-close-top').onclick = close;
}
// ========================================================
// TABELAS OFICIAIS D&D 5e (2014) E SUBABA GRIMÓRIO (CARDÁPIO)
// ========================================================
const FULL_CASTER_SLOTS = [
  [2, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 1
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 2
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // Nv 3
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // Nv 4
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // Nv 5
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // Nv 6
  [4, 3, 3, 1, 0, 0, 0, 0, 0], // Nv 7
  [4, 3, 3, 2, 0, 0, 0, 0, 0], // Nv 8
  [4, 3, 3, 3, 1, 0, 0, 0, 0], // Nv 9
  [4, 3, 3, 3, 2, 0, 0, 0, 0], // Nv 10
  [4, 3, 3, 3, 2, 1, 0, 0, 0], // Nv 11
  [4, 3, 3, 3, 2, 1, 0, 0, 0], // Nv 12
  [4, 3, 3, 3, 2, 1, 1, 0, 0], // Nv 13
  [4, 3, 3, 3, 2, 1, 1, 0, 0], // Nv 14
  [4, 3, 3, 3, 2, 1, 1, 1, 0], // Nv 15
  [4, 3, 3, 3, 2, 1, 1, 1, 0], // Nv 16
  [4, 3, 3, 3, 2, 1, 1, 1, 1], // Nv 17
  [4, 3, 3, 3, 3, 1, 1, 1, 1], // Nv 18
  [4, 3, 3, 3, 3, 2, 1, 1, 1], // Nv 19
  [4, 3, 3, 3, 3, 2, 2, 1, 1]  // Nv 20
];

const HALF_CASTER_SLOTS = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 1
  [2, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 2
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 3
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 4
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // Nv 5
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // Nv 6
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // Nv 7
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // Nv 8
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // Nv 9
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // Nv 10
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // Nv 11
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // Nv 12
  [4, 3, 3, 1, 0, 0, 0, 0, 0], // Nv 13
  [4, 3, 3, 1, 0, 0, 0, 0, 0], // Nv 14
  [4, 3, 3, 2, 0, 0, 0, 0, 0], // Nv 15
  [4, 3, 3, 2, 0, 0, 0, 0, 0], // Nv 16
  [4, 3, 3, 3, 1, 0, 0, 0, 0], // Nv 17
  [4, 3, 3, 3, 1, 0, 0, 0, 0], // Nv 18
  [4, 3, 3, 3, 2, 0, 0, 0, 0], // Nv 19
  [4, 3, 3, 3, 2, 0, 0, 0, 0]  // Nv 20
];

const THIRD_CASTER_SLOTS = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 1
  [0, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 2
  [2, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 3
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 4
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 5
  [3, 0, 0, 0, 0, 0, 0, 0, 0], // Nv 6
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // Nv 7
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // Nv 8
  [4, 2, 0, 0, 0, 0, 0, 0, 0], // Nv 9
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // Nv 10
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // Nv 11
  [4, 3, 0, 0, 0, 0, 0, 0, 0], // Nv 12
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // Nv 13
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // Nv 14
  [4, 3, 2, 0, 0, 0, 0, 0, 0], // Nv 15
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // Nv 16
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // Nv 17
  [4, 3, 3, 0, 0, 0, 0, 0, 0], // Nv 18
  [4, 3, 3, 1, 0, 0, 0, 0, 0], // Nv 19
  [4, 3, 3, 1, 0, 0, 0, 0, 0]  // Nv 20
];

const WARLOCK_PACT_SLOTS = [1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4];
const WARLOCK_PACT_LEVEL = [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5];

const KNOWN_SPELLS_TABLE = {
  Ba: [4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 15, 16, 18, 19, 19, 20, 22, 22, 22],
  Br: [2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15],
  Fe: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 13, 13, 14, 14, 15, 15, 15, 15],
  Pt: [0, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11],
  EK: [0, 0, 3, 4, 4, 4, 5, 6, 6, 7, 8, 8, 9, 10, 10, 11, 11, 11, 12, 13],
  AT: [0, 0, 3, 4, 4, 4, 5, 6, 6, 7, 8, 8, 9, 10, 10, 11, 11, 11, 12, 13]
};

const CANTRIPS_TABLE = {
  Ba: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
  Br: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
  Cl: [3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
  Dr: [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4],
  Fe: [4, 4, 4, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6],
  Ma: [3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
  Pa: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  Pt: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  EK: [0, 0, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
  AT: [0, 0, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4]
};

const CASTER_LABELS = {
  Ba: 'Bardo',
  Br: 'Bruxo',
  Cl: 'Clérigo',
  Dr: 'Druida',
  Fe: 'Feiticeiro',
  Ma: 'Mago',
  Pa: 'Paladino',
  Pt: 'Patrulheiro',
  EK: 'Cavaleiro Arcano',
  AT: 'Trapaceiro Arcano'
};

export function createDefaultSpellbook() {
  return {
    mode: 'auto', // 'auto' | 'manual'
    manualEnabled: false,
    manualMaxSlots: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0 },
    usedSlots: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0 },
    pactUsed: 0
  };
}

export function ensureSpellbookData(pin) {
  if (!pin) return createDefaultSpellbook();
  if (!Array.isArray(pin.spells)) pin.spells = [];
  const def = createDefaultSpellbook();
  if (!pin.spellbook || typeof pin.spellbook !== 'object') {
    pin.spellbook = def;
    return pin.spellbook;
  }
  const sb = pin.spellbook;
  sb.mode = sb.mode === 'manual' ? 'manual' : 'auto';
  sb.manualEnabled = Boolean(sb.manualEnabled);
  if (!sb.manualMaxSlots || typeof sb.manualMaxSlots !== 'object') {
    sb.manualMaxSlots = { ...def.manualMaxSlots };
  } else {
    for (let c = 1; c <= 9; c++) {
      if (sb.manualMaxSlots[c] === undefined) sb.manualMaxSlots[c] = 0;
    }
  }
  if (!sb.usedSlots || typeof sb.usedSlots !== 'object') {
    sb.usedSlots = { ...def.usedSlots };
  } else {
    for (let c = 1; c <= 9; c++) {
      if (sb.usedSlots[c] === undefined) sb.usedSlots[c] = 0;
    }
  }
  sb.pactUsed = Math.max(0, Number(sb.pactUsed) || 0);
  return sb;
}

export function isPinSpellcaster(pin) {
  if (!pin) return false;
  if (pin.spellbook?.manualEnabled) return true;
  return Boolean(detectSpellClassCode(pin));
}

export function getPinSpellProgression(pin) {
  const sb = ensureSpellbookData(pin);
  const stats = getCasterSpellStats(pin);
  const code = stats.classCode || '';
  const lv = stats.level;
  const idx = Math.max(0, Math.min(19, lv - 1));
  const isManual = sb.mode === 'manual';

  let maxSlots = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0 };
  let isPactMagic = false;
  let pactMax = 0;
  let pactLevel = 0;
  let cantripsLimit = 0;
  let spellsLimit = 0;
  let spellsLimitLabel = 'Magias';
  let wizardBookCount = 0;
  let minSpellLevel = 1;
  let spellListCode = code === 'EK' || code === 'AT' ? 'Ma' : (SPELL_CLASS_MAP[code] ? code : 'all');

  if (code) {
    cantripsLimit = CANTRIPS_TABLE[code]?.[idx] ?? 0;
    if (['Ba', 'Cl', 'Dr', 'Fe', 'Ma'].includes(code)) {
      const row = FULL_CASTER_SLOTS[idx];
      for (let c = 1; c <= 9; c++) maxSlots[c] = row[c - 1];
    } else if (['Pa', 'Pt'].includes(code)) {
      minSpellLevel = 2;
      const row = HALF_CASTER_SLOTS[idx];
      for (let c = 1; c <= 9; c++) maxSlots[c] = row[c - 1];
    } else if (['EK', 'AT'].includes(code)) {
      minSpellLevel = 3;
      const row = THIRD_CASTER_SLOTS[idx];
      for (let c = 1; c <= 9; c++) maxSlots[c] = row[c - 1];
    } else if (code === 'Br') {
      isPactMagic = true;
      pactMax = WARLOCK_PACT_SLOTS[idx];
      pactLevel = WARLOCK_PACT_LEVEL[idx];
      if (lv >= 11) maxSlots[6] = 1;
      if (lv >= 13) maxSlots[7] = 1;
      if (lv >= 15) maxSlots[8] = 1;
      if (lv >= 17) maxSlots[9] = 1;
    }

    if (KNOWN_SPELLS_TABLE[code]) {
      spellsLimit = KNOWN_SPELLS_TABLE[code][idx];
      spellsLimitLabel = 'Conhecidas';
    } else if (code === 'Cl' || code === 'Dr') {
      spellsLimit = Math.max(1, lv + stats.mod);
      spellsLimitLabel = 'Preparadas';
    } else if (code === 'Ma') {
      spellsLimit = Math.max(1, lv + stats.mod);
      spellsLimitLabel = 'Preparadas';
      wizardBookCount = 6 + (lv - 1) * 2;
    } else if (code === 'Pa') {
      spellsLimit = lv < 2 ? 0 : Math.max(1, Math.floor(lv / 2) + stats.mod);
      spellsLimitLabel = 'Preparadas';
    }
  }

  if (isManual) {
    isPactMagic = false;
    pactMax = 0;
    pactLevel = 0;
    for (let c = 1; c <= 9; c++) {
      maxSlots[c] = Math.max(0, Math.min(9, Number(sb.manualMaxSlots[c]) || 0));
    }
  }

  let highestUnlockedCircle = 0;
  if (isPactMagic) {
    highestUnlockedCircle = pactLevel;
    for (let c = 6; c <= 9; c++) {
      if (maxSlots[c] > 0) highestUnlockedCircle = c;
    }
  } else {
    for (let c = 1; c <= 9; c++) {
      if (maxSlots[c] > 0) highestUnlockedCircle = c;
    }
  }

  return {
    code,
    classLabel: CASTER_LABELS[code] || pin?.sheet?.className || 'Conjurador',
    spellListCode,
    stats,
    isManual,
    isPactMagic,
    pactMax,
    pactLevel,
    maxSlots,
    highestUnlockedCircle,
    cantripsLimit,
    spellsLimit,
    spellsLimitLabel,
    wizardBookCount,
    minSpellLevel
  };
}

/**
 * Monta a subaba dedicada de Grimório (Cardápio de Magias vinculado aos espaços por círculo).
 */
export function mountGrimoireTab({
  container,
  pin,
  sceneId,
  board = null,
  getRollMode = () => 'normal',
  getSecret = () => false,
  onPersist
}) {
  if (!container || !pin) return { refresh() {} };
  ensureSpellbookData(pin);

  const selectedUpcast = new Map();

    const saveGrimoire = () => {
    const curSb = ensureSpellbookData(pin);
    const freshSb = {
      ...curSb,
      manualMaxSlots: { ...curSb.manualMaxSlots },
      usedSlots: { ...curSb.usedSlots }
    };
    pin.spellbook = freshSb;
    onPersist?.({
      spells: [...(pin.spells || [])],
      spellbook: freshSb
    });
    window.dispatchEvent(
      new CustomEvent('vtt:spells-updated', { detail: { sceneId, pinId: pin.id, source: container } })
    );
  };

  const render = () => {
    const sb = ensureSpellbookData(pin);
    const prog = getPinSpellProgression(pin);
    const st = prog.stats;

    const mySpells = (pin.spells || []).map((id) => getSpellById(id)).filter(Boolean);
    const cantripCount = mySpells.filter((s) => s.level === 0).length;
    const leveledCount = mySpells.filter((s) => s.level > 0).length;

    const getRemainingForCircle = (circle) => {
      if (circle === 0) return Infinity;
      if (prog.isPactMagic && circle <= prog.pactLevel) {
        return Math.max(0, prog.pactMax - Math.min(prog.pactMax, sb.pactUsed || 0));
      }
      const max = prog.maxSlots[circle] || 0;
      const used = Math.min(max, Math.max(0, Number(sb.usedSlots[circle]) || 0));
      return Math.max(0, max - used);
    };

    const getMaxForCircle = (circle) => {
      if (circle === 0) return Infinity;
      if (prog.isPactMagic && circle <= prog.pactLevel) return prog.pactMax;
      return prog.maxSlots[circle] || 0;
    };

    const spendCircleSlot = (circle) => {
      if (circle === 0) return true;
      if (prog.isPactMagic && circle <= prog.pactLevel) {
        if ((sb.pactUsed || 0) >= prog.pactMax) return false;
        sb.pactUsed = (sb.pactUsed || 0) + 1;
        return true;
      }
      const max = prog.maxSlots[circle] || 0;
      const used = Math.max(0, Number(sb.usedSlots[circle]) || 0);
      if (used >= max) return false;
      sb.usedSlots[circle] = used + 1;
      return true;
    };

    // Resumo oficial de limites
    const limitsParts = [];
    if (prog.cantripsLimit > 0 || cantripCount > 0) {
      limitsParts.push(
        'Truques: ' + cantripCount + (prog.cantripsLimit > 0 && !prog.isManual ? '/' + prog.cantripsLimit : '')
      );
    }
    if (prog.spellsLimit > 0 && !prog.isManual) {
      limitsParts.push(
        prog.spellsLimitLabel + ': ' + leveledCount + '/' + prog.spellsLimit +
        (prog.wizardBookCount > 0 ? ' (Livro: ' + prog.wizardBookCount + ')' : '')
      );
    } else {
      limitsParts.push('Magias: ' + leveledCount);
    }

    // Barra especial de Magia de Pacto do Bruxo
    let pactBarHtml = '';
    if (prog.isPactMagic && prog.pactMax > 0) {
      const pactUsed = Math.min(prog.pactMax, Math.max(0, sb.pactUsed || 0));
      const pactRem = prog.pactMax - pactUsed;
      const orbs = [];
      for (let i = 0; i < prog.pactMax; i++) {
        const isAvailable = i < pactRem;
        orbs.push(
          '<button type="button" class="grim-slot-orb is-pact' + (isAvailable ? ' is-avail' : ' is-spent') + '" data-pact-orb="' + i + '" title="' +
            (isAvailable ? 'Espaço de Pacto disponível (clique para marcar gasto)' : 'Espaço de Pacto gasto (clique para recuperar)') +
          '"></button>'
        );
      }
      pactBarHtml =
        '<div class="grim-pact-bar' + (pactRem === 0 ? ' is-empty' : '') + '">' +
          '<div class="grim-pact-info">' +
            '<strong>Magia de Pacto • ' + prog.pactLevel + 'º Círculo</strong>' +
            '<span class="hint-text">Todas as magias de 1º a ' + prog.pactLevel + 'º círculo usam estes espaços (recupera em Descanso Curto).</span>' +
          '</div>' +
          '<div class="grim-orbs-wrap">' +
            orbs.join('') +
            '<span class="grim-slot-num">' + pactRem + '/' + prog.pactMax + '</span>' +
          '</div>' +
        '</div>';
    }

    // Quais círculos mostrar no cardápio
    const circlesToShow = [];
    if (prog.isManual || prog.cantripsLimit > 0 || cantripCount > 0) {
      circlesToShow.push(0);
    }
    for (let c = 1; c <= 9; c++) {
      const hasSpellsHere = mySpells.some((s) => s.level === c);
      const unlocked = prog.isManual
        ? true
        : prog.isPactMagic
        ? c <= prog.pactLevel || (prog.maxSlots[c] || 0) > 0
        : (prog.maxSlots[c] || 0) > 0;
      if (unlocked || hasSpellsHere) {
        circlesToShow.push(c);
      }
    }

    const levelLockNotice =
      !prog.isManual && prog.highestUnlockedCircle === 0 && prog.code
        ? '<div class="grim-info-banner">' +
            '<strong>' + escHtml(prog.classLabel) + ' (Nv ' + st.level + ')</strong> libera espaços de magia oficialmente a partir do <strong>Nível ' + prog.minSpellLevel + '</strong>. ' +
            'Você pode subir o nível na Ficha ou clicar em <strong>Auto (Livro)</strong> para configurar espaços manualmente.' +
          '</div>'
        : '';

    const sectionsHtml = circlesToShow
      .map((c) => {
        const circleSpells = mySpells
          .filter((s) => s.level === c)
          .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

        const isCantrip = c === 0;
        const isPactTier = prog.isPactMagic && c >= 1 && c <= prog.pactLevel;
        const isArcanum = prog.isPactMagic && c >= 6;
        const max = getMaxForCircle(c);
        const rem = getRemainingForCircle(c);
        const isBlockedCircle = !isCantrip && rem <= 0;

        let slotTrackerHtml = '';
        if (isCantrip) {
          slotTrackerHtml = '<span class="grim-cantrip-inf">∞ À vontade</span>';
        } else if (isPactTier) {
          slotTrackerHtml =
            '<span class="grim-pact-chip' + (rem === 0 ? ' is-spent' : '') + '">' +
              (rem > 0 ? 'Usa Pacto (' + rem + '/' + max + ' • ' + prog.pactLevel + 'º)' : 'Pacto Esgotado (0/' + max + ')') +
            '</span>';
        } else if (prog.isManual) {
          const orbs = [];
          for (let i = 0; i < max; i++) {
            const avail = i < rem;
            orbs.push(
              '<button type="button" class="grim-slot-orb' + (avail ? ' is-avail' : ' is-spent') + '" data-orb-circle="' + c + '" data-orb-idx="' + i + '" title="' +
                (avail ? 'Disponível' : 'Gasto') +
              '"></button>'
            );
          }
          slotTrackerHtml =
            '<div class="grim-manual-slot-ctrl">' +
              '<button type="button" class="mini-btn grim-man-dec" data-man-c="' + c + '" title="Diminuir espaços">−</button>' +
              '<span class="grim-slot-num">' + rem + '/' + max + '</span>' +
              '<button type="button" class="mini-btn grim-man-inc" data-man-c="' + c + '" title="Aumentar espaços">+</button>' +
              '<div class="grim-orbs-wrap">' + orbs.join('') + '</div>' +
            '</div>';
        } else if (max > 0) {
          const orbs = [];
          for (let i = 0; i < max; i++) {
            const avail = i < rem;
            orbs.push(
              '<button type="button" class="grim-slot-orb' + (avail ? ' is-avail' : ' is-spent') + '" data-orb-circle="' + c + '" data-orb-idx="' + i + '" title="' +
                (avail ? 'Espaço disponível (clique para marcar gasto)' : 'Espaço gasto (clique para recuperar)') +
              '"></button>'
            );
          }
          slotTrackerHtml =
            '<div class="grim-orbs-wrap">' +
              orbs.join('') +
              '<span class="grim-slot-num">' + rem + '/' + max + '</span>' +
            '</div>';
        } else {
          slotTrackerHtml = '<span class="grim-locked-chip">Bloqueado neste nível</span>';
        }

        const cardsHtml = circleSpells.length
          ? '<div class="grim-menu-grid">' +
              circleSpells
                .map((sp) => {
                  // Opções de círculo disponíveis para conjurar esta magia
                  let castOptions = [];
                  if (isCantrip) {
                    castOptions = [0];
                  } else if (isPactTier) {
                    castOptions = [prog.pactLevel];
                  } else {
                    for (let lv = c; lv <= 9; lv++) {
                      if (lv === c || (prog.maxSlots[lv] || 0) > 0) {
                        castOptions.push(lv);
                      }
                    }
                  }

                  let chosenLvl = selectedUpcast.get(sp.id);
                  if (chosenLvl === undefined || !castOptions.includes(chosenLvl)) {
                    // Se o círculo base zerou mas existe círculo superior livre e a magia pode subir, mantém no base para mostrar bloqueio explícito (jogador escolhe se quer gastar superior)
                    chosenLvl = isPactTier ? prog.pactLevel : c;
                  }

                  const chosenRem = getRemainingForCircle(chosenLvl);
                  const canCastNow = isCantrip || chosenRem > 0;
                  const { formula } = computeScaledSpellFormula(sp, chosenLvl, st);

                  const metaBadge =
                    sp.action === 'atk'
                      ? 'Atq ' + fmtSigned(st.attackBonus) + (formula ? ' • ' + formula : '')
                      : sp.action === 'save'
                      ? 'CD ' + st.saveDc + ' ' + (sp.save || '') + (formula ? ' • ' + formula : '')
                      : sp.action === 'heal'
                      ? 'Cura ' + (formula || 'Total')
                      : sp.action === 'auto'
                      ? (formula || 'Auto')
                      : sp.duration;

                  const upSelectHtml =
                    !isCantrip && !isPactTier && castOptions.length > 1
                      ? '<select class="grim-upcast-sel" data-grim-up="' + escHtml(sp.id) + '" title="Escolher círculo do espaço">' +
                          castOptions
                            .map((lv) => {
                              const rLv = getRemainingForCircle(lv);
                              return (
                                '<option value="' + lv + '"' + (lv === chosenLvl ? ' selected' : '') + '>' +
                                  lv + 'º (' + rLv + ')' +
                                '</option>'
                              );
                            })
                            .join('') +
                        '</select>'
                      : '';

                  return (
                    '<div class="grim-spell-card' + (canCastNow ? '' : ' is-locked') + '">' +
                      '<button type="button" class="grim-spell-trigger" data-grim-cast="' + escHtml(sp.id) + '" data-grim-lvl="' + chosenLvl + '"' +
                        (canCastNow ? '' : ' disabled') +
                        ' title="' + (canCastNow ? 'Clique para conjurar ' + escHtml(sp.name) : 'Sem espaços disponíveis no ' + chosenLvl + 'º círculo') + '">' +
                        '<div class="grim-spell-head">' +
                          '<strong class="grim-spell-title">' + escHtml(sp.name) + '</strong>' +
                          (sp.concentration ? '<span class="spcat-flag-pill" title="Concentração">C</span>' : '') +
                          (sp.ritual ? '<span class="spcat-flag-pill is-ritual" title="Ritual">R</span>' : '') +
                        '</div>' +
                        '<span class="grim-spell-meta">' + escHtml(metaBadge) + '</span>' +
                        '<span class="grim-spell-foot">' +
                          (canCastNow
                            ? escHtml(sp.castingTime + ' • ' + sp.range)
                            : '🔒 Sem espaços no ' + chosenLvl + 'º círculo') +
                        '</span>' +
                      '</button>' +
                      '<div class="grim-spell-side">' +
                        upSelectHtml +
                        '<button type="button" class="mini-btn grim-spell-rem" data-grim-del="' + escHtml(sp.id) + '" title="Remover do grimório">' +
                          getUiIcon('close', 11) +
                        '</button>' +
                      '</div>' +
                    '</div>'
                  );
                })
                .join('') +
            '</div>'
          : '<p class="hint-text grim-empty-circle">Nenhuma magia adicionada neste círculo. Clique em <strong>+</strong> para escolher no Catálogo.</p>';

        return (
          '<div class="dnd-card grim-circle-card' + (isBlockedCircle ? ' is-exhausted' : '') + '">' +
            '<div class="grim-circle-head">' +
              '<div class="grim-circle-title-wrap">' +
                '<strong>' + (isCantrip ? 'Truques' : c + 'º Círculo' + (isArcanum ? ' (Arcana Mística)' : '')) + '</strong>' +
                (isBlockedCircle && max > 0 ? '<span class="grim-lock-badge">Bloqueado</span>' : '') +
              '</div>' +
              '<div class="grim-circle-right">' +
                slotTrackerHtml +
                '<button type="button" class="mini-btn grim-add-circle-btn" data-grim-add="' + c + '" title="Adicionar magia de ' + (isCantrip ? 'Truque' : c + 'º círculo') + '">' +
                  getUiIcon('plus', 11) +
                '</button>' +
              '</div>' +
            '</div>' +
            cardsHtml +
          '</div>'
        );
      })
      .join('');

    container.innerHTML =
      '<div class="dnd-card grim-top-bar">' +
        '<div class="grim-top-stats">' +
          '<span class="mini-badge spcat-stats-pill">' + escHtml(prog.classLabel) + ' Nv ' + st.level + '</span>' +
          '<span class="mini-badge">CD ' + st.saveDc + '</span>' +
          '<span class="mini-badge">Atq ' + fmtSigned(st.attackBonus) + ' (' + st.abilityShort + ')</span>' +
          '<span class="hint-text">' + escHtml(limitsParts.join(' • ')) + '</span>' +
        '</div>' +
        '<div class="grim-top-actions">' +
          '<button type="button" class="dnd-auto-ac-pill' + (!prog.isManual ? ' is-auto' : '') + '" id="grim-mode-btn" title="Alternar entre progressão oficial do livro e espaços manuais">' +
            (prog.isManual ? 'Manual' : 'Auto (Livro)') +
          '</button>' +
          (prog.isPactMagic
            ? '<button type="button" class="btn btn-secondary btn-sm" id="grim-short-rest" title="Recupera os espaços de Pacto do Bruxo">Desc. Curto</button>'
            : '') +
          '<button type="button" class="btn btn-secondary btn-sm" id="grim-long-rest" title="Restaura todos os espaços de magia">Descanso Longo</button>' +
          '<button type="button" class="btn btn-primary btn-sm" id="grim-open-cat">' + getUiIcon('plus', 11) + '<span>Catálogo</span></button>' +
        '</div>' +
      '</div>' +
      pactBarHtml +
      levelLockNotice +
      '<div class="grim-circles-stack">' + sectionsHtml + '</div>';

        // Alternar Auto (Livro) <-> Manual
    const modeBtn = container.querySelector('#grim-mode-btn');
    if (modeBtn) {
      modeBtn.onclick = () => {
        const liveSb = ensureSpellbookData(pin);
        if (liveSb.mode !== 'manual') {
          for (let c = 1; c <= 9; c++) {
            liveSb.manualMaxSlots[c] = prog.isPactMagic && c === prog.pactLevel
              ? prog.pactMax
              : (prog.maxSlots[c] || 0);
          }
          liveSb.mode = 'manual';
          showToast('Grimório em modo Manual: use − e + para definir espaços em cada círculo.');
        } else {
          liveSb.mode = 'auto';
          showToast('Grimório em modo Automático (regras oficiais da classe).');
        }
        saveGrimoire();
        render();
      };
    }

        // Descanso Curto (Bruxo)
    const shortRestBtn = container.querySelector('#grim-short-rest');
    if (shortRestBtn) {
      shortRestBtn.onclick = () => {
        resetPinSpellSlots(pin, sceneId, 'short', container);
        selectedUpcast.clear();
        saveGrimoire();
        render();
        showToast('Descanso Curto: espaços de Pacto restaurados!');
      };
    }

    // Descanso Longo (todos os espaços)
    const longRestBtn = container.querySelector('#grim-long-rest');
    if (longRestBtn) {
      longRestBtn.onclick = () => {
        resetPinSpellSlots(pin, sceneId, 'long', container);
        selectedUpcast.clear();
        saveGrimoire();
        render();
        showToast('Descanso Longo: todos os espaços de magia restaurados!');
      };
    }

    // Abrir Catálogo completo filtrado para a classe
    const openCatBtn = container.querySelector('#grim-open-cat');
    if (openCatBtn) {
      openCatBtn.onclick = () => {
        openSpellCatalogModal({
          pin,
          sceneId,
          board,
          initialLevelFilter: 'all',
          initialClassFilter: prog.spellListCode || 'all',
          onAddSpell: (sp) => {
            if (!pin.spells.includes(sp.id)) {
              pin.spells.push(sp.id);
              saveGrimoire();
              render();
              showToast('"' + sp.name + '" adicionada ao grimório!');
            } else {
              showToast('"' + sp.name + '" já está no grimório.');
            }
          }
        });
      };
    }

    // Botão "+" de cada círculo (abre o Catálogo já filtrado naquele círculo e classe)
    container.querySelectorAll('[data-grim-add]').forEach((btn) => {
      btn.onclick = () => {
        const circle = btn.dataset.grimAdd;
        openSpellCatalogModal({
          pin,
          sceneId,
          board,
          initialLevelFilter: String(circle),
          initialClassFilter: prog.spellListCode || 'all',
          onAddSpell: (sp) => {
            if (!pin.spells.includes(sp.id)) {
              pin.spells.push(sp.id);
              saveGrimoire();
              render();
              showToast('"' + sp.name + '" adicionada ao grimório!');
            } else {
              showToast('"' + sp.name + '" já está no grimório.');
            }
          }
        });
      };
    });

    // Ajuste manual de espaços (− / +)
    container.querySelectorAll('.grim-man-dec').forEach((btn) => {
      btn.onclick = () => {
        const liveSb = ensureSpellbookData(pin);
        const c = Number(btn.dataset.manC);
        const next = Math.max(0, (Number(liveSb.manualMaxSlots[c]) || 0) - 1);
        liveSb.manualMaxSlots[c] = next;
        liveSb.usedSlots[c] = Math.min(next, Math.max(0, Number(liveSb.usedSlots[c]) || 0));
        saveGrimoire();
        render();
      };
    });
    container.querySelectorAll('.grim-man-inc').forEach((btn) => {
      btn.onclick = () => {
        const liveSb = ensureSpellbookData(pin);
        const c = Number(btn.dataset.manC);
        liveSb.manualMaxSlots[c] = Math.min(9, (Number(liveSb.manualMaxSlots[c]) || 0) + 1);
        saveGrimoire();
        render();
      };
    });

    // Clique manual nas bolinhas de espaço (para corrigir/ajustar rapidamente)
    container.querySelectorAll('[data-pact-orb]').forEach((btn) => {
      btn.onclick = () => {
        const liveSb = ensureSpellbookData(pin);
        const idx = Number(btn.dataset.pactOrb);
        const rem = Math.max(0, prog.pactMax - (liveSb.pactUsed || 0));
        const nextRem = idx < rem ? idx : idx + 1;
        liveSb.pactUsed = Math.max(0, prog.pactMax - nextRem);
        saveGrimoire();
        render();
      };
    });
    container.querySelectorAll('[data-orb-circle]').forEach((btn) => {
      btn.onclick = () => {
        const liveSb = ensureSpellbookData(pin);
        const c = Number(btn.dataset.orbCircle);
        const idx = Number(btn.dataset.orbIdx);
        const max = prog.maxSlots[c] || 0;
        const rem = Math.max(0, max - (Number(liveSb.usedSlots[c]) || 0));
        const nextRem = idx < rem ? idx : idx + 1;
        liveSb.usedSlots[c] = Math.max(0, max - nextRem);
        saveGrimoire();
        render();
      };
    });

    // Seletor de círculo superior em cada magia do cardápio
    container.querySelectorAll('[data-grim-up]').forEach((sel) => {
      sel.onchange = () => {
        selectedUpcast.set(sel.dataset.grimUp, Number(sel.value));
        render();
      };
    });

        // Atualiza rótulos dos contadores de espaço para exibir claramente "Usados: X/Y"
    container.querySelectorAll('.grim-circle-card').forEach((cardEl) => {
      const addBtn = cardEl.querySelector('[data-grim-add]');
      const c = Number(addBtn?.dataset.grimAdd);
      if (!c) return;
      const st = getPinCircleSlotStatus(pin, c);
      if (!st.tracked || st.max <= 0 || st.isPact) return;
      const numEl = cardEl.querySelector('.grim-slot-num');
      if (numEl) numEl.textContent = st.used + '/' + st.max + ' usados';
    });
    const pactNumEl = container.querySelector('.grim-pact-bar .grim-slot-num');
    if (pactNumEl && prog.isPactMagic && prog.pactMax > 0) {
      const pUsed = Math.min(prog.pactMax, Math.max(0, Number(sb.pactUsed) || 0));
      pactNumEl.textContent = pUsed + '/' + prog.pactMax + ' usados';
    }

    // CONJURAR DIRETAMENTE PELO CARDÁPIO (gasta o espaço e bloqueia ao zerar)
    container.querySelectorAll('[data-grim-cast]').forEach((btn) => {
      btn.onclick = () => {
        const sp = getSpellById(btn.dataset.grimCast);
        if (!sp) return;
        const castLvl = Number(btn.dataset.grimLvl) || 0;

        castSpellFromData(sp, {
          pin,
          sceneId,
          castLevel: castLvl,
          advMode: getRollMode(),
          secret: getSecret(),
          spendSlot: true,
          onSlotSpent: () => {
            saveGrimoire();
            render();
          }
        });
      };
    });

    // Remover magia do grimório
    container.querySelectorAll('[data-grim-del]').forEach((btn) => {
      btn.onclick = () => {
        const sid = btn.dataset.grimDel;
        pin.spells = (pin.spells || []).filter((id) => id !== sid);
        saveGrimoire();
        render();
      };
    });
  };

  // Mantém o Grimório sincronizado automaticamente se a magia for conjurada pelo Catálogo
  const onExternalSpellsUpdated = (ev) => {
    if (!container.isConnected) {
      window.removeEventListener('vtt:spells-updated', onExternalSpellsUpdated);
      return;
    }
    if (ev.detail?.pinId === pin.id) {
      render();
    }
  };
  window.addEventListener('vtt:spells-updated', onExternalSpellsUpdated);

  render();
  return { refresh: render };
}
// FIM DO SPELLS.JS
