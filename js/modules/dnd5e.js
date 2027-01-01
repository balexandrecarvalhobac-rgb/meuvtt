/**
 * Regras Estritas de Classes, Subclasses, Raças e Cálculo Automático de CA
 * baseadas exclusivamente no Livro do Jogador D&D 5e (2014).
 */

export const DND_RACES = [
  {
    id: 'dwarf_hill',
    name: 'Anão da Colina',
    speed: '7,5m',
    armorProfs: [],
    ignoresHeavyArmorStrPenalty: true,
    traits: '+2 CON, +1 SAB • Visão no Escuro • Tenacidade Anã (+1 PV/nv) • Ignora penalidade de FOR em armadura pesada'
  },
  {
    id: 'dwarf_mountain',
    name: 'Anão da Montanha',
    speed: '7,5m',
    armorProfs: ['light', 'medium'],
    ignoresHeavyArmorStrPenalty: true,
    traits: '+2 CON, +2 FOR • Proficiência em Armaduras Leves e Médias • Ignora penalidade de FOR em armadura pesada'
  },
  {
    id: 'elf_high',
    name: 'Alto Elfo',
    speed: '9m',
    armorProfs: [],
    traits: '+2 DES, +1 INT • Visão no Escuro • Ancestral Feérico • 1 Truque de Mago'
  },
  {
    id: 'elf_wood',
    name: 'Elfo da Floresta',
    speed: '10,5m',
    armorProfs: [],
    traits: '+2 DES, +1 SAB • Pés Ligeiros (10,5m) • Máscara da Natureza'
  },
  {
    id: 'elf_drow',
    name: 'Elfo Negro (Drow)',
    speed: '9m',
    armorProfs: [],
    traits: '+2 DES, +1 CAR • Visão no Escuro Superior (36m) • Magia Drow'
  },
  {
    id: 'halfling_lightfoot',
    name: 'Halfling Pés-Leves',
    speed: '7,5m',
    armorProfs: [],
    traits: '+2 DES, +1 CAR • Sortudo • Bravura • Furtividade Natural'
  },
  {
    id: 'halfling_stout',
    name: 'Halfling Robusto',
    speed: '7,5m',
    armorProfs: [],
    traits: '+2 DES, +1 CON • Sortudo • Bravura • Resiliência dos Robustos (Veneno)'
  },
  {
    id: 'human',
    name: 'Humano',
    speed: '9m',
    armorProfs: [],
    traits: '+1 em todos os 6 atributos • Versátil'
  },
  {
    id: 'human_variant',
    name: 'Humano (Variante)',
    speed: '9m',
    armorProfs: [],
    traits: '+1 em dois atributos • 1 Perícia • 1 Talento no nível 1'
  },
  {
    id: 'dragonborn',
    name: 'Draconato',
    speed: '9m',
    armorProfs: [],
    traits: '+2 FOR, +1 CAR • Ancestral Dracônico • Arma de Sopro • Resistência Elemental'
  },
  {
    id: 'gnome_forest',
    name: 'Gnomo da Floresta',
    speed: '7,5m',
    armorProfs: [],
    traits: '+2 INT, +1 DES • Esperteza Gnômica • Ilusionista Nato'
  },
  {
    id: 'gnome_rock',
    name: 'Gnomo das Rochas',
    speed: '7,5m',
    armorProfs: [],
    traits: '+2 INT, +1 CON • Esperteza Gnômica • Conhecimento de Artífice'
  },
  {
    id: 'half_elf',
    name: 'Meio-Elfo',
    speed: '9m',
    armorProfs: [],
    traits: '+2 CAR, +1 em dois atributos • Ancestral Feérico • Versatilidade em Perícia (2)'
  },
  {
    id: 'half_orc',
    name: 'Meio-Orc',
    speed: '9m',
    armorProfs: [],
    traits: '+2 FOR, +1 CON • Resistência Implacável • Ataques Selvagens'
  },
  {
    id: 'tiefling',
    name: 'Tiefling',
    speed: '9m',
    armorProfs: [],
    traits: '+2 CAR, +1 INT • Visão no Escuro • Resistência a Fogo • Legado Infernal'
  },
  {
    id: 'custom',
    name: 'Personalizada...',
    speed: '9m',
    armorProfs: [],
    traits: 'Raça personalizada'
  }
];

export const DND_CLASSES = [
  {
    id: 'barbarian',
    name: 'Bárbaro',
    hitDie: 12,
    saves: ['str', 'con'],
    armorProfs: ['light', 'medium', 'shield'],
    unarmoredRule: 'barbarian',
    subclassLevel: 3,
    subclassTitle: 'Caminho Primitivo',
    subclasses: [
      { id: 'berserker', name: 'Caminho do Furioso' },
      { id: 'totem_warrior', name: 'Caminho do Guerreiro Totêmico' }
    ]
  },
  {
    id: 'bard',
    name: 'Bardo',
    hitDie: 8,
    saves: ['dex', 'cha'],
    armorProfs: ['light'],
    unarmoredRule: null,
    subclassLevel: 3,
    subclassTitle: 'Colégio de Bardo',
    subclasses: [
      { id: 'lore', name: 'Colégio do Conhecimento' },
      { id: 'valor', name: 'Colégio da Bravura', armorProfs: ['medium', 'shield'] }
    ]
  },
  {
    id: 'warlock',
    name: 'Bruxo',
    hitDie: 8,
    saves: ['wis', 'cha'],
    armorProfs: ['light'],
    unarmoredRule: null,
    subclassLevel: 1,
    subclassTitle: 'Patrono Transcendental',
    subclasses: [
      { id: 'archfey', name: 'A Arquifada' },
      { id: 'fiend', name: 'O Corruptor' },
      { id: 'great_old_one', name: 'O Grande Antigo' }
    ]
  },
  {
    id: 'cleric',
    name: 'Clérigo',
    hitDie: 8,
    saves: ['wis', 'cha'],
    armorProfs: ['light', 'medium', 'shield'],
    unarmoredRule: null,
    subclassLevel: 1,
    subclassTitle: 'Domínio Divino',
    subclasses: [
      { id: 'knowledge', name: 'Domínio do Conhecimento' },
      { id: 'trickery', name: 'Domínio da Enganação' },
      { id: 'war', name: 'Domínio da Guerra', armorProfs: ['heavy'] },
      { id: 'light', name: 'Domínio da Luz' },
      { id: 'nature', name: 'Domínio da Natureza', armorProfs: ['heavy'] },
      { id: 'tempest', name: 'Domínio da Tempestade', armorProfs: ['heavy'] },
      { id: 'life', name: 'Domínio da Vida', armorProfs: ['heavy'] }
    ]
  },
  {
    id: 'druid',
    name: 'Druida',
    hitDie: 8,
    saves: ['int', 'wis'],
    armorProfs: ['light', 'medium', 'shield'],
    noMetalArmor: true,
    unarmoredRule: null,
    subclassLevel: 2,
    subclassTitle: 'Círculo Druídico',
    subclasses: [
      { id: 'land', name: 'Círculo da Terra' },
      { id: 'moon', name: 'Círculo da Lua' }
    ]
  },
  {
    id: 'sorcerer',
    name: 'Feiticeiro',
    hitDie: 6,
    saves: ['con', 'cha'],
    armorProfs: [],
    unarmoredRule: null,
    subclassLevel: 1,
    subclassTitle: 'Origem de Feitiçaria',
    subclasses: [
      { id: 'draconic', name: 'Linhagem Dracônica', unarmoredRule: 'draconic' },
      { id: 'wild_magic', name: 'Magia Selvagem' }
    ]
  },
  {
    id: 'fighter',
    name: 'Guerreiro',
    hitDie: 10,
    saves: ['str', 'con'],
    armorProfs: ['light', 'medium', 'heavy', 'shield'],
    unarmoredRule: null,
    subclassLevel: 3,
    subclassTitle: 'Arquétipo Marcial',
    subclasses: [
      { id: 'champion', name: 'Campeão' },
      { id: 'battle_master', name: 'Mestre de Batalha' },
      { id: 'eldritch_knight', name: 'Cavaleiro Arcano' }
    ]
  },
  {
    id: 'rogue',
    name: 'Ladino',
    hitDie: 8,
    saves: ['dex', 'int'],
    armorProfs: ['light'],
    unarmoredRule: null,
    subclassLevel: 3,
    subclassTitle: 'Arquétipo de Ladino',
    subclasses: [
      { id: 'thief', name: 'Ladrão' },
      { id: 'assassin', name: 'Assassino' },
      { id: 'arcane_trickster', name: 'Trapaceiro Arcano' }
    ]
  },
  {
    id: 'wizard',
    name: 'Mago',
    hitDie: 6,
    saves: ['int', 'wis'],
    armorProfs: [],
    unarmoredRule: null,
    subclassLevel: 2,
    subclassTitle: 'Tradição Arcana',
    subclasses: [
      { id: 'abjuration', name: 'Escola de Abjuração' },
      { id: 'divination', name: 'Escola de Adivinhação' },
      { id: 'conjuration', name: 'Escola de Conjuração' },
      { id: 'enchantment', name: 'Escola de Encantamento' },
      { id: 'evocation', name: 'Escola de Evocação' },
      { id: 'illusion', name: 'Escola de Ilusão' },
      { id: 'necromancy', name: 'Escola de Necromancia' },
      { id: 'transmutation', name: 'Escola de Transmutação' }
    ]
  },
  {
    id: 'monk',
    name: 'Monge',
    hitDie: 8,
    saves: ['str', 'dex'],
    armorProfs: [],
    unarmoredRule: 'monk',
    subclassLevel: 3,
    subclassTitle: 'Tradição Monástica',
    subclasses: [
      { id: 'open_hand', name: 'Caminho da Mão Aberta' },
      { id: 'shadow', name: 'Caminho da Sombra' },
      { id: 'four_elements', name: 'Caminho dos Quatro Elementos' }
    ]
  },
  {
    id: 'paladin',
    name: 'Paladino',
    hitDie: 10,
    saves: ['wis', 'cha'],
    armorProfs: ['light', 'medium', 'heavy', 'shield'],
    unarmoredRule: null,
    subclassLevel: 3,
    subclassTitle: 'Juramento Sagrado',
    subclasses: [
      { id: 'devotion', name: 'Juramento de Devoção' },
      { id: 'ancients', name: 'Juramento dos Anciões' },
      { id: 'vengeance', name: 'Juramento de Vingança' }
    ]
  },
  {
    id: 'ranger',
    name: 'Patrulheiro',
    hitDie: 10,
    saves: ['str', 'dex'],
    armorProfs: ['light', 'medium', 'shield'],
    unarmoredRule: null,
    subclassLevel: 3,
    subclassTitle: 'Arquétipo de Patrulheiro',
    subclasses: [
      { id: 'hunter', name: 'Caçador' },
      { id: 'beast_master', name: 'Mestre das Bestas' }
    ]
  },
  {
    id: 'custom',
    name: 'Personalizada...',
    hitDie: 8,
    saves: [],
    armorProfs: ['light', 'medium', 'heavy', 'shield'],
    isCustom: true,
    unarmoredRule: null,
    subclassLevel: 1,
    subclassTitle: 'Subclasse',
    subclasses: []
  }
];

const ARMOR_PROF_LABELS = {
  light: 'Leves',
  medium: 'Médias',
  heavy: 'Pesadas',
  shield: 'Escudos'
};

const METAL_CATALOG_IDS = new Set([
  'a_camisao_malha',
  'a_brunea',
  'a_peitoral',
  'a_meia_armadura',
  'a_cota_aneis',
  'a_cota_malha',
  'a_cota_talas',
  'a_placas',
  's_escudo_aco'
]);

function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function calcMod(score) {
  const n = Number(score);
  return Math.floor(((Number.isFinite(n) ? n : 10) - 10) / 2);
}

function fmtSigned(n) {
  return n >= 0 ? '+' + n : String(n);
}

export function getClassById(id) {
  return DND_CLASSES.find((c) => c.id === id) || null;
}

export function getRaceById(id) {
  return DND_RACES.find((r) => r.id === id) || null;
}

export function getSubclassById(classId, subclassId) {
  const cls = getClassById(classId);
  if (!cls || !subclassId) return null;
  return (cls.subclasses || []).find((s) => s.id === subclassId) || null;
}

/**
 * Converte fichas antigas (onde só existia className/race em texto livre) para os IDs oficiais.
 */
export function resolveSheetClassAndRace(sheet) {
  if (!sheet) return;

  if (!sheet.classId && sheet.className) {
    const norm = normalizeText(sheet.className);
    const match = DND_CLASSES.find((c) => c.id !== 'custom' && normalizeText(c.name) === norm);
    sheet.classId = match ? match.id : 'custom';
  }
  if (!sheet.raceId && sheet.race) {
    const norm = normalizeText(sheet.race);
    const match = DND_RACES.find(
      (r) =>
        r.id !== 'custom' &&
        (normalizeText(r.name) === norm || normalizeText(r.name).startsWith(norm))
    );
    sheet.raceId = match ? match.id : 'custom';
  }
  if (sheet.classId && !sheet.subclassId && sheet.subclassName) {
    const cls = getClassById(sheet.classId);
    const norm = normalizeText(sheet.subclassName);
    const sub = cls?.subclasses?.find((s) => normalizeText(s.name) === norm);
    sheet.subclassId = sub ? sub.id : 'custom';
  }
}

export function getEffectiveArmorProficiencies(sheet) {
  const cls = getClassById(sheet?.classId);
  const race = getRaceById(sheet?.raceId);
  const level = Math.max(1, Math.min(20, Number(sheet?.level) || 1));
  const sub = cls ? getSubclassById(cls.id, sheet?.subclassId) : null;

  const profs = new Set();
  if (cls && Array.isArray(cls.armorProfs)) {
    cls.armorProfs.forEach((p) => profs.add(p));
  }
  if (race && Array.isArray(race.armorProfs)) {
    race.armorProfs.forEach((p) => profs.add(p));
  }
  if (cls && sub && Array.isArray(sub.armorProfs) && level >= (cls.subclassLevel || 1)) {
    sub.armorProfs.forEach((p) => profs.add(p));
  }

  return {
    set: profs,
    list: ['light', 'medium', 'heavy', 'shield'].filter((k) => profs.has(k)),
    label:
      profs.size === 0
        ? 'Nenhuma armadura ou escudo'
        : ['light', 'medium', 'heavy', 'shield']
            .filter((k) => profs.has(k))
            .map((k) => ARMOR_PROF_LABELS[k])
            .join(', ')
  };
}

function getEquippedItemsFromPin(pin) {
  const items = Array.isArray(pin?.bag?.items) ? pin.bag.items : [];
  const eq = pin?.equipment && typeof pin.equipment === 'object' ? pin.equipment : {};
  const bodyIds = new Set(Object.values(eq).filter(Boolean));
  return items.filter((it) => bodyIds.has(it.id) || Boolean(it.equipped));
}

function detectArmorType(item) {
  if (item.armorType) return item.armorType;
  const sub = normalizeText(item.subcat);
  if (sub.includes('pesada')) return 'heavy';
  if (sub.includes('media')) return 'medium';
  if (sub.includes('leve')) return 'light';
  if (sub.includes('escudo')) return 'shield';
  return 'light';
}

function detectStrRequirement(item) {
  if (item.strReq) return Number(item.strReq) || 0;
  const m = /FOR\s*(\d+)/i.exec(String(item.props || ''));
  if (m) return Number(m[1]) || 0;
  const cid = item.catalogId || item.id || '';
  if (cid === 'a_cota_malha') return 13;
  if (cid === 'a_cota_talas' || cid === 'a_placas') return 15;
  return 0;
}

function detectIsMetalArmorOrShield(item) {
  const cid = item.catalogId || item.id || '';
  if (METAL_CATALOG_IDS.has(cid)) return true;
  const nm = normalizeText(item.name);
  if (nm.includes('madeira') || nm.includes('couro') || nm.includes('peles') || nm.includes('acolchoada')) {
    return false;
  }
  return (
    nm.includes('malha') ||
    nm.includes('brunea') ||
    nm.includes('peitoral') ||
    nm.includes('meia-armadura') ||
    nm.includes('placas') ||
    nm.includes('talas') ||
    nm.includes('aneis') ||
    nm.includes('aco') ||
    nm.includes('ferro')
  );
}

function detectStealthDisadv(item) {
  const p = normalizeText(item.props);
  if (p.includes('furtividade')) return true;
  const cid = item.catalogId || item.id || '';
  return [
    'a_acolchoada',
    'a_brunea',
    'a_meia_armadura',
    'a_cota_aneis',
    'a_cota_malha',
    'a_cota_talas',
    'a_placas'
  ].includes(cid);
}

/**
 * Motor estrito de cálculo da CA (D&D 5e 2014 PHB).
 * Rastreia armadura equipada, escudo, acessórios, classe, subclasse, raça e atributos.
 */
export function computeStrictDnd5eAc(pin) {
  const sheet = pin?.sheet || {};
  resolveSheetClassAndRace(sheet);

  const cls = getClassById(sheet.classId);
  const race = getRaceById(sheet.raceId);
  const level = Math.max(1, Math.min(20, Number(sheet.level) || 1));
  const sub = cls ? getSubclassById(cls.id, sheet.subclassId) : null;
  const subUnlocked = Boolean(cls && sub && level >= (cls.subclassLevel || 1));

  const ab = sheet.abilities || {};
  const strScore = Number(ab.str ?? 10);
  const dexMod = calcMod(ab.dex ?? 10);
  const conMod = calcMod(ab.con ?? 10);
  const wisMod = calcMod(ab.wis ?? 10);

  const equippedItems = getEquippedItemsFromPin(pin);
  const profInfo = getEffectiveArmorProficiencies(sheet);
  const hasStrictClass = Boolean(cls && !cls.isCustom);

  let armorItem = null;
  let shieldItem = null;
  let otherBonusAc = 0;
  const bonusSources = [];

  equippedItems.forEach((it) => {
    const aType = detectArmorType(it);
    if (it.acBase > 0 && aType !== 'shield') {
      if (!armorItem || Number(it.acBase) > Number(armorItem.acBase)) {
        armorItem = it;
      }
    }
    if (Number(it.acBonus) > 0) {
      if (aType === 'shield') {
        if (!shieldItem || Number(it.acBonus) > Number(shieldItem.acBonus)) {
          shieldItem = it;
        }
      } else {
        const val = Number(it.acBonus) || 0;
        otherBonusAc += val;
        bonusSources.push(it.name + ' (' + fmtSigned(val) + ')');
      }
    }
  });

  const miscBonus = Number(sheet.acMiscBonus) || 0;
  const shieldVal = shieldItem ? Number(shieldItem.acBonus) || 2 : 0;
  const warnings = [];
  const notes = [];
  const nonProfGearReasons = [];
  let stealthDisadvArmor = null;

  // Verifica qual regra de Defesa Sem Armadura / Armadura Natural está ativa
  const unarmoredRule =
    (subUnlocked && sub?.unarmoredRule) || (cls && cls.unarmoredRule) || null;

  let baseAc = 10 + dexMod;
  let sourceLabel = 'Sem Armadura (10 + DES)';
  let formulaParts = ['10', 'DES ' + fmtSigned(dexMod)];
  let applyShield = Boolean(shieldItem);

  if (armorItem) {
    const aType = detectArmorType(armorItem);
    const aBase = Number(armorItem.acBase) || 10;

    if (aType === 'heavy') {
      baseAc = aBase;
      sourceLabel = armorItem.name + ' (Pesada)';
      formulaParts = [armorItem.name + ' ' + aBase];
    } else if (aType === 'medium') {
      const cappedDex = Math.min(2, dexMod);
      baseAc = aBase + cappedDex;
      sourceLabel = armorItem.name + ' (Média)';
      formulaParts = [armorItem.name + ' ' + aBase, 'DES ' + fmtSigned(cappedDex) + ' (máx +2)'];
    } else {
      baseAc = aBase + dexMod;
      sourceLabel = armorItem.name + ' (Leve)';
      formulaParts = [armorItem.name + ' ' + aBase, 'DES ' + fmtSigned(dexMod)];
    }

       // Regras estritas de proficiência de armadura
    if (hasStrictClass && !profInfo.set.has(aType)) {
      nonProfGearReasons.push(
        'Sem proficiência em ' + armorItem.name + ' (Armadura ' + (ARMOR_PROF_LABELS[aType] || aType) + ')'
      );
      warnings.push(
        cls.name +
          ' sem proficiência em Armadura ' +
          (ARMOR_PROF_LABELS[aType] || aType) +
          ': desvantagem automática em testes/salvaguardas/ataques de FOR e DES e não pode conjurar magias.'
      );
    }

    // Regra estrita de Força mínima em Armadura Pesada
    const strReq = detectStrRequirement(armorItem);
    if (strReq > 0 && strScore < strReq) {
      if (race?.ignoresHeavyArmorStrPenalty) {
        notes.push(race.name + ': ignora penalidade de deslocamento por FOR < ' + strReq + '.');
      } else {
        warnings.push(
          armorItem.name + ' exige FOR ' + strReq + ' (atual: ' + strScore + '): −3m no deslocamento.'
        );
      }
    }

    // Regra estrita de Druida (sem metal)
    if (cls?.noMetalArmor && detectIsMetalArmorOrShield(armorItem)) {
      warnings.push('Regra de Druida: não veste armaduras feitas de metal (' + armorItem.name + ').');
    }

    // Aviso de Monge perdendo Defesa Sem Armadura
    if (unarmoredRule === 'monk') {
      warnings.push('Monge perde Defesa Sem Armadura (10 + DES + SAB) enquanto veste armadura.');
    }

    if (detectStealthDisadv(armorItem)) {
      stealthDisadvArmor = armorItem.name;
      notes.push(armorItem.name + ': Desvantagem automática em Furtividade.');
    }
  } else {
    // Personagem SEM armadura: avalia todas as fórmulas oficiais aplicáveis e usa a melhor válida (PHB p. 14)
    const candidates = [
      {
        ac: 10 + dexMod + shieldVal,
        baseOnly: 10 + dexMod,
        usesShield: Boolean(shieldItem),
        label: 'Sem Armadura',
        parts: ['10', 'DES ' + fmtSigned(dexMod)]
      }
    ];

    if (unarmoredRule === 'barbarian') {
      candidates.push({
        ac: 10 + dexMod + conMod + shieldVal,
        baseOnly: 10 + dexMod + conMod,
        usesShield: Boolean(shieldItem),
        label: 'Defesa Sem Armadura (Bárbaro)',
        parts: ['10', 'DES ' + fmtSigned(dexMod), 'CON ' + fmtSigned(conMod)]
      });
    } else if (unarmoredRule === 'monk') {
      if (shieldItem) {
        warnings.push('Monge não pode usar Escudo com Defesa Sem Armadura (10 + DES + SAB desativada).');
      } else {
        candidates.push({
          ac: 10 + dexMod + wisMod,
          baseOnly: 10 + dexMod + wisMod,
          usesShield: false,
          label: 'Defesa Sem Armadura (Monge)',
          parts: ['10', 'DES ' + fmtSigned(dexMod), 'SAB ' + fmtSigned(wisMod)]
        });
      }
    } else if (unarmoredRule === 'draconic') {
      candidates.push({
        ac: 13 + dexMod + shieldVal,
        baseOnly: 13 + dexMod,
        usesShield: Boolean(shieldItem),
        label: 'Resiliência Dracônica (Feiticeiro)',
        parts: ['13', 'DES ' + fmtSigned(dexMod)]
      });
    }

    candidates.sort((a, b) => b.ac - a.ac);
    const best = candidates[0];
    baseAc = best.baseOnly;
    sourceLabel = best.label;
    formulaParts = best.parts;
    applyShield = best.usesShield;
  }

    // Validação de proficiência de Escudo e regra de Druida
  if (shieldItem) {
    if (hasStrictClass && !profInfo.set.has('shield')) {
      nonProfGearReasons.push('Sem proficiência em ' + shieldItem.name + ' (Escudo)');
      warnings.push(
        cls.name + ' sem proficiência em Escudo: desvantagem automática em FOR/DES e não pode conjurar magias.'
      );
    }
    if (cls?.noMetalArmor && detectIsMetalArmorOrShield(shieldItem)) {
      warnings.push('Regra de Druida: não empunha escudos de metal (' + shieldItem.name + ').');
    }
  }

  let total = baseAc;
  if (applyShield && shieldVal > 0) {
    total += shieldVal;
    formulaParts.push(shieldItem.name + ' ' + fmtSigned(shieldVal));
  }
  if (otherBonusAc !== 0) {
    total += otherBonusAc;
    formulaParts.push('Itens ' + fmtSigned(otherBonusAc));
  }
  if (miscBonus !== 0) {
    total += miscBonus;
    formulaParts.push('Extra ' + fmtSigned(miscBonus));
  }

  if (cls && sub && !subUnlocked) {
    notes.push(
      sub.name + ' ativa oficialmente no Nível ' + cls.subclassLevel + ' (atual: Nv ' + level + ').'
    );
  }

  return {
    total,
    baseAc,
    sourceLabel,
    formulaText: formulaParts.join(' + ').replace(/\+ -/g, '− '),
    armorItem,
    shieldItem,
    armorName: armorItem ? armorItem.name : sourceLabel,
    bonusAc: (applyShield ? shieldVal : 0) + otherBonusAc + miscBonus,
    bonusSources,
    hasArmorOrBonus: Boolean(armorItem || shieldItem || otherBonusAc !== 0 || miscBonus !== 0 || unarmoredRule),
    proficiencies: profInfo,
    nonProfGearReasons,
    stealthDisadvArmor,
    warnings,
    notes,
    classObj: cls,
    subclassObj: sub,
    raceObj: race,
    subUnlocked
  };
}

const SMALL_RACE_IDS = new Set([
  'halfling_lightfoot',
  'halfling_stout',
  'gnome_forest',
  'gnome_rock'
]);

/**
 * Rastreia automaticamente Vantagens, Desvantagens e Lembretes oficiais do D&D 5e (2014)
 * para qualquer teste (Atributo, Salvaguarda, Perícia, Iniciativa ou Ataque).
 */
export function getRollRuleModifiers(pin, ctx = {}) {
  const {
    kind = 'ability', // 'ability' | 'save' | 'skill' | 'initiative' | 'attack'
    ability = null,   // 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha'
    skillKey = null,
    item = null,
    manualMode = 'normal' // 'normal' | 'adv' | 'dis'
  } = ctx;

  const acData = computeStrictDnd5eAc(pin);
  const raceId = pin?.sheet?.raceId || '';
  const advReasons = [];
  const disReasons = [];
  const autoDisReasons = [];
  const situationalHints = [];

  if (manualMode === 'adv') advReasons.push('Vantagem marcada na ficha');
  if (manualMode === 'dis') disReasons.push('Desvantagem marcada na ficha');

  // 1. Regra PHB p. 144: Armadura ou Escudo sem proficiência -> Desvantagem em FOR e DES
  const isStrOrDex = ability === 'str' || ability === 'dex' || kind === 'initiative';
  if (isStrOrDex && acData.nonProfGearReasons.length > 0) {
    acData.nonProfGearReasons.forEach((r) => {
      autoDisReasons.push(r);
      disReasons.push(r);
    });
  }

  // 2. Regra PHB p. 144: Armadura com penalidade em Furtividade (mesmo com proficiência)
  if (kind === 'skill' && skillKey === 'stealth' && acData.stealthDisadvArmor) {
    const r = 'Armadura ' + acData.stealthDisadvArmor + ' impõe desvantagem em Furtividade';
    autoDisReasons.push(r);
    disReasons.push(r);
  }

  // 3. Regra PHB p. 147: Criatura Pequena/Miúda atacando com arma Pesada
  if (kind === 'attack' && item) {
    const isSmall = SMALL_RACE_IDS.has(raceId) || pin?.sizeKey === 'small' || pin?.sizeKey === 'tiny';
    const isHeavyWeapon = normalizeText(item.props).includes('pesada');
    if (isSmall && isHeavyWeapon) {
      const r = 'Criatura Pequena usando arma Pesada (' + item.name + ')';
      autoDisReasons.push(r);
      disReasons.push(r);
    }
  }

  // 4. Lembretes situacionais oficiais de Raça (para o jogador saber quando ativar Vantagem)
  if (kind === 'save') {
    if ((raceId === 'dwarf_hill' || raceId === 'dwarf_mountain') && ability === 'con') {
      situationalHints.push('Lembrete (Anão): role com Vantagem se o teste for contra veneno.');
    }
    if (raceId === 'halfling_stout' && ability === 'con') {
      situationalHints.push('Lembrete (Halfling Robusto): role com Vantagem se o teste for contra veneno.');
    }
    if ((raceId === 'halfling_lightfoot' || raceId === 'halfling_stout') && ability === 'wis') {
      situationalHints.push('Lembrete (Halfling - Bravura): role com Vantagem se for contra ficar amedrontado.');
    }
    if ((raceId === 'elf_high' || raceId === 'elf_wood' || raceId === 'elf_drow' || raceId === 'half_elf') && ability === 'wis') {
      situationalHints.push('Lembrete (Ancestral Feérico): role com Vantagem se for contra ficar enfeitiçado.');
    }
    if ((raceId === 'gnome_forest' || raceId === 'gnome_rock') && (ability === 'int' || ability === 'wis' || ability === 'cha')) {
      situationalHints.push('Lembrete (Esperteza Gnômica): role com Vantagem se for salvaguarda contra magia.');
    }
  }

  // 5. Regra PHB p. 173: Vantagem + Desvantagem sempre se anulam (rolagem Normal)
  let effectiveMode = 'normal';
  let cancelled = false;
  if (advReasons.length > 0 && disReasons.length > 0) {
    effectiveMode = 'normal';
    cancelled = true;
  } else if (disReasons.length > 0) {
    effectiveMode = 'dis';
  } else if (advReasons.length > 0) {
    effectiveMode = 'adv';
  }

  return {
    effectiveMode,
    cancelled,
    hasAutoDis: autoDisReasons.length > 0,
    autoDisReasons,
    disReasons,
    advReasons,
    situationalHints
  };
}
// FIM DO DND5E.JS

