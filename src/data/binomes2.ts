// Binômes, décembre 2026 : 18 cartes de deux factions (3 par paire) qui relient les plans des factions plutôt que d'être
// fortes partout. Proposées par Claude le 03/12, validées et retouchées par Nathan le 06/12 (tableur « Nouveaux binômes »).
// Comme pour la vague 3, le Moral indiqué inclut le +1 de l'équilibrage 8 : reg() retire 1, applyBalance8 le rajoute.
// Les champs spéciaux sont lus par le moteur ; les textes sont dans src/i18n/binomes2.fr.ts.
import type { CardDef } from '../engine/types';

type Def = Omit<CardDef, 'id'>;
type F = CardDef['faction'];

const reg = (faction: F, niveau: number, cout: number, slot: CardDef['slotType'] | CardDef['slotTypes'], types: string[],
  [atk, end, arm, ini, mor]: number[], extra: Partial<CardDef> = {}): Def => ({
  cardType: 'Regiment', faction, niveau, cout, ...(Array.isArray(slot) ? { slotTypes: slot } : { slotType: slot }), types,
  atk, end, arm, ini, mor: mor! - 1, keywords: [], ...extra,
});
const lead = (faction: F, niveau: number, cout: number, extra: Partial<CardDef> = {}): Def => ({
  cardType: 'Leader', faction, niveau, cout, bonusAtk: 0, bonusArm: 0, bonusIni: 0, bonusMor: 0, ...extra,
});
const tac = (faction: F, niveau: number, cout: number, targetRule: CardDef['targetRule'], effect: string, extra: Partial<CardDef> = {}): Def => ({
  cardType: 'Tactique', faction, niveau, cout, targetRule, effect, ...extra,
});
const EE = { factions: ['empire', 'elfe'] } as Partial<CardDef>;
const ED = { factions: ['empire', 'demons'] } as Partial<CardDef>;
const EN = { factions: ['empire', 'nomades'] } as Partial<CardDef>;
const LD = { factions: ['elfe', 'demons'] } as Partial<CardDef>;
const LN = { factions: ['elfe', 'nomades'] } as Partial<CardDef>;
const DN = { factions: ['demons', 'nomades'] } as Partial<CardDef>;

const DEFS: Record<string, Def> = {
  // ----- Empire + Elfes -----
  fauconnier_marche: reg('empire', 2, 2, 'isole', ['Humain', 'Elfe', 'Archer'], [0, 30, 0, 25, 6], { ...EE, preyOnLeaderAttach: true }),
  hymne_ligne: tac('empire', 2, 1, 'none', 'hymneLigne', { ...EE }),
  intendante_sources: lead('empire', 3, 1, { ...EE, typesRequiredAny: ['Empire', 'Elfe'], healSpreadsToRow: true }),
  // ----- Empire + Démons -----
  conscrits_pacte: reg('empire', 1, 1, 'avant', ['Humain', 'Empire', 'Recrue'], [8, 30, 0, 10, 6], { ...ED, formationAtkPerEmpireNeighbor: 5, sacrificeGivesFormationAtk: 5 }),
  chapelain_banniere: lead('empire', 3, 1, { ...ED, typesRequiredAny: ['Empire', 'Démon'], moralToCarriersOnCardLassitude: 1, sacrificeGivesEmpire: true }),
  serment_sang: tac('empire', 2, 0, 'allie-avec-leader-puis-allie', 'sermentSang', { ...ED, lassitudeCost: 2 }),
  // ----- Empire + Nomades -----
  sergent_oasis: reg('empire', 1, 1, 'avant', ['Humain', 'Empire', 'Nomade', 'Recrue'], [8, 25, 0, 22, 6], { ...EN }),
  escadron_sables: reg('empire', 3, 4, 'avant', ['Humain', 'Empire', 'Nomade', 'Monté'], [18, 40, 5, 30, 8], { ...EN, keywords: ['Pillage 1'], pillageAuraMounted: 1 }),
  ordre_requisition: tac('empire', 2, 1, 'none', 'requisition', { ...EN }),
  // ----- Elfes + Démons -----
  pousse_abime: reg('elfe', 1, 1, 'avant', ['Élémentaux', 'Démon'], [5, 25, 0, 5, 5], { ...LD, growthLevel: true }),
  arbre_pendus: reg('elfe', 3, 3, 'arriere', ['Élémentaux', 'Démon'], [5, 50, 5, 5, 8], { ...LD, healOnOwnSacrificePerElemental: { end: 10, mor: 1 } }),
  oracle_epines: reg('elfe', 2, 2, 'arriere', ['Elfe', 'Démon', 'Magicien'], [5, 30, 0, 15, 6], { ...LD, keywords: ['Distance'], tacticDiscountOnCardLassitude: 1 }),
  // ----- Elfes + Nomades -----
  rabatteur_oasis: reg('elfe', 1, 1, 'avant', ['Elfe', 'Nomade', 'Recrue'], [8, 20, 0, 28, 5], { ...LN }),
  pisteuse_dunes: reg('elfe', 2, 2, 'arriere', ['Elfe', 'Nomade', 'Archer'], [10, 25, 0, 30, 6], { ...LN, keywords: ['Distance'], replayArrivalsOnPreyDeath: true }),
  presage_sables: tac('elfe', 2, 1, 'none', 'presage', { ...LN }),
  // ----- Démons + Nomades -----
  offrande_desert: tac('demons', 2, 1, 'allie-quelconque', 'offrandeDesert', { ...DN }),
  djinn_pactes: reg('demons', 3, 3, 'isole', ['Démon', 'Nomade', 'Magicien'], [0, 30, 0, 10, 7], { ...DN, vieTours: 4, millOnCardLassitude: 1 }),
  basilic_charniers: reg('demons', 4, 5, 'avant', ['Basilic', 'Démon'], [20, 50, 5, 10, 9], { ...DN, keywords: ['Effrayant 1'], sacrificeMinLevel: 1, sacrificeReplaysArrival: true }),
};

export const BINOMES2: Record<string, CardDef> = Object.fromEntries(Object.entries(DEFS).map(([id, d]) => [id, { id, ...d } as CardDef]));
export const BINOMES2_IDS = Object.keys(BINOMES2);
