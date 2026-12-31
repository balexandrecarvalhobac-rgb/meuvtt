/**
 * Catálogo Oficial de Armas e Itens Básicos D&D 5e (2014) + Itens Criados pelo Mestre
 * + Lógica de Equipamentos no Corpo Humano e Ataques Automáticos no Chat 3D.
 */

import {
  state,
  getActiveScene,
  addCustomCatalogItem,
  removeCustomCatalogItem
} from '../core/state.js';
import { getUiIcon } from './icons.js';
import { showToast, showModalConfirm } from './ui.js';
import { rollMacroToChat, rollFormulaToChat } from './chat.js';

export const BODY_SLOTS = [
  { key: 'head',      label: 'Cabeça',       area: 'head',      accepts: ['head', 'any'] },
  { key: 'clothes',   label: 'Roupa',        area: 'clothes',   accepts: ['clothes', 'any'] },
  { key: 'leftHand',  label: 'Mão Esquerda', area: 'leftHand',  accepts: ['hand', 'leftHand', 'rightHand', 'any'] },
  { key: 'body',      label: 'Corpo',        area: 'body',      accepts: ['body', 'any'] },
  { key: 'rightHand', label: 'Mão Direita',  area: 'rightHand', accepts: ['hand', 'rightHand', 'leftHand', 'any'] },
  { key: 'legs',      label: 'Pernas',       area: 'legs',      accepts: ['legs', 'any'] },
  { key: 'acc1',      label: 'Acessório 1',  area: 'acc1',      compact: true, accepts: ['accessory', 'any'] },
  { key: 'acc2',      label: 'Acessório 2',  area: 'acc2',      compact: true, accepts: ['accessory', 'any'] },
  { key: 'acc3',      label: 'Acessório 3',  area: 'acc3',      compact: true, accepts: ['accessory', 'any'] }
];

export const DEFAULT_EQUIPMENT_MAP = {
  head: null,
  clothes: null,
  body: null,
  leftHand: null,
  rightHand: null,
  legs: null,
  acc1: null,
  acc2: null,
  acc3: null
};

const SLOT_LABELS = Object.fromEntries(BODY_SLOTS.map((s) => [s.key, s.label]));

/**
 * Catálogo completo D&D 5e (2014) — Livro do Jogador / SRD.
 */
export const DND_CATALOG_ITEMS = [
  // ========================================================
  // ARMAS SIMPLES CORPO-A-CORPO (10)
  // ========================================================
  { id: 'w_adaga', name: 'Adaga', category: 'weapon', subcat: 'Simples Corpo-a-Corpo', slotType: 'hand', damage: '1d4', damageType: 'Perfurante', attackAbility: 'finesse', weight: 0.5, cost: '2 PO', props: 'Acuidade, Leve, Arremesso (6/18m)' },
  { id: 'w_azagaia', name: 'Azagaia', category: 'weapon', subcat: 'Simples Corpo-a-Corpo', slotType: 'hand', damage: '1d6', damageType: 'Perfurante', attackAbility: 'str', weight: 1, cost: '5 PP', props: 'Arremesso (9/36m)' },
  { id: 'w_bordao', name: 'Bordão', category: 'weapon', subcat: 'Simples Corpo-a-Corpo', slotType: 'hand', damage: '1d6', damageType: 'Concussão', attackAbility: 'str', weight: 2, cost: '2 PP', props: 'Versátil (1d8)' },
  { id: 'w_clava', name: 'Clava', category: 'weapon', subcat: 'Simples Corpo-a-Corpo', slotType: 'hand', damage: '1d4', damageType: 'Concussão', attackAbility: 'str', weight: 1, cost: '1 PP', props: 'Leve' },
  { id: 'w_clava_grande', name: 'Clava Grande', category: 'weapon', subcat: 'Simples Corpo-a-Corpo', slotType: 'hand', damage: '1d8', damageType: 'Concussão', attackAbility: 'str', weight: 5, cost: '2 PP', props: 'Duas Mãos' },
  { id: 'w_foice_curta', name: 'Foice Curta', category: 'weapon', subcat: 'Simples Corpo-a-Corpo', slotType: 'hand', damage: '1d4', damageType: 'Cortante', attackAbility: 'str', weight: 1, cost: '1 PO', props: 'Leve' },
  { id: 'w_lanca', name: 'Lança', category: 'weapon', subcat: 'Simples Corpo-a-Corpo', slotType: 'hand', damage: '1d6', damageType: 'Perfurante', attackAbility: 'str', weight: 1.5, cost: '1 PO', props: 'Arremesso (6/18m), Versátil (1d8)' },
  { id: 'w_maca', name: 'Maça', category: 'weapon', subcat: 'Simples Corpo-a-Corpo', slotType: 'hand', damage: '1d6', damageType: 'Concussão', attackAbility: 'str', weight: 2, cost: '5 PO', props: '—' },
  { id: 'w_machadinha', name: 'Machadinha', category: 'weapon', subcat: 'Simples Corpo-a-Corpo', slotType: 'hand', damage: '1d6', damageType: 'Cortante', attackAbility: 'str', weight: 1, cost: '5 PO', props: 'Leve, Arremesso (6/18m)' },
  { id: 'w_martelo_leve', name: 'Martelo Leve', category: 'weapon', subcat: 'Simples Corpo-a-Corpo', slotType: 'hand', damage: '1d4', damageType: 'Concussão', attackAbility: 'str', weight: 1, cost: '2 PO', props: 'Leve, Arremesso (6/18m)' },

  // ========================================================
  // ARMAS SIMPLES À DISTÂNCIA (4)
  // ========================================================
  { id: 'w_arco_curto', name: 'Arco Curto', category: 'weapon', subcat: 'Simples à Distância', slotType: 'hand', damage: '1d6', damageType: 'Perfurante', attackAbility: 'dex', weight: 1, cost: '25 PO', props: 'Munição (24/96m), Duas Mãos' },
  { id: 'w_besta_leve', name: 'Besta Leve', category: 'weapon', subcat: 'Simples à Distância', slotType: 'hand', damage: '1d8', damageType: 'Perfurante', attackAbility: 'dex', weight: 2.5, cost: '25 PO', props: 'Munição (24/96m), Recarga, Duas Mãos' },
  { id: 'w_dardo', name: 'Dardo', category: 'weapon', subcat: 'Simples à Distância', slotType: 'hand', damage: '1d4', damageType: 'Perfurante', attackAbility: 'finesse', weight: 0.1, cost: '5 PC', props: 'Acuidade, Arremesso (6/18m)' },
  { id: 'w_funda', name: 'Funda', category: 'weapon', subcat: 'Simples à Distância', slotType: 'hand', damage: '1d4', damageType: 'Concussão', attackAbility: 'dex', weight: 0, cost: '1 PP', props: 'Munição (9/36m)' },

  // ========================================================
  // ARMAS MARCIAIS CORPO-A-CORPO (18)
  // ========================================================
  { id: 'w_alabarda', name: 'Alabarda', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', damage: '1d10', damageType: 'Cortante', attackAbility: 'str', weight: 3, cost: '20 PO', props: 'Pesada, Alcance, Duas Mãos' },
  { id: 'w_chicote', name: 'Chicote', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', damage: '1d4', damageType: 'Cortante', attackAbility: 'finesse', weight: 1.5, cost: '2 PO', props: 'Acuidade, Alcance' },
  { id: 'w_cimitarra', name: 'Cimitarra', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', damage: '1d6', damageType: 'Cortante', attackAbility: 'finesse', weight: 1.5, cost: '25 PO', props: 'Acuidade, Leve' },
  { id: 'w_espada_curta', name: 'Espada Curta', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', damage: '1d6', damageType: 'Perfurante', attackAbility: 'finesse', weight: 1, cost: '10 PO', props: 'Acuidade, Leve' },
  { id: 'w_espada_grande', name: 'Espada Grande', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', damage: '2d6', damageType: 'Cortante', attackAbility: 'str', weight: 3, cost: '50 PO', props: 'Pesada, Duas Mãos' },
  { id: 'w_espada_longa', name: 'Espada Longa', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', damage: '1d8', damageType: 'Cortante', attackAbility: 'str', weight: 1.5, cost: '15 PO', props: 'Versátil (1d10)' },
  { id: 'w_glaive', name: 'Glaive', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', damage: '1d10', damageType: 'Cortante', attackAbility: 'str', weight: 3, cost: '20 PO', props: 'Pesada, Alcance, Duas Mãos' },
  { id: 'w_lanca_montaria', name: 'Lança de Montaria', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', damage: '1d12', damageType: 'Perfurante', attackAbility: 'str', weight: 3, cost: '10 PO', props: 'Alcance, Especial' },
  { id: 'w_pique', name: 'Pique (Lança Longa)', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', damage: '1d10', damageType: 'Perfurante', attackAbility: 'str', weight: 9, cost: '5 PO', props: 'Pesada, Alcance, Duas Mãos' },
  { id: 'w_maca_estrela', name: 'Maça Estrela', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', damage: '1d8', damageType: 'Perfurante', attackAbility: 'str', weight: 2, cost: '15 PO', props: '—' },
  { id: 'w_machado_batalha', name: 'Machado de Batalha', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', damage: '1d8', damageType: 'Cortante', attackAbility: 'str', weight: 2, cost: '10 PO', props: 'Versátil (1d10)' },
  { id: 'w_machado_grande', name: 'Machado Grande', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', damage: '1d12', damageType: 'Cortante', attackAbility: 'str', weight: 3.5, cost: '30 PO', props: 'Pesada, Duas Mãos' },
  { id: 'w_malho', name: 'Malho', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', damage: '2d6', damageType: 'Concussão', attackAbility: 'str', weight: 5, cost: '10 PO', props: 'Pesada, Duas Mãos' },
  { id: 'w_mangual', name: 'Mangual', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', damage: '1d8', damageType: 'Concussão', attackAbility: 'str', weight: 1, cost: '10 PO', props: '—' },
  { id: 'w_martelo_guerra', name: 'Martelo de Guerra', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', damage: '1d8', damageType: 'Concussão', attackAbility: 'str', weight: 1, cost: '15 PO', props: 'Versátil (1d10)' },
  { id: 'w_picareta_guerra', name: 'Picareta de Guerra', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', damage: '1d8', damageType: 'Perfurante', attackAbility: 'str', weight: 1, cost: '5 PO', props: '—' },
  { id: 'w_rapieira', name: 'Rapieira', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', damage: '1d8', damageType: 'Perfurante', attackAbility: 'finesse', weight: 1, cost: '25 PO', props: 'Acuidade' },
  { id: 'w_tridente', name: 'Tridente', category: 'weapon', subcat: 'Marcial Corpo-a-Corpo', slotType: 'hand', damage: '1d6', damageType: 'Perfurante', attackAbility: 'str', weight: 2, cost: '5 PO', props: 'Arremesso (6/18m), Versátil (1d8)' },

  // ========================================================
  // ARMAS MARCIAIS À DISTÂNCIA (5)
  // ========================================================
  { id: 'w_arco_longo', name: 'Arco Longo', category: 'weapon', subcat: 'Marcial à Distância', slotType: 'hand', damage: '1d8', damageType: 'Perfurante', attackAbility: 'dex', weight: 1, cost: '50 PO', props: 'Munição (45/180m), Pesada, Duas Mãos' },
  { id: 'w_besta_mao', name: 'Besta de Mão', category: 'weapon', subcat: 'Marcial à Distância', slotType: 'hand', damage: '1d6', damageType: 'Perfurante', attackAbility: 'dex', weight: 1.5, cost: '75 PO', props: 'Munição (9/36m), Leve, Recarga' },
  { id: 'w_besta_pesada', name: 'Besta Pesada', category: 'weapon', subcat: 'Marcial à Distância', slotType: 'hand', damage: '1d10', damageType: 'Perfurante', attackAbility: 'dex', weight: 9, cost: '50 PO', props: 'Munição (30/120m), Pesada, Recarga, Duas Mãos' },
  { id: 'w_rede', name: 'Rede', category: 'weapon', subcat: 'Marcial à Distância', slotType: 'hand', damage: '', damageType: 'Contenção', attackAbility: 'dex', weight: 1.5, cost: '1 PO', props: 'Especial, Arremesso (1,5/4,5m)' },
  { id: 'w_zarabatana', name: 'Zarabatana', category: 'weapon', subcat: 'Marcial à Distância', slotType: 'hand', damage: '1', damageType: 'Perfurante', attackAbility: 'dex', weight: 0.5, cost: '10 PO', props: 'Munição (7,5/30m), Recarga' },

  // ========================================================
  // ARMADURAS & ESCUDO (13)
  // ========================================================
  { id: 'a_acolchoada', name: 'Armadura Acolchoada', category: 'armor', subcat: 'Armadura Leve', slotType: 'body', acBase: 11, armorType: 'light', weight: 4, cost: '5 PO', props: 'CA 11 + DES • Desvantagem em Furtividade' },
  { id: 'a_couro', name: 'Armadura de Couro', category: 'armor', subcat: 'Armadura Leve', slotType: 'body', acBase: 11, armorType: 'light', weight: 5, cost: '10 PO', props: 'CA 11 + DES' },
  { id: 'a_couro_batido', name: 'Armadura de Couro Batido', category: 'armor', subcat: 'Armadura Leve', slotType: 'body', acBase: 12, armorType: 'light', weight: 6.5, cost: '45 PO', props: 'CA 12 + DES' },
  { id: 'a_gibao_peles', name: 'Gibão de Peles', category: 'armor', subcat: 'Armadura Média', slotType: 'body', acBase: 12, armorType: 'medium', weight: 6, cost: '10 PO', props: 'CA 12 + DES (máx +2)' },
  { id: 'a_camisao_malha', name: 'Camisão de Malha', category: 'armor', subcat: 'Armadura Média', slotType: 'body', acBase: 13, armorType: 'medium', weight: 10, cost: '50 PO', props: 'CA 13 + DES (máx +2)' },
  { id: 'a_brunea', name: 'Brunea', category: 'armor', subcat: 'Armadura Média', slotType: 'body', acBase: 14, armorType: 'medium', weight: 22.5, cost: '50 PO', props: 'CA 14 + DES (máx +2) • Desv. Furtividade' },
  { id: 'a_peitoral', name: 'Peitoral', category: 'armor', subcat: 'Armadura Média', slotType: 'body', acBase: 14, armorType: 'medium', weight: 10, cost: '400 PO', props: 'CA 14 + DES (máx +2)' },
  { id: 'a_meia_armadura', name: 'Meia-Armadura', category: 'armor', subcat: 'Armadura Média', slotType: 'body', acBase: 15, armorType: 'medium', weight: 20, cost: '750 PO', props: 'CA 15 + DES (máx +2) • Desv. Furtividade' },
  { id: 'a_cota_aneis', name: 'Cota de Anéis', category: 'armor', subcat: 'Armadura Pesada', slotType: 'body', acBase: 14, armorType: 'heavy', weight: 20, cost: '30 PO', props: 'CA 14 • Desv. Furtividade' },
  { id: 'a_cota_malha', name: 'Cota de Malha', category: 'armor', subcat: 'Armadura Pesada', slotType: 'body', acBase: 16, armorType: 'heavy', weight: 27.5, cost: '75 PO', props: 'CA 16 • FOR 13 • Desv. Furtividade' },
  { id: 'a_cota_talas', name: 'Cota de Talas', category: 'armor', subcat: 'Armadura Pesada', slotType: 'body', acBase: 17, armorType: 'heavy', weight: 30, cost: '200 PO', props: 'CA 17 • FOR 15 • Desv. Furtividade' },
  { id: 'a_placas', name: 'Armadura de Placas', category: 'armor', subcat: 'Armadura Pesada', slotType: 'body', acBase: 18, armorType: 'heavy', weight: 32.5, cost: '1.500 PO', props: 'CA 18 • FOR 15 • Desv. Furtividade' },
  { id: 'a_escudo', name: 'Escudo', category: 'armor', subcat: 'Escudo', slotType: 'hand', acBonus: 2, armorType: 'shield', weight: 3, cost: '10 PO', props: '+2 na CA (empunhado na mão)' },

  // ========================================================
  // VESTUÁRIO, CABEÇA, PERNAS & ACESSÓRIOS
  // ========================================================
  { id: 'v_roupas_comuns', name: 'Roupas Comuns', category: 'wearable', subcat: 'Roupa', slotType: 'clothes', weight: 1.5, cost: '5 PP', props: 'Vestimenta básica do dia a dia' },
  { id: 'v_roupas_viajante', name: 'Roupas de Viajante', category: 'wearable', subcat: 'Roupa', slotType: 'clothes', weight: 2, cost: '2 PO', props: 'Resistente para estradas e clima adverso' },
  { id: 'v_roupas_finas', name: 'Roupas Finas', category: 'wearable', subcat: 'Roupa', slotType: 'clothes', weight: 3, cost: '15 PO', props: 'Traje nobre para bailes e cortes' },
  { id: 'v_traje_entretenimento', name: 'Traje de Entretenimento', category: 'wearable', subcat: 'Roupa', slotType: 'clothes', weight: 2, cost: '5 PO', props: 'Vestes chamativas para apresentações' },
  { id: 'v_vestes_manto', name: 'Vestes / Túnica', category: 'wearable', subcat: 'Roupa', slotType: 'clothes', weight: 2, cost: '1 PO', props: 'Túnica de estudioso, clérigo ou conjurador' },
  { id: 'v_elmo_ferro', name: 'Elmo de Ferro', category: 'wearable', subcat: 'Cabeça', slotType: 'head', weight: 1.5, cost: '10 PO', props: 'Proteção de cabeça para combate' },
  { id: 'v_capuz_viajante', name: 'Capuz de Viajante', category: 'wearable', subcat: 'Cabeça', slotType: 'head', weight: 0.5, cost: '1 PO', props: 'Protege contra chuva, sol e olhares' },
  { id: 'v_chapeu_arcano', name: 'Chapéu de Conjurador', category: 'wearable', subcat: 'Cabeça', slotType: 'head', weight: 0.3, cost: '5 PO', props: 'Chapéu clássico de mago ou bruxo' },
  { id: 'v_botas_couro', name: 'Botas de Couro', category: 'wearable', subcat: 'Pernas', slotType: 'legs', weight: 1, cost: '2 PO', props: 'Calçado resistente para longas marchas' },
  { id: 'v_grevas_ferro', name: 'Grevas e Perneiras', category: 'wearable', subcat: 'Pernas', slotType: 'legs', weight: 2.5, cost: '15 PO', props: 'Proteção metálica para as pernas' },
  { id: 'v_anel_sinete', name: 'Anel de Sinete', category: 'wearable', subcat: 'Acessório', slotType: 'accessory', weight: 0, cost: '5 PO', props: 'Selo pessoal de nobreza ou guilda' },
  { id: 'v_simbolo_sagrado', name: 'Símbolo Sagrado (Amuleto)', category: 'wearable', subcat: 'Acessório', slotType: 'accessory', weight: 0.5, cost: '5 PO', props: 'Foco de conjuração divina' },
  { id: 'v_foco_arcano', name: 'Foco Arcano (Cristal / Orbe)', category: 'wearable', subcat: 'Acessório', slotType: 'accessory', weight: 0.5, cost: '10 PO', props: 'Foco de conjuração arcana' },
  { id: 'v_foco_druidico', name: 'Foco Druídico (Totem / Ramo)', category: 'wearable', subcat: 'Acessório', slotType: 'accessory', weight: 0.2, cost: '5 PO', props: 'Foco de conjuração da natureza' },
  { id: 'v_bolsa_componentes', name: 'Bolsa de Componentes', category: 'wearable', subcat: 'Acessório', slotType: 'accessory', weight: 1, cost: '25 PO', props: 'Componentes materiais sem custo específico' },
  { id: 'v_capa_viajante', name: 'Capa de Viajante', category: 'wearable', subcat: 'Acessório', slotType: 'accessory', weight: 1, cost: '2 PO', props: 'Manto preso nos ombros com broche' },

  // ========================================================
  // EQUIPAMENTOS DE AVENTURA, MUNIÇÕES & CONSUMÍVEIS
  // ========================================================
  { id: 'g_pocao_cura', name: 'Poção de Cura', category: 'gear', subcat: 'Consumível', slotType: 'bag', damage: '2d4+2', damageType: 'Cura', attackAbility: 'none', weight: 0.25, cost: '50 PO', props: 'Recupera 2d4+2 PV ao beber' },
  { id: 'g_antidoto', name: 'Antídoto (Frasco)', category: 'gear', subcat: 'Consumível', slotType: 'bag', weight: 0.1, cost: '50 PO', props: 'Vantagem em salvaguardas contra veneno por 1h' },
  { id: 'g_agua_benta', name: 'Água Benta (Frasco)', category: 'gear', subcat: 'Consumível', slotType: 'hand', damage: '2d6', damageType: 'Radiante', attackAbility: 'dex', weight: 0.5, cost: '25 PO', props: 'Arremesso (6m) contra corruptores e mortos-vivos' },
  { id: 'g_fogo_alquimico', name: 'Fogo Alquímico', category: 'gear', subcat: 'Consumível', slotType: 'hand', damage: '1d4', damageType: 'Fogo', attackAbility: 'dex', weight: 0.5, cost: '50 PO', props: 'Arremesso (6m) • 1d4 fogo por turno até apagar' },
  { id: 'g_acido', name: 'Ácido (Frasco)', category: 'gear', subcat: 'Consumível', slotType: 'hand', damage: '2d6', damageType: 'Ácido', attackAbility: 'dex', weight: 0.5, cost: '25 PO', props: 'Arremesso (6m)' },
  { id: 'g_oleo', name: 'Óleo (Frasco)', category: 'gear', subcat: 'Consumível', slotType: 'bag', damage: '5', damageType: 'Fogo', attackAbility: 'none', weight: 0.5, cost: '1 PP', props: 'Combustível (queima por 2 rodadas)' },
  { id: 'g_flechas', name: 'Flechas (20)', category: 'gear', subcat: 'Munição', slotType: 'bag', weight: 0.5, cost: '1 PO', props: 'Munição para Arcos' },
  { id: 'g_virotes', name: 'Virotes de Besta (20)', category: 'gear', subcat: 'Munição', slotType: 'bag', weight: 0.75, cost: '1 PO', props: 'Munição para Bestas' },
  { id: 'g_balas_funda', name: 'Balas de Funda (20)', category: 'gear', subcat: 'Munição', slotType: 'bag', weight: 0.75, cost: '4 PC', props: 'Munição para Funda' },
  { id: 'g_agulhas', name: 'Agulhas de Zarabatana (50)', category: 'gear', subcat: 'Munição', slotType: 'bag', weight: 0.5, cost: '1 PO', props: 'Munição para Zarabatana' },
  { id: 'g_aljava', name: 'Aljava', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0.5, cost: '1 PO', props: 'Armazena até 20 flechas ou virotes' },
  { id: 'g_mochila', name: 'Mochila', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 2.5, cost: '2 PO', props: 'Carrega até 15 kg de equipamento' },
  { id: 'g_corda_canhamo', name: 'Corda de Cânhamo (15m)', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 5, cost: '1 PO', props: '2 PV • CD 17 FOR para arrebentar' },
  { id: 'g_corda_seda', name: 'Corda de Seda (15m)', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 2.5, cost: '10 PO', props: 'Leve e resistente • CD 17 FOR' },
  { id: 'g_arpeu', name: 'Arpéu', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 2, cost: '2 PO', props: 'Gancho de ferro para escalada' },
  { id: 'g_pe_cabra', name: 'Pé de Cabra', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 2.5, cost: '2 PO', props: 'Vantagem em testes de FOR com alavanca' },
  { id: 'g_tocha', name: 'Tocha', category: 'gear', subcat: 'Aventura', slotType: 'hand', damage: '1', damageType: 'Fogo', attackAbility: 'str', weight: 0.5, cost: '1 PC', props: 'Luz plena 6m + penumbra 6m por 1h' },
  { id: 'g_lanterna_capuz', name: 'Lanterna com Capuz', category: 'gear', subcat: 'Aventura', slotType: 'hand', weight: 1, cost: '5 PO', props: 'Luz plena 9m + penumbra 9m por 6h' },
  { id: 'g_lanterna_furta', name: 'Lanterna Furta-Fogo', category: 'gear', subcat: 'Aventura', slotType: 'hand', weight: 1, cost: '10 PO', props: 'Cone de 18m de luz plena por 6h' },
  { id: 'g_caixa_fogo', name: 'Caixa de Fogo', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0.5, cost: '5 PP', props: 'Pederneira e isca para acender fogo' },
  { id: 'g_racao', name: 'Ração de Viagem (1 dia)', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 1, cost: '5 PP', props: 'Alimento seco para 1 dia' },
  { id: 'g_cantil', name: 'Cantil', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 2.5, cost: '2 PP', props: 'Armazena 2 litros de líquido' },
  { id: 'g_saco_dormir', name: 'Saco de Dormir', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 3.5, cost: '1 PO', props: 'Essencial para descanso longo ao ar livre' },
  { id: 'g_tenda', name: 'Tenda (2 pessoas)', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 10, cost: '2 PO', props: 'Abrigo portátil de lona' },
  { id: 'g_kit_curandeiro', name: 'Kit de Curandeiro', category: 'gear', subcat: 'Kit / Ferramenta', slotType: 'bag', weight: 1.5, cost: '5 PO', props: '10 usos • Estabiliza criatura com 0 PV sem teste' },
  { id: 'g_kit_escalada', name: 'Kit de Escalada', category: 'gear', subcat: 'Kit / Ferramenta', slotType: 'bag', weight: 6, cost: '25 PO', props: 'Pítons, arreio, luvas e botas com travas' },
  { id: 'g_ferramentas_ladrao', name: 'Ferramentas de Ladrão', category: 'gear', subcat: 'Kit / Ferramenta', slotType: 'bag', weight: 0.5, cost: '25 PO', props: 'Gazuas, lima e espelho para fechaduras e armadilhas' },
  { id: 'g_kit_herbalismo', name: 'Kit de Herbalismo', category: 'gear', subcat: 'Kit / Ferramenta', slotType: 'bag', weight: 1.5, cost: '5 PO', props: 'Permite preparar antídotos e poções de cura' },
  { id: 'g_grimorio', name: 'Grimório', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 1.5, cost: '50 PO', props: '100 páginas em branco para magias' },
  { id: 'g_estrepes', name: 'Estrepes (Bolsa com 20)', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 1, cost: '1 PO', props: 'Cobre 1,5m² • CD 15 DES ou 1 perfurante e para' },
  { id: 'g_esferas', name: 'Esferas de Metal (1.000)', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 1, cost: '1 PO', props: 'Cobre 3m² • CD 10 DES ou cai prostrado' },
  { id: 'g_algemas', name: 'Algemas', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 3, cost: '2 PO', props: 'CD 20 DES para escapar ou FOR para quebrar' },
  { id: 'g_luneta', name: 'Luneta', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0.5, cost: '1.000 PO', props: 'Amplia objetos distantes em 2x' },
  { id: 'g_corrente', name: 'Corrente (3m)', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 5, cost: '5 PO', props: '10 PV • CD 20 FOR para romper' },
  { id: 'g_espelho_aco', name: 'Espelho de Aço', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 0.25, cost: '5 PO', props: 'Útil para espiar esquinas e criaturas petrificantes' },
  { id: 'g_pitons', name: 'Martelo e Pítons (10)', category: 'gear', subcat: 'Aventura', slotType: 'bag', weight: 2.5, cost: '1,5 PO', props: 'Fixação em pedra e travamento de portas' },
  { id: 'g_kit_explorador', name: 'Pacote de Explorador', category: 'gear', subcat: 'Pacote', slotType: 'bag', weight: 29, cost: '10 PO', props: 'Mochila, saco de dormir, caixa de fogo, 10 tochas, 10 rações, cantil, corda 15m' },
  { id: 'g_kit_masmorra', name: 'Pacote de Aventureiro (Masmorra)', category: 'gear', subcat: 'Pacote', slotType: 'bag', weight: 30, cost: '12 PO', props: 'Mochila, pé de cabra, martelo, 10 pítons, 10 tochas, caixa de fogo, 10 rações, cantil, corda 15m' }
];

export function getCustomCatalogItems() {
  if (!Array.isArray(state.customCatalog)) {
    state.customCatalog = [];
  }
  return state.customCatalog;
}

export function getAllCatalogItems() {
  return [...DND_CATALOG_ITEMS, ...getCustomCatalogItems()];
}

export function ensureEquipmentMap(pin) {
  if (!pin.equipment || typeof pin.equipment !== 'object') {
    pin.equipment = { ...DEFAULT_EQUIPMENT_MAP };
  } else {
    for (const key of Object.keys(DEFAULT_EQUIPMENT_MAP)) {
      if (pin.equipment[key] === undefined) pin.equipment[key] = null;
    }
  }
  return pin.equipment;
}

/**
 * Retorna a chave do slot do corpo em que o item está encaixado (ou null).
 */
export function getItemBodySlot(pin, itemId) {
  const eq = ensureEquipmentMap(pin);
  for (const s of BODY_SLOTS) {
    if (eq[s.key] && eq[s.key] === itemId) return s.key;
  }
  return null;
}

/**
 * Um item está equipado se estiver no Corpo Humano OU marcado como equipado na mochila.
 */
export function isItemEquipped(pin, item) {
  if (!item) return false;
  if (getItemBodySlot(pin, item.id)) return true;
  return Boolean(item.equipped);
}

/**
 * Verifica se o item pode gerar botão de Atacar / Usar com rolagem.
 */
export function canItemAttack(item) {
  if (!item) return false;
  if (item.category === 'weapon') return true;
  if (item.damage && String(item.damage).trim()) return true;
  if (item.attackFormula && String(item.attackFormula).trim()) return true;
  return false;
}

/**
 * Converte um item do catálogo em instância independente para a mochila do jogador.
 */
export function createBagItemFromCatalog(catItem) {
  return {
    id: 'item_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    catalogId: catItem.id || null,
    name: catItem.name || 'Item',
    category: catItem.category || 'gear',
    subcat: catItem.subcat || '',
    slotType: catItem.slotType || 'bag',
    qty: 1,
    weight: Number(catItem.weight) || 0,
    cost: catItem.cost || '',
    damage: catItem.damage || '',
    damageType: catItem.damageType || '',
    attackAbility: catItem.attackAbility || (catItem.category === 'weapon' ? 'str' : 'none'),
    attackBonus: Number(catItem.attackBonus) || 0,
    proficient: catItem.proficient !== false,
    acBase: catItem.acBase ? Number(catItem.acBase) : 0,
    acBonus: catItem.acBonus ? Number(catItem.acBonus) : 0,
    armorType: catItem.armorType || '',
    props: catItem.props || '',
    equipped: false,
    isCustom: Boolean(catItem.isCustom)
  };
}

/**
 * Sugere o melhor slot livre do Corpo Humano para o item.
 */
export function getPreferredSlotForItem(pin, item) {
  const eq = ensureEquipmentMap(pin);
  const st = item.slotType || 'bag';

  if (st === 'hand' || st === 'rightHand') {
    if (!eq.rightHand) return 'rightHand';
    if (!eq.leftHand) return 'leftHand';
    return 'rightHand';
  }
  if (st === 'leftHand') {
    if (!eq.leftHand) return 'leftHand';
    if (!eq.rightHand) return 'rightHand';
    return 'leftHand';
  }
  if (st === 'body' || st === 'head' || st === 'legs' || st === 'clothes') {
    return st;
  }
  if (st === 'accessory') {
    if (!eq.acc1) return 'acc1';
    if (!eq.acc2) return 'acc2';
    if (!eq.acc3) return 'acc3';
    return 'acc1';
  }
  return null;
}

/**
 * Encaixa um item da mochila em um slot do Corpo Humano (marca automaticamente como equipado).
 */
export function equipItemToBodySlot(pin, itemId, slotKey) {
  const eq = ensureEquipmentMap(pin);
  const items = pin.bag?.items || [];
  const item = items.find((it) => it.id === itemId);
  if (!item) return false;

  // Se o item já estava em outro slot do corpo, libera o anterior
  const prevSlot = getItemBodySlot(pin, itemId);
  if (prevSlot && prevSlot !== slotKey) {
    eq[prevSlot] = null;
  }

  // Se já havia outro item ocupando esse slot, devolve para a mochila como não-equipado
  const displacedId = eq[slotKey];
  if (displacedId && displacedId !== itemId) {
    const displaced = items.find((it) => it.id === displacedId);
    if (displaced) displaced.equipped = false;
  }

  eq[slotKey] = itemId;
  item.equipped = true;
  return true;
}

/**
 * Remove um item do slot do Corpo Humano (devolve desequipado para a mochila).
 */
export function unequipBodySlot(pin, slotKey) {
  const eq = ensureEquipmentMap(pin);
  const itemId = eq[slotKey];
  if (!itemId) return;
  eq[slotKey] = null;
  const item = (pin.bag?.items || []).find((it) => it.id === itemId);
  if (item) item.equipped = false;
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
  return n >= 0 ? '+' + n : String(n);
}

/**
 * Calcula automaticamente a fórmula de ataque e dano de um item equipado com base na Ficha 5e.
 */
export function computeItemAttackStats(item, pin) {
  const sheet = pin.sheet || {};
  const ab = sheet.abilities || {};
  const strMod = calcMod(ab.str ?? 10);
  const dexMod = calcMod(ab.dex ?? 10);
  const pb = calcProfBonus(sheet.level || 1);
  const magicBonus = Number(item.attackBonus) || 0;
  const abKey = item.attackAbility || (item.category === 'weapon' ? 'str' : 'none');

  // Consumível / item sem teste de ataque (ex.: Poção de Cura 2d4+2)
  if (abKey === 'none') {
    return {
      isPureEffect: true,
      attackFormula: '',
      damageFormula: (item.damage || '').trim(),
      damageLabel: [item.damage, item.damageType].filter(Boolean).join(' '),
      summary: [item.damage, item.damageType].filter(Boolean).join(' ')
    };
  }

  let usedMod = strMod;
  let abTag = 'FOR';
  if (abKey === 'dex') {
    usedMod = dexMod;
    abTag = 'DES';
  } else if (abKey === 'finesse') {
    if (dexMod > strMod) {
      usedMod = dexMod;
      abTag = 'DES';
    } else {
      usedMod = strMod;
      abTag = 'FOR';
    }
  } else if (abKey === 'int' || abKey === 'wis' || abKey === 'cha' || abKey === 'con') {
    usedMod = calcMod(ab[abKey] ?? 10);
    abTag = abKey.toUpperCase();
  }

  const profAdd = item.proficient !== false ? pb : 0;
  const toHit = usedMod + profAdd + magicBonus;
  const attackFormula = '1d20' + (toHit === 0 ? '' : fmtSigned(toHit));

  let damageFormula = '';
  const rawDmg = (item.damage || '').trim();
  if (rawDmg) {
    const dmgMod = usedMod + magicBonus;
    if (/^\d+$/.test(rawDmg)) {
      damageFormula = String(Math.max(1, Number(rawDmg) + dmgMod));
    } else if (/[+-]\d+$/.test(rawDmg)) {
      damageFormula = dmgMod === 0 ? rawDmg : rawDmg + fmtSigned(dmgMod);
    } else {
      damageFormula = dmgMod === 0 ? rawDmg : rawDmg + fmtSigned(dmgMod);
    }
  }

  const dmgPart = damageFormula
    ? damageFormula + (item.damageType ? ' ' + item.damageType : '')
    : item.damageType || '';

  return {
    isPureEffect: false,
    abTag,
    toHit,
    attackFormula,
    damageFormula,
    damageLabel: dmgPart,
    summary: attackFormula + (dmgPart ? ' • ' + dmgPart : '')
  };
}

/**
 * Calcula a CA sugerida somando Armadura + Escudo + Acessórios/Equipamentos com bônus de CA.
 */
export function computeEquippedAc(pin) {
  const items = (pin.bag?.items || []).filter((it) => isItemEquipped(pin, it));
  const dexMod = calcMod(pin.sheet?.abilities?.dex ?? 10);

  let armorItem = null;
  let bonusAc = 0;

  items.forEach((it) => {
    if (it.acBase > 0 && (!armorItem || it.acBase > armorItem.acBase)) {
      armorItem = it;
    }
    if (it.acBonus) {
      bonusAc += Number(it.acBonus) || 0;
    }
  });

  let baseAc = 10 + dexMod;
  if (armorItem) {
    if (armorItem.armorType === 'heavy') {
      baseAc = armorItem.acBase;
    } else if (armorItem.armorType === 'medium') {
      baseAc = armorItem.acBase + Math.min(2, dexMod);
    } else {
      baseAc = armorItem.acBase + dexMod;
    }
  }

  return {
    total: baseAc + bonusAc,
    hasArmorOrBonus: Boolean(armorItem || bonusAc !== 0),
    armorName: armorItem ? armorItem.name : 'Sem armadura',
    bonusAc
  };
}

/**
 * Dispara o ataque (ou uso com dados) de um item equipado direto no Chat & Dados 3D.
 */
export function triggerEquippedItemAttack(pin, item) {
  const stats = computeItemAttackStats(item, pin);
  const slotKey = getItemBodySlot(pin, item.id);
  const slotTag = slotKey ? ' [' + SLOT_LABELS[slotKey] + ']' : ' [Equipado]';
  const label = item.name + slotTag;

  if (stats.isPureEffect && stats.damageFormula) {
    const res = rollFormulaToChat({
      speaker: pin.name || 'Personagem',
      color: pin.color || '#2563eb',
      label: label + (item.damageType ? ' (' + item.damageType + ')' : ''),
      formula: stats.damageFormula
    });
    if (!res) showToast('Fórmula de dado inválida neste item.', 'error');
    return;
  }

  rollMacroToChat(
    pin.name || 'Personagem',
    {
      name: label,
      formula: stats.attackFormula,
      damage: stats.damageFormula || item.damageType || ''
    },
    { color: pin.color || '#2563eb' }
  );
}

/**
 * Abre o modal do "Catálogo de Armas e Itens" com:
 * - Armas (37) | Armaduras (13) | Vestuário & Acessórios | Aventura & Consumíveis | Itens Criados (Mestre)
 */
let activeCatalogCleanup = null;

function getOrCreateCatalogPopupRoot() {
  let el = document.getElementById('catalog-popup');
  if (!el) {
    el = document.createElement('div');
    el.id = 'catalog-popup';
    el.className = 'catalog-popup hidden';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  }
  return el;
}

export function openCatalogModal({
  pin = null,
  board = null,
  initialTab = 'weapon',
  onAddToBag = null
} = {}) {
  if (activeCatalogCleanup) activeCatalogCleanup();
  const root = getOrCreateCatalogPopupRoot();

  const isGM = state.role === 'gm';
  let activeTab = initialTab || 'weapon';
  let searchTerm = '';
  let weaponSubFilter = 'all';

  // Se o Mestre abriu o catálogo fora de uma ficha, permite escolher para qual jogador entregar
  const scene = getActiveScene();
  const scenePlayers = (scene?.pins || []).filter(
    (p) => p.type === 'player' || (p.type === 'npc' && p.roleTag === 'player')
  );
  let targetPin = pin || (scenePlayers.length === 1 ? scenePlayers[0] : null);

  root.classList.remove('minimized');
  root.innerHTML = `
    <div class="modal-card catalog-popup-card">
      <div class="pin-viewer-header player-hub-header" id="cat-drag-handle" title="Arraste para mover o catálogo">
        <div class="pin-avatar doc-avatar">
          <span class="pin-avatar-svg" style="color:var(--accent-bright)">${getUiIcon('swords', 24)}</span>
        </div>
        <div class="pin-viewer-title">
          <h3>Catálogo de Armas e Itens</h3>
          <div class="pin-badges">
            <span class="mini-badge">D&D 5e (2014)</span>
            <span class="mini-badge" id="cat-target-badge"></span>
          </div>
        </div>
        <div class="player-hub-win-controls">
          <button type="button" class="mini-btn" id="cat-minimize" title="Minimizar / Expandir">${getUiIcon('minus', 14)}</button>
          <button type="button" class="mini-btn" id="cat-close-top" title="Fechar">${getUiIcon('close', 14)}</button>
        </div>
      </div>
      ${
        !pin && isGM && scenePlayers.length > 0
          ? `<div class="cat-gm-target-row">
               <span class="hint-text">Enviar itens adicionados para:</span>
               <select id="cat-target-select" class="modal-select">
                 ${scenePlayers
                   .map(
                     (p) =>
                       '<option value="' +
                       p.id +
                       '"' +
                       (targetPin && targetPin.id === p.id ? ' selected' : '') +
                       '>' +
                       (p.name || 'Jogador') +
                       '</option>'
                   )
                   .join('')}
               </select>
             </div>`
          : ''
      }

      <div class="catalog-tabs" role="tablist">
        <button type="button" class="modal-tab" data-cat="weapon">Armas</button>
        <button type="button" class="modal-tab" data-cat="armor">Armaduras</button>
        <button type="button" class="modal-tab" data-cat="wearable">Vestuário & Acessórios</button>
        <button type="button" class="modal-tab" data-cat="gear">Aventura</button>
        <button type="button" class="modal-tab" data-cat="custom">${getUiIcon('plus', 12)}<span>Itens Criados</span></button>
      </div>

      <div class="catalog-toolbar" id="cat-toolbar">
        <input type="text" id="cat-search-input" class="modal-input" placeholder="Buscar por nome, dano ou propriedade (ex.: Acuidade, 1d8, Poção)..." />
        <select id="cat-weapon-filter" class="modal-select">
          <option value="all">Todas as Armas</option>
          <option value="Simples Corpo-a-Corpo">Simples Corpo-a-Corpo</option>
          <option value="Simples à Distância">Simples à Distância</option>
          <option value="Marcial Corpo-a-Corpo">Marciais Corpo-a-Corpo</option>
          <option value="Marcial à Distância">Marciais à Distância</option>
        </select>
      </div>

      <div class="modal-scroll-body catalog-scroll-body">
        <div id="cat-gm-creator" class="cat-gm-creator hidden"></div>
        <div id="cat-items-grid" class="catalog-items-grid"></div>
      </div>

      <div class="modal-actions modal-actions-spread">
        <span class="hint-text" id="cat-count-hint"></span>
        <button type="button" class="btn btn-primary btn-sm" id="cat-close-btn">Fechar</button>
      </div>
    </div>
  `;

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  const targetBadge = document.getElementById('cat-target-badge');
  const syncTargetBadge = () => {
    targetBadge.textContent = targetPin
      ? 'Mochila: ' + (targetPin.name || 'Jogador')
      : isGM
      ? 'Modo Consulta / Criação do Mestre'
      : 'Sem personagem selecionado';
  };
  syncTargetBadge();

  const targetSel = document.getElementById('cat-target-select');
  if (targetSel) {
    targetSel.onchange = () => {
      targetPin = scenePlayers.find((p) => p.id === targetSel.value) || null;
      syncTargetBadge();
    };
  }

  const searchInput = document.getElementById('cat-search-input');
  const weaponFilter = document.getElementById('cat-weapon-filter');
  const gridEl = document.getElementById('cat-items-grid');
  const gmCreatorEl = document.getElementById('cat-gm-creator');
  const countHint = document.getElementById('cat-count-hint');

  const renderGmCreator = () => {
    if (activeTab !== 'custom' || !isGM) {
      gmCreatorEl.classList.add('hidden');
      gmCreatorEl.innerHTML = '';
      return;
    }

    gmCreatorEl.classList.remove('hidden');
    gmCreatorEl.innerHTML = `
      <div class="dnd-card cat-create-card">
        <div class="dnd-card-title">${getUiIcon('plus', 14)}<span>Criar Novo Item Personalizado (Mestre)</span></div>
        <div class="field-grid-2">
          <label class="field">
            <span>Nome do Item</span>
            <input class="modal-input" id="cc-name" type="text" placeholder="Ex.: Espada Flamejante +1 / Anel de Proteção" />
          </label>
          <label class="field">
            <span>Tipo / Categoria</span>
            <select class="modal-select" id="cc-category">
              <option value="weapon">Arma</option>
              <option value="armor">Armadura / Escudo</option>
              <option value="wearable">Vestuário / Acessório</option>
              <option value="gear">Aventura / Consumível</option>
            </select>
          </label>
          <label class="field">
            <span>Espaço no Corpo</span>
            <select class="modal-select" id="cc-slot">
              <option value="hand">Mão Direita ou Esquerda</option>
              <option value="body">Corpo (Armadura)</option>
              <option value="head">Cabeça</option>
              <option value="legs">Pernas</option>
              <option value="clothes">Roupa</option>
              <option value="accessory">Acessório (1, 2 ou 3)</option>
              <option value="bag">Apenas Mochila</option>
            </select>
          </label>
          <label class="field">
            <span>Atributo de Ataque</span>
            <select class="modal-select" id="cc-ability">
              <option value="str">Força (FOR)</option>
              <option value="dex">Destreza (DES)</option>
              <option value="finesse">Acuidade (maior FOR/DES)</option>
              <option value="int">Inteligência (INT)</option>
              <option value="wis">Sabedoria (SAB)</option>
              <option value="cha">Carisma (CAR)</option>
              <option value="none">Sem teste de ataque (só dado/efeito)</option>
            </select>
          </label>
        </div>

        <div class="cat-create-grid-4">
          <label class="field">
            <span>Dano / Dado</span>
            <input class="modal-input" id="cc-damage" type="text" placeholder="Ex.: 1d8+1d6" />
          </label>
          <label class="field">
            <span>Tipo de Dano</span>
            <input class="modal-input" id="cc-dmgtype" type="text" placeholder="Ex.: Fogo / Cortante" />
          </label>
          <label class="field">
            <span>Bônus Atq/Dano</span>
            <input class="modal-input" id="cc-atkbonus" type="number" value="0" min="-5" max="10" />
          </label>
          <label class="field">
            <span>Bônus CA / Base</span>
            <input class="modal-input" id="cc-acbonus" type="number" value="0" min="0" max="25" placeholder="Ex.: 1 ou 16" />
          </label>
        </div>

        <div class="cat-create-grid-3">
          <label class="field">
            <span>Peso (kg)</span>
            <input class="modal-input" id="cc-weight" type="number" min="0" step="0.1" value="1" />
          </label>
          <label class="field">
            <span>Preço</span>
            <input class="modal-input" id="cc-cost" type="text" placeholder="Ex.: 250 PO" />
          </label>
          <label class="field">
            <span>Propriedades / Efeito</span>
            <input class="modal-input" id="cc-props" type="text" placeholder="Ex.: Mágico, Brilha no escuro" />
          </label>
        </div>

        <div class="btn-row" style="justify-content:flex-end;">
          <button type="button" class="btn btn-primary btn-sm" id="cc-btn-save">${getUiIcon('plus', 13)}<span>Salvar em Itens Criados</span></button>
        </div>
      </div>
    `;

    const catSel = document.getElementById('cc-category');
    const slotSel = document.getElementById('cc-slot');
    const abSel = document.getElementById('cc-ability');
    catSel.onchange = () => {
      if (catSel.value === 'weapon') {
        slotSel.value = 'hand';
        abSel.value = 'str';
      } else if (catSel.value === 'armor') {
        slotSel.value = 'body';
        abSel.value = 'none';
      } else if (catSel.value === 'wearable') {
        slotSel.value = 'accessory';
        abSel.value = 'none';
      } else {
        slotSel.value = 'bag';
        abSel.value = 'none';
      }
    };

    document.getElementById('cc-btn-save').onclick = () => {
      const name = document.getElementById('cc-name').value.trim();
      if (!name) {
        showToast('Digite o nome do item personalizado.', 'error');
        return;
      }
      const category = catSel.value;
      const acNum = Math.max(0, Number(document.getElementById('cc-acbonus').value) || 0);
      const isArmorBase = category === 'armor' && slotSel.value === 'body' && acNum >= 10;

      const created = {
        id: 'custom_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
        name,
        category,
        subcat: 'Item do Mestre',
        slotType: slotSel.value,
        damage: document.getElementById('cc-damage').value.trim(),
        damageType: document.getElementById('cc-dmgtype').value.trim(),
        attackAbility: abSel.value,
        attackBonus: Number(document.getElementById('cc-atkbonus').value) || 0,
        acBase: isArmorBase ? acNum : 0,
        acBonus: isArmorBase ? 0 : acNum,
        armorType: isArmorBase ? 'light' : slotSel.value === 'hand' && acNum > 0 ? 'shield' : '',
        weight: Math.max(0, Number(document.getElementById('cc-weight').value) || 0),
        cost: document.getElementById('cc-cost').value.trim() || '—',
        props: document.getElementById('cc-props').value.trim(),
        isCustom: true
      };

      addCustomCatalogItem(created);
      showToast('Item "' + name + '" criado e disponível na aba Itens Criados!');
      renderGmCreator();
      renderCatalogList();
    };
  };

  const renderCatalogList = () => {
    weaponFilter.style.display = activeTab === 'weapon' ? '' : 'none';

    const sourceList =
      activeTab === 'custom'
        ? getCustomCatalogItems()
        : DND_CATALOG_ITEMS.filter((it) => it.category === activeTab);

    const q = searchTerm.trim().toLowerCase();
    const filtered = sourceList.filter((it) => {
      if (activeTab === 'weapon' && weaponSubFilter !== 'all' && it.subcat !== weaponSubFilter) {
        return false;
      }
      if (!q) return true;
      const hay = [it.name, it.subcat, it.damage, it.damageType, it.props, it.cost]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });

    countHint.textContent = filtered.length + ' ' + (filtered.length === 1 ? 'item encontrado' : 'itens encontrados');
    gridEl.innerHTML = '';

    if (!filtered.length) {
      gridEl.innerHTML =
        activeTab === 'custom'
          ? '<p class="hint-text">Nenhum item criado pelo Mestre ainda.' +
            (isGM ? ' Use o formulário acima para criar itens exclusivos da campanha.' : '') +
            '</p>'
          : '<p class="hint-text">Nenhum item encontrado para essa busca.</p>';
      return;
    }

    filtered.forEach((it) => {
      const card = document.createElement('div');
      card.className = 'catalog-item-card';

      const statsBadges = [];
      if (it.damage) {
        const bonusTxt = it.attackBonus ? (it.attackBonus > 0 ? ' (+' + it.attackBonus + ')' : ' (' + it.attackBonus + ')') : '';
        statsBadges.push(it.damage + bonusTxt + (it.damageType ? ' ' + it.damageType : ''));
      }
      if (it.acBase) statsBadges.push('CA ' + it.acBase);
      if (it.acBonus) statsBadges.push('+' + it.acBonus + ' CA');
      if (it.weight > 0) statsBadges.push(String(it.weight).replace('.', ',') + ' kg');
      if (it.cost && it.cost !== '—') statsBadges.push(it.cost);

      card.innerHTML = `
        <div class="catalog-item-main">
          <div class="catalog-item-head">
            <strong class="catalog-item-name"></strong>
            <span class="mini-badge catalog-subcat"></span>
          </div>
          <div class="catalog-item-stats"></div>
          <p class="catalog-item-props"></p>
        </div>
        <div class="catalog-item-actions">
          <button type="button" class="btn btn-primary btn-sm cat-add-btn">${getUiIcon('plus', 12)}<span>Mochila</span></button>
          ${
            activeTab === 'custom' && isGM
              ? '<button type="button" class="mini-btn cat-del-custom" title="Excluir do catálogo">' + getUiIcon('trash', 12) + '</button>'
              : ''
          }
        </div>
      `;

      card.querySelector('.catalog-item-name').textContent = it.name;
      card.querySelector('.catalog-subcat').textContent = it.subcat || 'Item';
      const statsEl = card.querySelector('.catalog-item-stats');
      statsBadges.forEach((txt) => {
        const sp = document.createElement('span');
        sp.className = 'cat-stat-pill';
        sp.textContent = txt;
        statsEl.appendChild(sp);
      });
      const propsEl = card.querySelector('.catalog-item-props');
      if (it.props && it.props !== '—') {
        propsEl.textContent = it.props;
      } else {
        propsEl.style.display = 'none';
      }

      const addBtn = card.querySelector('.cat-add-btn');
      if (!targetPin && !onAddToBag) {
        addBtn.disabled = true;
        addBtn.title = 'Crie ou selecione um personagem no mapa para enviar à mochila';
      }
      addBtn.onclick = () => {
        const bagItem = createBagItemFromCatalog(it);
        if (onAddToBag) {
          onAddToBag(bagItem);
        } else if (targetPin) {
          if (!targetPin.bag) targetPin.bag = { coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, items: [] };
          if (!Array.isArray(targetPin.bag.items)) targetPin.bag.items = [];
          targetPin.bag.items.push(bagItem);
          window.dispatchEvent(
            new CustomEvent('vtt:bag-updated', {
              detail: { sceneId: scene?.id, pinId: targetPin.id }
            })
          );
          if (board) board.requestRender();
        }
        showToast('"' + it.name + '" adicionado à mochila!');
      };

      const delBtn = card.querySelector('.cat-del-custom');
      if (delBtn) {
        delBtn.onclick = async () => {
          const ok = await showModalConfirm({
            title: 'Remover Item Criado',
            message: 'Excluir "' + it.name + '" da aba Itens Criados?',
            confirmText: 'Excluir'
          });
          if (ok) {
            removeCustomCatalogItem(it.id);
            renderCatalogList();
          }
        };
      }

      gridEl.appendChild(card);
    });
  };

  root.querySelectorAll('.catalog-tabs .modal-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.cat === activeTab);
    btn.onclick = () => {
      activeTab = btn.dataset.cat;
      root.querySelectorAll('.catalog-tabs .modal-tab').forEach((b) => b.classList.toggle('active', b === btn));
      renderGmCreator();
      renderCatalogList();
    };
  });

  searchInput.oninput = () => {
    searchTerm = searchInput.value;
    renderCatalogList();
  };
  weaponFilter.onchange = () => {
    weaponSubFilter = weaponFilter.value;
    renderCatalogList();
  };

    renderGmCreator();
  renderCatalogList();

  // Posiciona ao lado da ficha (se estiver aberta) ou centralizado sem travar o mapa
  const positionCatalog = () => {
    const isSmall = window.innerWidth <= 640;
    const popW = root.offsetWidth || Math.min(isSmall ? window.innerWidth - 16 : 600, window.innerWidth - 20);
    const popH = root.offsetHeight || Math.min(580, window.innerHeight - 82);

    let initLeft = Math.round((window.innerWidth - popW) / 2);
    let initTop = 68;

    const hubEl = document.getElementById('player-hub-popup');
    if (!isSmall && hubEl && !hubEl.classList.contains('hidden')) {
      const hubRect = hubEl.getBoundingClientRect();
      if (hubRect.left > window.innerWidth * 0.42) {
        initLeft = 16;
      } else {
        initLeft = window.innerWidth - popW - 16;
      }
    }

    const maxL = Math.max(8, window.innerWidth - popW - 8);
    const maxT = Math.max(60, window.innerHeight - popH - 12);
    root.style.left = Math.max(8, Math.min(maxL, Math.round(initLeft))) + 'px';
    root.style.top = Math.max(60, Math.min(maxT, Math.round(initTop))) + 'px';
  };
  positionCatalog();

  // Arraste fluido pelo cabeçalho (PC, tablet e celular)
  const dragHandle = document.getElementById('cat-drag-handle');
  let dragging = false;
  let dragOffX = 0;
  let dragOffY = 0;

  const onDragStart = (e) => {
    if (e.target.closest('button') || e.target.closest('input') || e.target.closest('select')) return;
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
    root.style.left = Math.max(8, Math.min(maxL, Math.round(e.clientX - dragOffX))) + 'px';
    root.style.top = Math.max(60, Math.min(maxT, Math.round(e.clientY - dragOffY))) + 'px';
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
    root.style.left = Math.max(8, Math.min(maxL, Math.round(curL))) + 'px';
    root.style.top = Math.max(60, Math.min(maxT, Math.round(curT))) + 'px';
  };

  dragHandle.addEventListener('pointerdown', onDragStart);
  dragHandle.addEventListener('pointermove', onDragMove);
  dragHandle.addEventListener('pointerup', onDragEnd);
  dragHandle.addEventListener('pointercancel', onDragEnd);
  window.addEventListener('resize', clampOnResize);

  const minBtn = document.getElementById('cat-minimize');
  minBtn.onclick = () => {
    const minimized = root.classList.toggle('minimized');
    minBtn.innerHTML = getUiIcon(minimized ? 'plus' : 'minus', 14);
    minBtn.title = minimized ? 'Expandir catálogo' : 'Minimizar catálogo';
    clampOnResize();
  };

  const close = () => {
    window.removeEventListener('resize', clampOnResize);
    root.classList.add('hidden');
    root.classList.remove('minimized');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
    if (activeCatalogCleanup === close) activeCatalogCleanup = null;
  };
  activeCatalogCleanup = close;

  document.getElementById('cat-close-btn').onclick = close;
  document.getElementById('cat-close-top').onclick = close;
}
// FIM DO CATALOG.JS

