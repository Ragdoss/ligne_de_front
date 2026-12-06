// Mode roguelite — prototype de l'acte 1 (03/11/2026), d'après le document « Campagne 5 et mode roguelite » de Nathan.
// Une run : le champion Augustus (Empire), 8 nœuds puis le boss. Après chaque nœud, 1 à 3 options pour le suivant
// (combat, mini-boss, événement, marchand). La lassitude est en partie gardée d'un combat à l'autre (points de vie de la run),
// les cartes peuvent être améliorées ou abîmées définitivement (exemplaire par exemplaire), et l'Essence divine, l'Expérience
// et les Offrandes se gardent entre les runs (méta). Pas encore : Étendards, actes 2-3, achats de méta-progression.
import { COLLECTIBLE } from '../profile/profile';
import { CARDS } from '../data/cards';
import { registerTitanCards } from '../data/titans';
import { CARD_TEXT_FR } from '../i18n/cards.fr';
const cardName = (id: string): string => CARD_TEXT_FR[id]?.name ?? id;
import { nextRandom, seedFrom } from '../engine/rng';
import type { CardDef, Faction, GameState, RunMod } from '../engine/types';
import { DEFAULT_LEVEL_THRESHOLDS, type GameSetup } from '../engine/game';
import { CAMPAIGN_EASE, scenarioGameSetup } from '../campaign/campaign';
import { SCENARIOS } from '../campaign/campaigns';
import { COURONNE_SCENARIOS } from '../campaign/couronne';
import { ELF_SCENARIOS } from '../campaign/elfes';
import { DEMON_SCENARIOS } from '../campaign/demons';
import { ACT2_DECKS, type Act2Deck } from './act2decks';
import { ACT3_DECKS } from './act3decks';
import type { CampaignScenario } from '../campaign/types';
import { keyFor } from '../profile/store';

// ---------- Constantes ----------
/** Seuils de défaite par lassitude, par acte (le joueur et ses adversaires de combat). */
export const ACT_LASSITUDE = [16, 25, 50] as const;
/** Amélioration « Lassitude » : seuil de défaite au plus 20 / 30 / 60. */
const LASSITUDE_UPG_CAP = [4, 5, 10] as const;
export const NODES_PER_ACT = 8;
/** Part de la lassitude de fin de combat gardée (avant Régénération). */
/**
 * Règle de la lassitude gardée (17/11/2026, essai) :
 * - 'niveau' (règle d'origine) : la lassitude gardée est le départ de la jauge du combat ; le niveau de départ suit.
 * - 'seuil' : le joueur commence chaque combat à 0 de lassitude, niveau 1 ; la lassitude gardée (l'épuisement de l'armée)
 *   abaisse d'autant son seuil de défaite. Aide : +1 ressource au premier tour par tranche de 8 d'épuisement.
 */
export let LASSITUDE_RULE: 'niveau' | 'seuil' = 'niveau';
export const setLassitudeRule = (r: 'niveau' | 'seuil') => { LASSITUDE_RULE = r; };
export let FATIGUE_AID_STEP = 8;
/** Seuil de défaite du joueur pour le prochain combat (règle 'seuil' : abaissé par l'épuisement). */
export const fightDefeatAt = (run: RunState) => (LASSITUDE_RULE === 'seuil' ? Math.max(1, defeatAt(run) - run.lassitude) : defeatAt(run));
/** Renfort de l'adversaire selon les niveaux d'avance du joueur au départ (1, 2, 3 et plus). */
export const AHEAD_HELP = ['sentinelle_route', 'mercenaires', 'veterans_louer'];
/** Niveau de départ correspondant à une lassitude. */
export const startLevelOf = (points: number, thr: number[]) => { let l = 1; for (let i = 1; i < thr.length; i++) if (points >= thr[i]!) l = i + 1; return l; };
export let KEEP_SHARE = 0.75;
/** Réglages d'essai (simulation). */
export const setRuleParams = (p: { aidStep?: number; keep?: number }) => { if (p.aidStep) FATIGUE_AID_STEP = p.aidStep; if (p.keep) KEEP_SHARE = p.keep; }; // 05/11/2026 : 75 % (au lieu de 50 %)
const NEVER = 999;
/** Decks adverses de l'acte 1 : les premiers scénarios des campagnes, déjà réglés contre des decks de départ. */
const ACT1_DECKS = ['d1', 'd2', 'e1', 'e2', 'n1', 'n2', 's1', 'cd4'];
const MINIBOSS_DECKS = ['d3', 's2', 'cn5'];
const BOSS_DECKS = ['e2', 's2', 'n3'];

export const PRICES = { carte: 30, carteHaute: 45, retirer: 25, lassitude: 20, ameliorer: 35, etendard: 60 } as const;

// ---------- Étendards (reliques de la run) ----------
export interface Etendard { id: string; name: string; desc: string; risky?: boolean; champion?: ChampionId }
/** Premiers Étendards (document, 04/11/2026) : les neutres et celui de l'Empire ; ceux des autres champions viendront avec eux. */
export const ETENDARDS: Etendard[] = [
  { id: 'tambour', name: 'Tambour de guerre', desc: '+1 ressource au premier tour de chaque combat.' },
  { id: 'dechire', name: 'Étendard déchiré', desc: 'Tes régiments ont +1 Moral.' },
  { id: 'etat_major', name: 'Carte d’état-major', desc: 'Main de départ : 1 carte de plus.' },
  { id: 'sceau', name: 'Sceau impérial', desc: 'Empire. Le premier Leader que tu joues à chaque tour coûte 1 de moins.', champion: 'augustus' },
  { id: 'fleche', name: 'Flèche de chasse', desc: 'Elfes. Au début de chacun de tes tours, s’il n’y a pas de Proie, le régiment adverse au Moral le plus bas devient la Proie.', champion: 'eldrin' },
  { id: 'chasseur', name: 'Bannière du chasseur insatiable', desc: 'Elfes. Quand une Proie est détruite, un régiment adverse au hasard perd 10 END.', champion: 'eldrin' },
  // Nomades (Nathan, 21/11/2026).
  { id: 'sablier', name: 'Sablier du Sultan', desc: 'Nomades. Au début de chacun de tes tours, l’adversaire défausse la première carte de sa pioche.', champion: 'sultan' },
  { id: 'voile', name: 'Voile de mirage', desc: 'Nomades. Au début de chacun de tes tours, ton régiment au Moral le plus bas gagne Mirage 1.', champion: 'sultan' },
  { id: 'fanion', name: 'Fanion des pillards', desc: 'Nomades. Tous tes régiments ont Pillage 1 (au moins).', champion: 'sultan' },
  // Démons (Nathan, 06/12/2026 ; noms proposés par Claude).
  { id: 'pacte_origines', name: 'Pacte des origines', desc: 'Démons. Ta main de départ contient un Pacte de sang de plus.', champion: 'maskinpa' },
  { id: 'autel', name: 'Autel des offrandes', desc: 'Démons. Chaque fois que tu sacrifies un régiment, une carte à Offrande au hasard est créée dans ta main.', champion: 'maskinpa' },
  { id: 'fureur', name: 'Bannière de la fureur', desc: 'Démons. Chaque fois qu’un de tes régiments perd du Moral, il gagne +10 ATK jusqu’à la fin du tour (cumulable).', champion: 'maskinpa' },
  { id: 'lame', name: 'Lame maudite', desc: '+5 ATK à tous tes régiments, mais +1 lassitude à chaque fin de ton tour.', risky: true },
];
export const etendardOf = (id: string) => ETENDARDS.find(e => e.id === id)!;
export const LASSITUDE_SHOP = 5;

// ---------- Champions ----------
export type ChampionId = 'augustus' | 'eldrin' | 'sultan' | 'maskinpa';
export interface Champion { id: ChampionId; name: string; faction: Faction; crest: string; deck: () => string[]; unlock?: string; unlockHint?: string }
export const CHAMPIONS: Champion[] = [
  { id: 'augustus', name: 'Augustus, le Dernier Empereur', faction: 'empire', crest: 'A', deck: () => COURONNE_SCENARIOS.cc1!.A.deckList!.slice() },
  // Débloqué par 3 Offrandes à l'entraînement ; deck de départ de la campagne Elfe (04/11/2026).
  { id: 'eldrin', name: 'Eldrin, le premier Bourgeon', faction: 'elfe', crest: 'E', deck: () => ELF_SCENARIOS.e1!.A.deckList!.slice(), unlock: 'champion:elfe' },
  // Débloqué par la première victoire contre le boss de l'acte 1 ; deck de départ de la campagne Nomade (Nathan, 21/11/2026).
  { id: 'sultan', name: 'Evvelin Hukumdar, le Sultan', faction: 'nomades', crest: 'S', deck: () => SCENARIOS.n1!.A.deckList!.slice(), unlock: 'champion:nomades',
    unlockHint: 'bats le boss de l’acte 1' },
  // Débloquée en brisant le siège de la ville assiégée ; deck de départ de la campagne Démons (Nathan, 06/12/2026).
  { id: 'maskinpa', name: 'Maskin-Pa, l’Élue des démons', faction: 'demons', crest: 'M', deck: () => DEMON_SCENARIOS.d1!.A.deckList!.slice(), unlock: 'champion:demons',
    unlockHint: 'brise le siège de la ville assiégée' },
];
/** Le Sultan se débloque en battant le boss de l'acte 1 (avec n'importe quel champion). */
export const SULTAN_UNLOCK = 'champion:nomades';
/** Maskin-Pa, l'Élue des démons, se débloque en brisant le siège de la ville assiégée. */
export const DEMON_UNLOCK = 'champion:demons';
export const championOf = (id: ChampionId | undefined) => CHAMPIONS.find(c => c.id === (id ?? 'augustus'))!;
export const shortName = (id: ChampionId | undefined) => championOf(id).name.split(',')[0]!;

// ---------- Types ----------
/** Exemplaire de la run : `mods` = améliorations (camp, entraînement, marché…), `curse` = malus des Titans. */
export interface RunCard { uid: number; id: string; mods: RunMod; curse?: RunMod }
export type RewardKind = 'or' | 'essence' | 'xp' | 'offrandes' | 'amelioration';
export type NodeOption =
  | { kind: 'combat'; reward: RewardKind; deck: string }
  | { kind: 'miniboss'; deck: string; boss?: MiniBossId }
  | { kind: 'event'; id: EventId }
  /** Ville assiégée : le combat pour briser le siège (bonus de la garnison). */
  | { kind: 'ville'; deck: string; bonus: number }
  | { kind: 'marche' }
  | { kind: 'boss'; deck: string; titan?: 'glissement' | 'fracture' | 'discorde' };
/** Mini-boss de l'acte 1 : l'Essence de la réalité ou les Fragments de réalité (le même pendant tout l'acte). */
export type MiniBossId = 'essence' | 'fragments' | 'fracture' | 'convergence' | 'reflet' | 'geolier' | 'percepteur' | 'famine';
export type EventId = 'camp' | 'entrainement' | 'fontaine' | 'bazar' | 'chantier' | 'ville';
export type CardPurpose = 'retirer' | 'ameliorer' | 'humain' | 'elfe' | 'garde' | 'ville';
/** Étapes à résoudre avant de choisir le nœud suivant. */
export type Step =
  | { kind: 'resume'; title: string; lines: string[] }
  | { kind: 'volontaires'; round: number }
  | { kind: 'promotion' }
  | { kind: 'cartes'; purpose: CardPurpose; n: number; optional: boolean }
  | { kind: 'evenement'; id: EventId; second?: boolean }
  /** Bazar de l'oasis : une carte au choix parmi toutes celles du champion. */
  | { kind: 'catalogue' }
  | { kind: 'marche'; bought: number[]; /** Or à l'arrivée au marchand (chance d'une bénédiction). */ gold0?: number }
  | { kind: 'etendard'; choices: string[] };
export interface MarketOffer { kind: 'carte' | 'retirer' | 'lassitude' | 'ameliorer' | 'etendard' | 'benediction'; cardId?: string; etendard?: string; benediction?: string; /** En or, ou en Offrandes pour une bénédiction. */ price: number }
export interface RunState {
  version: 1;
  id: string;
  seed: string;
  champion: ChampionId;
  /** Nombre de cartes du deck de départ (Armée élue : uid ≤ baseCount). */
  baseCount?: number;
  /** Le champion joué est le champion désigné : +1 Expérience à chaque combat gagné. */
  designated?: boolean;
  act: number;
  /** Nœuds terminés dans l'acte (0 à 8 ; 8 = place au boss). */
  node: number;
  deck: RunCard[];
  nextUid: number;
  lassitude: number;
  gold: number;
  /** Gagnés pendant cette run (versés à la méta à la fin). */
  essence: number;
  xp: number;
  eventsSeen: EventId[];
  eventThisAct: boolean;
  miniBossOffers: number;
  miniBossDone: boolean;
  options: NodeOption[];
  /** Améliorations achetées entre les runs, figées au début de la run. */
  upg: Record<string, number>;
  /** Étendards gagnés pendant la run. */
  etendards: string[];
  /** Incorruptible : relances restantes après une défaite. */
  revives: number;
  current: NodeOption | null;
  steps: Step[];
  over: null | { won: boolean; text: string };
  /** Incorruptible : le combat en cours est à rejouer après le résumé. */
  relaunch?: boolean;
  /** Déblocages gagnés pendant la run (versés à la méta par l'écran, voir unlocksWon). */
  newUnlocks?: string[];
  /** Camp abandonné : lassitude maximale en plus pour le reste de la run. */
  bonusLimit?: number;
  /** Bazar de l'oasis : chaque combat commence avec une Caravane marchande (isolé). */
  caravane?: boolean;
  /** Chantier d'un sceau : les `left` prochains Titans boss d'acte commencent avec `end` d'END en moins. */
  sceau?: { left: number; end: number };
  /** Ville assiégée, pendant la visite : niveau de la carte offerte, Offrande faite. */
  ville?: { cardLevel: number; offered: boolean };
}
export interface RunMeta {
  essence: number;
  xp: number;
  offrandes: number;
  /** Offrandes faites à chaque événement (toutes runs confondues). */
  offeredAt: Partial<Record<EventId, number>>;
  unlocks: string[];
  /** Améliorations achetées (niveau par amélioration). */
  upg: Record<string, number>;
  /** Champion désigné : seul lui gagne l'Expérience de base de chaque combat. */
  designated?: ChampionId;
  runs: number;
  wins: number;
}

// ---------- Hasard reproductible ----------
function rng(key: string) {
  let st = seedFrom(key);
  return () => { const r = nextRandom(st); st = r.state; return r.value; };
}
const pickOne = <T,>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;

// ---------- Exemplaires de cartes ----------
export const baseOf = (id: string): string => id.split('~')[0]!;
export const variantId = (rc: RunCard): string => `${rc.id}~${rc.uid}`;
const STATS = ['atk', 'end', 'arm', 'ini', 'mor'] as const;
const BONUSES = ['bonusAtk', 'bonusArm', 'bonusIni', 'bonusMor', 'bonusEnd'] as const;
/** Valeur après malus et bonus : jamais sous 25 % de l'originale. */
const floored = (base: number, delta: number) => Math.max(Math.round(base * 0.25), Math.round(base + delta));

/** Définition de carte d'un exemplaire, malus et améliorations compris. */
export function variantDef(rc: RunCard, upg: Record<string, number> = {}): CardDef {
  const b = CARDS[rc.id]!;
  const d: CardDef = { ...b, id: variantId(rc) };
  const m: RunMod = { ...rc.mods };
  for (const [k, v] of Object.entries(rc.curse ?? {}) as [keyof RunMod, number][]) m[k] = (m[k] ?? 0) + v;
  // Améliorations d'Augustus (Expérience), appliquées à chaque combat par-dessus l'exemplaire.
  const add = (k: keyof RunMod, v: number) => { if (v) m[k] = (m[k] ?? 0) + v; };
  const lvl = (id: string) => upg[id] ?? 0;
  if (b.cardType === 'Regiment') {
    if (lvl('etd:dechire')) add('mor', 1);
    if (lvl('etd:lame')) add('atk', 5);
    if (rc.uid <= (upg._base ?? AUGUSTUS_DECK.length) && lvl('armee_elue')) for (const k of STATS) { const v = (b[k] as number | undefined) ?? 0; add(k, Math.round(v * 0.1 * lvl('armee_elue'))); }
    if (b.types?.includes('Élémentaux') && lvl('protecteur_foret')) { const p = 0.1 * lvl('protecteur_foret'); add('end', Math.round(((b.end as number) ?? 0) * p)); add('mor', Math.round(((b.mor as number) ?? 0) * p)); }
    if (b.types?.includes('Monté') && lvl('magister_equitum')) add('atk', Math.round(((b.atk as number) ?? 0) * 0.2 * lvl('magister_equitum')));
    if (b.niveau >= 4 && lvl('praefectus')) add('cout', -1);
    // Sultan : Maître des Basilics, Caravanes du désert (régiments isolés).
    if (b.types?.includes('Basilic') && lvl('maitre_basilics')) {
      const k = lvl('maitre_basilics');
      add('atk', Math.round(((b.atk as number) ?? 0) * 0.05 * k)); add('end', Math.round(((b.end as number) ?? 0) * 0.1 * k)); add('ini', Math.round(((b.ini as number) ?? 0) * 0.1 * k));
    }
    if ((b.slotType === 'isole' || (b.slotTypes as string[] | undefined)?.includes('isole')) && lvl('caravanes')) add('cout', -lvl('caravanes'));
    // Maskin-Pa : Démonologie ancestrale (Démons à sacrifice).
    if (b.types?.includes('Démon') && b.sacrificeMinLevel && lvl('demonologie')) {
      const k = 0.1 * lvl('demonologie');
      add('atk', Math.round(((b.atk as number) ?? 0) * k)); add('end', Math.round(((b.end as number) ?? 0) * k));
    }
  }
  if (b.cardType === 'Leader') {
    if (lvl('generalissime')) add('bonusPct', 20 * lvl('generalissime'));
    if (lvl('imperator')) add('cout', -1);
    if (lvl('mirage_royal')) (d as unknown as Record<string, number>).leaderMirage = lvl('mirage_royal');
  }
  if (b.cardType === 'Tactique' && lvl('genie')) {
    const g = lvl('genie');
    add('cout', -((b.cout >= 2 ? 1 : 0) + (g >= 2 && b.cout === 1 ? 1 : 0) + (g >= 3 && b.cout >= 3 ? 1 : 0)));
  }
  for (const k of STATS) if (m[k] && typeof b[k] === 'number') (d as unknown as Record<string, number>)[k] = floored(b[k] as number, m[k]!);
  if (m.cout) d.cout = Math.max(0, Math.min(b.cout + 2, b.cout + m.cout));
  // Fanion des pillards : tous les régiments ont au moins Pillage 1.
  if (b.cardType === 'Regiment' && lvl('etd:fanion') && !(b.keywords ?? []).some(k => k.startsWith('Pillage '))) d.keywords = [...(b.keywords ?? []), 'Pillage 1'];
  if (rc.curse?.frag) (d as unknown as Record<string, number>).fragHits = rc.curse.frag;
  if (m.bonusPct) for (const k of BONUSES) { const v = b[k] as number | undefined; if (v) (d as unknown as Record<string, number>)[k] = floored(v, (v * m.bonusPct) / 100); }
  return d;
}
/** Enregistre les cartes du mode et les exemplaires d'une run (à faire avant d'afficher ou de jouer la run). */
export function registerRun(run: RunState): void {
  registerTitanCards(CARD_TEXT_FR);
  for (const rc of run.deck) {
    CARDS[variantId(rc)] = variantDef(rc, { ...(run.upg ?? {}), _base: run.baseCount ?? AUGUSTUS_DECK.length, ...Object.fromEntries((run.etendards ?? []).map(e => [`etd:${e}`, 1])) });
    CARD_TEXT_FR[variantId(rc)] = CARD_TEXT_FR[rc.id] ?? { name: rc.id, desc: '' };
  }
}
export const isTouched = (rc: RunCard) => Object.values(rc.curse ?? {}).some(v => (v ?? 0) !== 0);
export const isImproved = (rc: RunCard) => Object.values(rc.mods).some(v => (v ?? 0) !== 0);
export const deckIds = (run: RunState) => run.deck.map(variantId);

// ---------- Création ----------
/** Deck de départ d'Augustus : le deck Empire de la campagne 5 (22 cartes). */
export const AUGUSTUS_DECK: string[] = COURONNE_SCENARIOS.cc1!.A.deckList!.slice();

export function newRun(seed = String(Date.now()), meta: RunMeta = newMeta(), champion: ChampionId = 'augustus'): RunState {
  const deck = championOf(champion).deck();
  const run: RunState = {
    version: 1, id: `run-${seed}`, seed, champion, baseCount: deck.length, designated: (meta.designated ?? 'augustus') === champion, act: 1, node: 0,
    deck: deck.map((id, i) => ({ uid: i + 1, id, mods: {} })), nextUid: deck.length + 1,
    lassitude: 0, gold: 20 + 50 * (meta.upg.coffre ?? 0), essence: 0, xp: 0, eventsSeen: [], eventThisAct: false, miniBossOffers: 0, miniBossDone: false,
    options: [], upg: runUpgrades(meta, champion), etendards: [], revives: meta.upg.incorruptible ?? 0, current: null, steps: [], over: null,
  };
  run.options = optionsFor(run);
  registerRun(run);
  return run;
}
export const defeatAt = (run: Pick<RunState, 'act'> & { upg?: Record<string, number>; bonusLimit?: number }) =>
  ACT_LASSITUDE[run.act - 1]! + Math.min(run.upg?.lassitude ?? 0, LASSITUDE_UPG_CAP[run.act - 1]!) + (run.bonusLimit ?? 0);
/** Régénération (en points de pourcentage retirés de la part gardée). */
export const regenOf = (run: RunState) => 5 * (run.upg?.regeneration ?? 0);

// ---------- Options du nœud suivant ----------
const REWARDS: RewardKind[] = ['or', 'or', 'essence', 'xp', 'offrandes', 'amelioration'];
/** Tous les événements, tirés au hasard à n'importe quel acte (au plus un par acte, jamais deux fois le même dans une run). */
const EVENTS: EventId[] = ['camp', 'entrainement', 'fontaine', 'bazar', 'chantier', 'ville'];

/** Decks adverses d'un acte (2 et 3), et clé d'option d'un deck tiré au hasard. */
const ACT_DECKS: Record<number, { prefix: string; decks: Act2Deck[] }> = { 2: { prefix: 'a2', decks: ACT2_DECKS }, 3: { prefix: 'a3', decks: ACT3_DECKS } };
const actDeckKey = (r: () => number, act: number) => { const a = ACT_DECKS[Math.min(act, 3)]!; return `${a.prefix}:${pickOne(r, a.decks).key}`; };
/** Deck d'acte 2 ou 3 d'une clé d'option (« a2:empire », « a3:elfe+demons »). */
const actDeckOf = (key: string): { act: number; deck: Act2Deck } | undefined => {
  const m = /^a([23]):(.+)$/.exec(key);
  const d = m ? ACT_DECKS[Number(m[1])]!.decks.find(x => x.key === m[2]) : undefined;
  return d ? { act: Number(m![1]), deck: d } : undefined;
};

/** Le mini-boss de l'acte : tiré une fois pour l'acte (même mini-boss, même deck à chaque proposition). */
export function miniBossFor(run: RunState): NodeOption {
  const r = rng(`${run.seed}|${run.act}|miniboss`);
  // Acte 3 : le Titan du Reflet (Nathan, 21/11/2026) ou la Famine (06/12/2026).
  if (run.act >= 3) return { kind: 'miniboss', boss: pickOne(r, ['reflet', 'famine'] as const), deck: actDeckKey(r, 3) };
  // Acte 2 : la Convergence (les trois mini-boss de l'acte 1 à la fois), le Geôlier ou le Percepteur (06/12/2026).
  if (run.act >= 2) return { kind: 'miniboss', boss: pickOne(r, ['convergence', 'geolier', 'percepteur'] as const), deck: `a2:${pickOne(r, ACT2_DECKS).key}` };
  const boss = pickOne(r, ['essence', 'fragments', 'fracture'] as const);
  return { kind: 'miniboss', boss, deck: pickOne(r, MINIBOSS_DECKS) };
}
/** Options proposées pour le nœud suivant (déterministes pour une run donnée). */
export function optionsFor(run: RunState): NodeOption[] {
  const n = run.node + 1;
  const r = rng(`${run.seed}|${run.act}|${n}|options`);
  const combat = (): NodeOption => ({ kind: 'combat', reward: pickOne(r, REWARDS), deck: run.act >= 2 ? actDeckKey(r, run.act) : pickOne(r, ACT1_DECKS) });
  if (n > NODES_PER_ACT) {
    if (run.act >= 3) return [{ kind: 'boss', titan: 'discorde', deck: actDeckKey(r, 3) }];
    return [run.act >= 2 ? { kind: 'boss', titan: 'fracture', deck: `a2:${pickOne(r, ACT2_DECKS).key}` } : { kind: 'boss', titan: 'glissement', deck: pickOne(r, BOSS_DECKS) }];
  }
  const out: NodeOption[] = [];
  // Mini-boss : proposé à partir du 4e nœud tant qu'il n'est pas fait ; la 3e fois, il est la seule option.
  if (!run.miniBossDone && n >= 4) {
    if (run.miniBossOffers >= 2) return [miniBossFor(run)];
    out.push(miniBossFor(run));
  }
  if (n === 7) { // le marchand, toujours ; parfois un autre choix
    out.unshift({ kind: 'marche' });
    if (out.length < 2 && r() < 0.6) out.push(combat());
    return out;
  }
  const size = Math.max(out.length, r() < 0.2 ? 1 : r() < 0.5 ? 2 : 3);
  const events = EVENTS.filter(e => !run.eventsSeen.includes(e));
  while (out.length < size) {
    const x = r();
    if (x < 0.25 && !run.eventThisAct && events.length && !out.some(o => o.kind === 'event')) out.push({ kind: 'event', id: pickOne(r, events) });
    else if (x < 0.35 && n >= 2 && !out.some(o => o.kind === 'marche')) out.push({ kind: 'marche' });
    else out.push(combat());
  }
  return out;
}

/** Le joueur choisit l'option `i` : un combat se joue (current), sinon ses étapes s'ouvrent. */
export function chooseOption(run: RunState, meta: RunMeta, i: number): RunState {
  const next = structuredClone(run);
  const o = next.options[i]!;
  if (next.options.some(x => x.kind === 'miniboss')) next.miniBossOffers++;
  next.current = o;
  if (o.kind === 'event') {
    next.eventsSeen.push(o.id); next.eventThisAct = true; next.steps = [{ kind: 'evenement', id: o.id }];
    if (o.id === 'ville') next.ville = { cardLevel: 0, offered: false };
  }
  if (o.kind === 'marche') next.steps = [{ kind: 'marche', bought: [], gold0: next.gold }];
  void meta;
  return next;
}

// ---------- Combats ----------
const NO_EASE = { ...CAMPAIGN_EASE, startResource: 0, lassitudeMul: 1, vitalEnd: 1, vitalMor: 0, vitalArm: 0, extraCards: 0 };
const TITAN_OF: Partial<Record<Faction, string>> = { demons: 'titan_demon_ronge', elfe: 'titan_archere' };

/** Deck adverse : celui du scénario, avec des cartes touchées par les Titans à la place de deux cartes. */
function enemyDeck(run: RunState, scId: string): { faction: Faction; deck: string[]; label: string; act: number } {
  const r = rng(`${run.seed}|${run.act}|${run.node}|deck`);
  // Actes 2 et 3 : decks optimisés pour commencer au niveau 2 (acte 2 : une faction ou une paire) ou 3 (acte 3 : une paire ou un trio).
  const ad = actDeckOf(scId)?.deck;
  const faction = ad ? ad.factions[0]! : SCENARIOS[scId]!.B.faction;
  const deck = ad ? ad.cards.slice() : SCENARIOS[scId]!.B.deckList!.slice();
  const add = [...(ad ? ad.factions : [faction]).map(f => TITAN_OF[f]), 'titan_echo'].filter(Boolean) as string[];
  for (const t of add) deck.splice(Math.floor(r() * deck.length), 1, t);
  return { faction, deck, label: ad ? ad.label : SCENARIOS[scId]!.B.label, act: actDeckOf(scId)?.act ?? 1 };
}
/** Nom de l'armée adverse d'une option de combat. */
export const enemyLabel = (deckKey: string) => actDeckOf(deckKey)?.deck.label ?? SCENARIOS[deckKey]?.B.label ?? 'une armée';

/** Le combat d'un nœud, sous la forme d'un scénario (règles affichées dans la bulle) et de la partie du moteur. */
export function fight(run: RunState, o: NodeOption, seed: string | number): { sc: CampaignScenario; setup: GameSetup } {
  registerRun(run);
  const kind = o.kind as 'combat' | 'miniboss' | 'boss' | 'ville';
  const e = enemyDeck(run, (o as { deck: string }).deck);
  const lim = fightDefeatAt(run), enemyLim = ACT_LASSITUDE[run.act - 1]!; // l'amélioration Lassitude ne vaut que pour le joueur
  const base: CampaignScenario = {
    id: `rl-${kind}`, title: '', deckRules: { min: 0, text: '' }, intro: [], events: [],
    A: { faction: championOf(run.champion).faction, label: `Armée d’${shortName(run.champion)}`, ai: false },
    B: { faction: e.faction, label: e.label, deckList: e.deck, ai: true },
    defeatLassitude: { A: lim, B: enemyLim },
    // L'ordinateur qui commence sans régiment abordable (niveau 2, 2 ressources, tout à 3) ne perd pas dès son 1er tour (06/12/2026).
    noRegimentDefeatFromTurn: { B: 2 },
  };
  let sc: CampaignScenario;
  if (kind === 'combat') {
    sc = { ...base, title: `Acte ${run.act} — Combat`, deckRules: { min: 0, text: LASSITUDE_RULE === 'seuil' ? `Bats l’adversaire avant d’atteindre ${lim} de lassitude (${defeatAt(run)} moins l’épuisement de ton armée, ${run.lassitude}). Tu commences niveau 1.` : `Bats l’adversaire avant d’atteindre ${lim} de lassitude. Tu commences à ${run.lassitude}.` },
      intro: [{ who: '', text: `Une armée trompée par les Titans te barre la route : ${e.label}.` }] };
  } else if (kind === 'miniboss' && (o as { boss?: MiniBossId }).boss === 'fragments') {
    sc = { ...base, title: `Acte ${run.act} — Mini-boss : les Fragments de réalité`,
      deckRules: { min: 0, text: 'Au début de chaque tour adverse, s’il a moins de 2 Fragments de réalité, un nouveau apparaît au hasard. Le régiment qui détruit un Fragment perd définitivement 1 ATK, 1 ARM et 1 INI (et 1 Moral à la 3e fois). Les victoires habituelles restent possibles.' },
      intro: [{ who: '', text: 'La réalité se fissure autour de vous : des éclats de monde flottent sur le champ de bataille, et chacun que l’on brise laisse une trace.' }] };
  } else if (kind === 'miniboss' && (o as { boss?: MiniBossId }).boss === 'fracture') {
    sc = { ...base, title: `Acte ${run.act} — Mini-boss : la Fracture de la réalité`, fracture: true,
      deckRules: { min: 0, text: 'Un de tes tours sur deux est fracturé (le premier, le troisième…) : chaque régiment que tu y déploies perd définitivement 10 % de ses stats, mais l’adversaire gagne 1 lassitude. Les autres tours sont stables.' },
      intro: [{ who: '', text: 'La réalité se déchire puis se recoud, au rythme d’un souffle immense. Chaque fois qu’elle se fend, ce qui passe à travers en sort diminué.' }] };
  } else if (kind === 'miniboss' && (o as { boss?: MiniBossId }).boss === 'convergence') {
    sc = { ...base, title: `Acte ${run.act} — Mini-boss : la Convergence`, fracture: true,
      deckRules: { min: 0, text: 'Les trois épreuves de l’acte 1 à la fois. Ton Essence de la réalité (arrière) use tes régiments quand elle est attaquée ; des Fragments de réalité apparaissent chez l’adversaire (2 au plus) ; un de tes tours sur deux est fracturé. L’adversaire commence.' },
      intro: [{ who: '', text: 'Tout ce que les Titans ont déjà tenté se produit en même temps : la réalité se fend, s’effrite et se dérobe sous vos pas.' }],
      A: { ...base.A, start: { arriere: { '1': 'essence_realite' } } } };
  } else if (kind === 'miniboss' && (o as { boss?: MiniBossId }).boss === 'reflet') {
    sc = { ...base, title: `Acte ${run.act} — Mini-boss : le Titan du Reflet`,
      deckRules: { min: 0, text: 'Chaque régiment que tu joues fait apparaître en face de lui une copie à 75 % de ses stats (si la case est libre). Le Titan ne pose ses régiments qu’en face des tiens. Le Titan du Reflet (isolé) fait perdre son camp s’il est détruit ; les victoires habituelles restent possibles, sauf « plus de régiments » pour lui. Tu commences.' },
      intro: [{ who: '', text: 'Le champ de bataille se couvre d’un miroir immense. Chaque soldat qui s’avance y voit son double lui faire face.' }],
      B: { ...base.B, start: { isole: 'titan_reflet' } },
      mustSurvive: { B: 'titan_reflet' }, noRegimentDefeatFromTurn: { B: NEVER } };
  } else if (kind === 'miniboss' && (o as { boss?: MiniBossId }).boss === 'geolier') {
    sc = { ...base, title: `Acte ${run.act} — Mini-boss : le Geôlier`,
      deckRules: { min: 0, text: 'Chacun de tes régiments détruit (hors jetons et sacrifices) devient un captif chez l’adversaire, sur une case libre : il garde son END, son Moral vaut son niveau, il n’attaque pas et ne compte pas dans le Moral total. Détruis un captif pour le libérer : sa carte revient dans ta main. Les régiments encore captifs à la fin du combat quittent ton deck pour le reste de la run.' },
      intro: [{ who: '', text: 'Des chaînes cliquettent derrière les lignes adverses. Le Geôlier des Titans ne tue pas : il garde.' }] };
  } else if (kind === 'miniboss' && (o as { boss?: MiniBossId }).boss === 'percepteur') {
    sc = { ...base, title: `Acte ${run.act} — Mini-boss : le Percepteur`,
      deckRules: { min: 0, text: 'Le Chariot du tribut (arrière 1 adverse) avance d’une case vers la droite tous les 2 tours. Tant qu’il roule, tu perds 1 ressource au début de chacun de tes tours. S’il sort du terrain, le combat continue, mais tous tes Leaders et tes 3 cartes les plus chères coûteront 1 de plus pour le reste de la run.' },
      intro: [{ who: '', text: 'Le Percepteur des Titans lève l’impôt sur chaque armée qui passe. Son chariot est déjà lourd.' }],
      B: { ...base.B, start: { arriere: { '0': 'chariot_tribut' } } },
      convoy: { cardId: 'chariot_tribut', pid: 'B', firstTurn: 2, every: 2 } };
  } else if (kind === 'miniboss' && (o as { boss?: MiniBossId }).boss === 'famine') {
    sc = { ...base, title: `Acte ${run.act} — Mini-boss : la Famine`,
      deckRules: { min: 0, text: 'Au début de chaque tour du Titan de la Famine (arrière 2 adverse), tu défausses les 2 cartes du dessus de ta pioche. Chaque régiment ainsi défaussé le nourrit (+5 ATK, +10 END) et perd définitivement 5 END et 1 Moral pour la run. Détruire le Titan donne la victoire ; les victoires habituelles restent possibles.' },
      intro: [{ who: '', text: 'Les greniers sont vides, les puits sont secs. Quelque chose d’immense se nourrit de ce qui manque à ton armée.' }],
      B: { ...base.B, start: { arriere: { '1': 'titan_famine' } } },
      mustSurvive: { B: 'titan_famine' } };
  } else if (kind === 'miniboss') {
    sc = { ...base, title: `Acte ${run.act} — Mini-boss : l’Essence de la réalité`,
      deckRules: { min: 0, text: 'Ton Essence de la réalité (arrière) use définitivement tes régiments chaque fois qu’elle est attaquée. L’adversaire commence.' },
      intro: [{ who: '', text: 'Un Titan est proche : vous sentez l’essence même de la réalité en train d’être modifiée.' }],
      A: { ...base.A, start: { arriere: { '1': 'essence_realite' } } },
      B: { ...base.B, start: { avant: { '1': 'mercenaire_stagiaire', '2': 'mercenaire_stagiaire' } } } };
  } else if (kind === 'ville') {
    const g = garrisonStats((o as { bonus: number }).bonus);
    sc = { ...base, title: `Acte ${run.act} — La ville assiégée`,
      deckRules: { min: 0, text: `Brise le siège. La garnison (arrière 2 : ${g.atk} ATK, ${g.end} END, ${g.arm} ARM, ${g.ini} INI, ${g.mor} Moral) doit tenir : si elle tombe, le combat est perdu. Une Garde d’Asura et des Diablotins se battent à tes côtés. L’adversaire commence avec un niveau de plus, des Ingénieurs de siège et un Forgeron de campagne.` },
      intro: [{ who: '', text: 'Les Cultistes tiennent encore les murs. Derrière eux, la ville retient son souffle.' }],
      A: { ...base.A, start: { arriere: { '0': 'garde_asura', '1': 'garnison_ville' }, avant: { '2': 'diablotins' } } },
      B: { ...base.B, start: { arriere: { '2': 'ingenieurs_siege' }, isole: 'forgeron_campagne' } },
      mustSurvive: { A: 'garnison_ville' } };
  } else if (run.act >= 3) {
    sc = { ...base, title: `Acte ${run.act} — Boss : le Titan de la Discorde`,
      deckRules: { min: 0, text: 'Détruis le Titan de la Discorde (arrière 2). Un de tes régiments qui l’attaque pour la 3e fois passe de son côté. Son deck contient 10 « Manipulation des faibles » (il prend un de tes régiments jusqu’à ce que son Moral se brise) et 3 « Modifieur de l’esprit » (isolé : au début de chacun de tes tours, il prend un de tes régiments tant qu’il reste en jeu, 2 tours).' },
      intro: [{ who: '', text: 'Des murmures courent dans les rangs. Les soldats se regardent de travers : qui, parmi eux, sert encore les Dieux ?' }],
      B: { ...base.B, deckList: [...e.deck, ...Array(10).fill('manipulation_faibles'), ...Array(3).fill('modifieur_esprit')], start: { arriere: { '1': 'titan_discorde' } } },
      mustSurvive: { B: 'titan_discorde' }, emptyDeckDefeat: { B: false }, defeatLassitude: { A: lim, B: NEVER }, noRegimentDefeatFromTurn: { B: NEVER } };
  } else if (run.act >= 2) {
    sc = { ...base, title: `Acte ${run.act} — Boss : le Titan de la Fracture`,
      deckRules: { min: 0, text: 'Détruis le Titan de la Fracture (arrière 2). À sa chute, le terrain se scinde en deux terrains de 3 avant / 2 arrière qui ne communiquent plus (ton régiment en arrière 2 est détruit), et deux Titans apparaissent, un sur chaque terrain. Détruis-les tous les deux pour gagner.' },
      intro: [{ who: '', text: 'Une ligne de lumière traverse le champ de bataille. Le Titan qui la tient attend que vous la franchissiez.' }],
      B: { ...base.B, start: { arriere: { '1': 'titan_fracture' } } },
      emptyDeckDefeat: { B: false }, defeatLassitude: { A: lim, B: NEVER }, noRegimentDefeatFromTurn: { B: NEVER } };
  } else {
    sc = { ...base, title: `Acte ${run.act} — Boss : le Titan du Glissement`, layout: { avant: 6, arriere: 5 },
      deckRules: { min: 0, text: 'Détruis le Titan du Glissement. Au début de chacun de ses tours, tes régiments glissent d’une case vers la droite ; ceux qui sortent sont détruits. « Lutter contre le mouvement » t’en protège pour un tour.' },
      intro: [{ who: '', text: 'Vous sentez le sol se transformer sous vos pas. Il prend vie et vous entraîne vers un précipice !' }],
      B: { ...base.B, start: { arriere: { '0': 'titan_glissement' } } },
      mustSurvive: { B: 'titan_glissement' }, emptyDeckDefeat: { B: false }, defeatLassitude: { A: lim, B: NEVER } };
  }
  const mb: MiniBossId = (o as { boss?: MiniBossId }).boss ?? 'essence';
  const mf = run.upg?.mobilisation_finale ?? 0;
  if (mf) sc.levelThresholds = { A: [0, 4, 9, 16, 25, 50].map((t, i) => (i === 0 ? 0 : t - Math.min(mf, i + 1))) };
  const setup = scenarioGameSetup(sc, deckIds(run), seed, 0, NO_EASE);
  // Acte 2 : l'adversaire commence au niveau 2, avec 3 régiments de niveau 2 en main (au lieu de 3 de niveau 1).
  // Acte 3 : niveau 3, avec 1 régiment de niveau 2 et 2 de niveau 3 en main.
  if (e.act === 2) { setup.B = { ...setup.B, startRegimentLevel: 2 }; setup.scenario = { ...setup.scenario!, startLevel: { ...(setup.scenario?.startLevel ?? {}), B: 2 } }; }
  if (e.act === 3) { setup.B = { ...setup.B, startRegimentLevels: [2, 3, 3] }; setup.scenario = { ...setup.scenario!, startLevel: { ...(setup.scenario?.startLevel ?? {}), B: 3 } }; }
  // Ville assiégée : l'adversaire a un niveau de plus que l'acte (sans changer les renforts d'équilibrage) ; la garnison.
  if (kind === 'ville') {
    const g = garrisonStats((o as { bonus: number }).bonus);
    setup.scenario = { ...setup.scenario!, startLevel: { ...(setup.scenario?.startLevel ?? {}), B: e.act + 1 },
      startOverrides: { ...(setup.scenario?.startOverrides ?? {}), garnison_ville: g } };
  }
  // Bazar de l'oasis : une Caravane marchande en isolé au début de chaque combat (si la case est libre).
  if (run.caravane && !setup.scenario?.start?.A?.isole) {
    const start = structuredClone(setup.scenario?.start ?? {});
    (start.A ??= {}).isole = 'caravane_marchande';
    setup.scenario = { ...setup.scenario!, start };
  }
  // Chantier d'un sceau : le Titan boss commence avec de l'END en moins (celui de la Fracture seulement, pas ses éclats).
  if (kind === 'boss' && (run.sceau?.left ?? 0) > 0) {
    const titan = run.act >= 3 ? 'titan_discorde' : run.act === 2 ? 'titan_fracture' : 'titan_glissement';
    setup.scenario = { ...setup.scenario!, startOverrides: { ...(setup.scenario?.startOverrides ?? {}), [titan]: { endLoss: run.sceau!.end } } };
    sc.deckRules = { ...sc.deckRules, text: `${sc.deckRules.text} Le sceau l’affaiblit : −${run.sceau!.end} END.` };
  }
  const has = (e: string) => (run.etendards ?? []).includes(e);
  const seuil = LASSITUDE_RULE === 'seuil';
  const mob = (run.upg?.mobilisation_initiale ?? 0) + (has('tambour') ? 1 : 0) + (seuil ? Math.floor(run.lassitude / FATIGUE_AID_STEP) : 0);
  if (has('lame')) setup.config = { ...setup.config, endTurnLassitude: { A: 1, B: 0 } };
  setup.scenario = { ...setup.scenario!, startLassitude: { A: seuil ? 0 : run.lassitude }, ...(mob ? { startResource: { A: mob } } : {}),
    ...(has('etat_major') ? { startDraw: { A: 1 } } : {}), ...(has('sceau') ? { leaderSeal: { A: true } } : {}),
    ...(has('fleche') ? { huntArrow: { A: true } } : {}), ...(has('chasseur') ? { preyKillEnd: { A: 10 } } : {}),
    ...(has('sablier') ? { turnMill: { A: 1 } } : {}), ...(has('voile') ? { mirageLowest: { A: 1 } } : {}),
    ...(run.upg?.razzia ? { razzia: { A: run.upg.razzia } } : {}),
    ...(has('pacte_origines') ? { startHand: { ...(setup.scenario?.startHand ?? {}), A: [...(setup.scenario?.startHand?.A ?? []), 'pacte_sang'] } } : {}),
    ...(has('autel') ? { sacOffrande: { A: true } } : {}), ...(has('fureur') ? { moralLossAtk: { A: 10 } } : {}),
    ...(run.upg?.soif_pacte ? { cardLassDraw: { A: 6 - run.upg.soif_pacte } } : {}),
    ...(run.upg?.moisson_ames ? { sacHarvest: { A: 5 - run.upg.moisson_ames } } : {}),
    ...(run.upg?.inepuisable ? { tacticDrawEvery: { A: run.upg.inepuisable >= 2 ? 2 : 3 } } : {}),
    ...(kind === 'boss' && run.act < 2 ? { glissement: { victim: 'A' as const, tactic: 'lutter_mouvement' } } : {}),
    ...(kind === 'boss' && run.act === 2 ? { fractureBoss: { pid: 'B' as const, titan: 'titan_fracture', shards: ['titan_eclat_vif', 'titan_eclat_massif'] } } : {}),
    ...(kind === 'boss' && run.act >= 3 ? { discorde: { pid: 'B' as const, titan: 'titan_discorde', switchAt: 3 } } : {}),
    ...(kind === 'miniboss' && mb === 'reflet' ? { reflet: { pid: 'B' as const, pct: 75 } } : {}),
    ...(kind === 'miniboss' && mb === 'geolier' ? { geolier: { victim: 'A' as const, pid: 'B' as const, token: 'captif_geolier' } } : {}),
    ...(kind === 'miniboss' && mb === 'percepteur' ? { percepteur: { victim: 'A' as const, pid: 'B' as const, wagon: 'chariot_tribut', tax: 1 } } : {}),
    ...(kind === 'miniboss' && mb === 'famine' ? { famine: { victim: 'A' as const, pid: 'B' as const, titan: 'titan_famine', mill: 2 } } : {}),
    ...(kind === 'miniboss' && ['fragments', 'convergence'].includes(mb) ? { fragments: { pid: 'B' as const, cardId: 'fragment_realite', max: 2 } } : {}),
    ...(kind === 'miniboss' && ['fracture', 'convergence'].includes(mb) ? { fracture: { victim: 'A' as const } } : {}) };
  // Niveaux d'avance du joueur (règle « niveau ») : l'adversaire reçoit un renfort neutre (Minions) dès le départ.
  const ahead = startLevelOf(run.lassitude, sc.levelThresholds?.A ?? DEFAULT_LEVEL_THRESHOLDS) - e.act;
  const help = LASSITUDE_RULE === 'niveau' ? AHEAD_HELP[Math.min(ahead, AHEAD_HELP.length) - 1] : undefined;
  if (help) {
    const zone = CARDS[help]!.slotType === 'arriere' ? 'arriere' : 'avant';
    const start = structuredClone(setup.scenario!.start ?? {});
    const row = (start.B ??= {})[zone] ??= {};
    const taken = new Set(Object.keys(row).map(Number));
    const order = zone === 'avant' ? [2, 1, 3, 0, 4] : [1, 2, 0, 3];
    const slot = order.find(i => !taken.has(i));
    if (slot !== undefined) {
      row[String(slot)] = help;
      setup.scenario = { ...setup.scenario!, start, startOverrides: { ...(setup.scenario!.startOverrides ?? {}), [help]: { minion: true } } };
    }
  }
  // Qui commence : au hasard (reproductible), sauf règle du scénario : l'adversaire au mini-boss, le joueur contre le boss.
  setup.first = kind === 'miniboss' && ['essence', 'convergence'].includes(mb) ? 'B' : kind === 'boss' || (kind === 'miniboss' && mb === 'reflet') ? 'A' : (rng(`${run.seed}|${run.act}|${run.node}|first|${seed}`)() < 0.5 ? 'A' : 'B');
  return { sc, setup };
}

/** Lassitude gardée après un combat : le maximum entre 50 % de la lassitude de fin et celle du départ. */
export const keptLassitude = (start: number, end: number, regenPct = 0) => Math.max(start, Math.round(end * (KEEP_SHARE - regenPct / 100)));

/** Après la partie du nœud en cours : malus définitifs, lassitude gardée, récompenses (ou fin de la run). */
export function afterFight(run: RunState, g: GameState): RunState {
  const next = structuredClone(run);
  const o = next.current!;
  // Malus définitifs infligés pendant la partie aux exemplaires du joueur.
  for (const [cid, mod] of Object.entries(g.runMods ?? {})) {
    const rc = next.deck.find(c => variantId(c) === cid);
    if (!rc) continue;
    rc.curse ??= {};
    for (const [k, v] of Object.entries(mod) as [keyof RunMod, number][]) rc.curse[k] = (rc.curse[k] ?? 0) + v;
  }
  // Lassitude de fin, épuisement compris (règle 'seuil' : la partie a commencé à 0).
  const end = g.players.A.points + (LASSITUDE_RULE === 'seuil' ? run.lassitude : 0);
  if (g.over?.winner !== 'A' && next.revives > 0) {
    // Incorruptible : on relance le combat avec la moitié de la lassitude maximale de l'acte (moins avec Parangon).
    next.revives--;
    next.lassitude = Math.round(defeatAt(next) * Math.max(0, 0.5 - 0.05 * (next.upg.parangon ?? 0)));
    next.steps = [{ kind: 'resume', title: 'Incorruptible', lines: [`L’armée d’${shortName(next.champion)} refuse la défaite : le combat recommence, à ${next.lassitude} de lassitude. Relances restantes : ${next.revives}.`] }];
    next.relaunch = true;
    return next;
  }
  if (g.over?.winner !== 'A') {
    next.over = { won: false, text: `L’armée d’${shortName(next.champion)} est tombée au nœud ${next.node + 1} de l’acte ${next.act}.` };
    next.steps = [];
    return next;
  }
  const regen = regenOf(next);
  // Maskin-Pa, Expiation : chaque régiment sacrifié retire min(son niveau, niveau d'Expiation) à la lassitude de fin.
  const exp = next.upg?.expiation ?? 0;
  const sacs = exp ? (g.players.A.sacLog ?? []) : [];
  const off = sacs.reduce((n, l) => n + Math.min(Math.max(1, l), exp), 0);
  const endEff = Math.max(0, end - off);
  const kept = keptLassitude(next.lassitude, endEff, regen);
  const lines = [`Lassitude : ${end} en fin de combat${off ? `, ${endEff} après l’Expiation (${sacs.length} sacrifice(s), −${off})` : ''}, tu en gardes ${kept} (maximum entre ${Math.round(KEEP_SHARE * 100) - regen} % et ton départ à ${next.lassitude}).`];
  next.lassitude = kept;
  const steps: Step[] = [];
  if (o.kind === 'boss') {
    next.xp += 10; next.essence += 5;
    lines.push('+10 Expérience, +5 Essence divine.');
    if (next.act >= 3) {
      next.over = { won: true, text: 'Le Titan de la Discorde est tombé : les armées des Dieux ne se déchireront plus. La run est gagnée !' };
      next.steps = [{ kind: 'resume', title: 'Le Titan de la Discorde est vaincu !', lines }];
      return next;
    }
    if (next.sceau && next.sceau.left > 0) next.sceau.left--;
    // Le Sultan se débloque à la première victoire contre le boss de l'acte 1.
    if (next.act === 1) {
      next.newUnlocks = [...(next.newUnlocks ?? []), SULTAN_UNLOCK];
      lines.push('Evvelin Hukumdar, le Sultan, a vu ta victoire : il rejoint les champions des Dieux (s’il ne l’avait pas déjà fait).');
    }
    // Acte suivant : la run continue avec la même lassitude.
    const fallen = next.act === 1 ? 'Le Titan du Glissement s’effondre !' : 'Les Titans de la Fracture sont tombés !';
    next.act++; next.node = 0; next.miniBossDone = false; next.miniBossOffers = 0; next.eventThisAct = false; next.current = null;
    next.options = optionsFor(next);
    lines.push(`L’acte ${next.act} commence : tu gardes ta lassitude (${next.lassitude}), et tu perdras désormais à ${defeatAt(next)}.`);
    next.steps = [{ kind: 'resume', title: fallen, lines }, { kind: 'volontaires', round: 0 }, { kind: 'volontaires', round: 1 }];
    return next;
  }
  if (o.kind === 'combat') {
    let gold = 5;
    if (o.reward === 'or') gold += 30; // 04/11 : peu d'or par combat, beaucoup avec l'icône Or
    if (o.reward === 'essence') { next.essence += 3; lines.push('+3 Essence divine.'); }
    // Expérience : +2 avec l'icône ; +1 de base à chaque combat, seulement si l'on joue le champion désigné.
    if (o.reward === 'xp') { next.xp += 2; lines.push('+2 Expérience.'); }
    if (next.designated) { next.xp += 1; lines.push('+1 Expérience car tu joues le champion désigné.'); }
    if (o.reward === 'offrandes') lines.push('+1 Offrande.');
    gold = Math.round(gold * (1 + (next.upg?.interet ?? 0) / 3)); // Intérêt
    next.gold += gold; lines.unshift(`+${gold} or.`);
    steps.push({ kind: 'volontaires', round: 0 }, { kind: 'volontaires', round: 1 });
    if (o.reward === 'amelioration') steps.push({ kind: 'cartes', purpose: 'ameliorer', n: 1, optional: true });
  } else if (o.kind === 'ville') {
    // Ville assiégée : or, Essence, Expérience et un Étendard ; la 1re victoire débloque Maskin-Pa, l'Élue des démons.
    const gold = Math.round(25 * (1 + (next.upg?.interet ?? 0) / 3));
    next.gold += gold; next.essence += 5; next.xp += 3;
    lines.unshift(`+${gold} or, +5 Essence divine, +3 Expérience.`);
    next.newUnlocks = [...(next.newUnlocks ?? []), DEMON_UNLOCK];
    lines.push('Le siège est brisé : les Cultistes de la ville se rallient aux champions des Dieux ; Maskin-Pa, l’Élue des démons, les mène (si elle ne l’avait pas déjà fait).');
    const etd = etendardChoices(next, 3);
    if (etd.length) steps.push({ kind: 'etendard', choices: etd });
  } else if (o.kind === 'miniboss') {
    next.miniBossDone = true;
    // Geôlier : les régiments encore captifs quittent le deck de la run.
    if (o.boss === 'geolier') {
      const held = [...g.players.B.board.avant, ...g.players.B.board.arriere].filter(u => u?.captive === 'A' && u.captiveOf).map(u => u!.captiveOf!);
      for (const id of held) {
        const rc = next.deck.find(c => variantId(c) === id);
        if (rc) { next.deck = next.deck.filter(c => c !== rc); lines.push(`${cardName(rc.id)} reste aux mains du Geôlier : la carte quitte ton deck.`); }
      }
      if (!held.length) lines.push('Aucun de tes régiments n’est resté captif.');
    }
    // Percepteur : le tribut est parti, tous les Leaders et les 3 cartes les plus chères coûtent 1 de plus.
    if (o.boss === 'percepteur' && g.scenario?.tributeEscaped) {
      const costOf = (c: RunCard) => CARDS[c.id]!.cout + (c.mods.cout ?? 0) + (c.curse?.cout ?? 0);
      const leaders = next.deck.filter(c => CARDS[c.id]!.cardType === 'Leader');
      const others = next.deck.filter(c => CARDS[c.id]!.cardType !== 'Leader').sort((a, b) => costOf(b) - costOf(a) || CARDS[b.id]!.niveau - CARDS[a.id]!.niveau).slice(0, 3);
      for (const c of [...leaders, ...others]) { c.curse ??= {}; c.curse.cout = (c.curse.cout ?? 0) + 1; }
      lines.push(`Le tribut est parti : tes ${leaders.length} Leader(s) et ${others.map(c => cardName(c.id)).join(', ')} coûtent 1 de plus (une amélioration efface ce malus).`);
    } else if (o.boss === 'percepteur') lines.push('Le chariot du tribut n’est jamais arrivé : tes cartes gardent leur coût.');
    const gold = Math.round(25 * (1 + (next.upg?.interet ?? 0) / 3));
    next.gold += gold; next.essence += 5; next.xp += 3;
    // La 1re victoire contre le Titan du Reflet débloque la Mobilisation finale (Nathan, 22/11/2026).
    if (o.boss === 'reflet') {
      next.newUnlocks = [...(next.newUnlocks ?? []), 'mobilisation_finale'];
      lines.push('Le Titan du Reflet est brisé : la bénédiction Mobilisation finale est débloquée (si elle ne l’était pas déjà).');
    }
    lines.unshift(`+${gold} or, +5 Essence divine, +3 Expérience.`);
    const etd = etendardChoices(next, 3);
    if (etd.length) steps.push({ kind: 'etendard', choices: etd });
    steps.push({ kind: 'volontaires', round: 0 }, { kind: 'volontaires', round: 1 }, { kind: 'promotion' }, { kind: 'cartes', purpose: 'ameliorer', n: 1, optional: true });
  }
  next.steps = [{ kind: 'resume', title: 'Victoire !', lines }, ...steps];
  return next;
}
/** Déblocages gagnés par ce combat (versés à la méta par l'écran). */
export const unlocksWon = (before: RunState, after: RunState) => (after.newUnlocks ?? []).filter(u => !(before.newUnlocks ?? []).includes(u));
/** Verse des déblocages à la méta (sans doublon). */
export const withUnlocks = (meta: RunMeta, keys: string[]): RunMeta => (keys.some(k => !meta.unlocks.includes(k)) ? { ...meta, unlocks: [...meta.unlocks, ...keys.filter(k => !meta.unlocks.includes(k))] } : meta);
/** Expérience gagnée par un combat (réserve commune à tous les champions, versée tout de suite, 04/11/2026). */
export const xpWon = (before: RunState, after: RunState) => Math.max(0, after.xp - before.xp);
/** Offrandes gagnées par ce nœud (versées à la méta par l'écran). */
export const offrandesWon = (o: NodeOption | null) => (o?.kind === 'combat' && o.reward === 'offrandes' ? 1 : 0);

// ---------- Étapes ----------
/** Binôme : carte de deux factions. */
const isPair = (id: string) => ((CARDS[id]!.factions as string[] | undefined)?.length ?? 0) > 1;
/**
 * Cartes proposées à un champion : sa faction et les neutres. Les champions ont des decks d'une seule faction : les
 * binômes ne sont proposés que s'il n'y a rien d'autre (21/11/2026).
 */
const inFaction = (f: Faction, pairs = false) => (id: string) =>
  (pairs || !isPair(id)) && (['neutre', f].includes(CARDS[id]!.faction) || ((CARDS[id]!.factions as string[] | undefined) ?? []).includes(f));
/** Volontaires : 3 cartes Empire ou neutres, niveau 3 au plus à l'acte 1. */
export function volunteers(run: RunState, round: number): string[] {
  const r = rng(`${run.seed}|${run.act}|${run.node}|vol|${round}`);
  const f = championOf(run.champion).faction;
  let pool = COLLECTIBLE.filter(id => inFaction(f)(id) && CARDS[id]!.niveau <= run.act + 2);
  if (pool.length < 3) pool = COLLECTIBLE.filter(id => inFaction(f, true)(id) && CARDS[id]!.niveau <= run.act + 2);
  const out: string[] = [];
  while (out.length < 3 && pool.length) out.push(pool.splice(Math.floor(r() * pool.length), 1)[0]!);
  return out;
}
/** Promotion : une carte du deck contre une de niveau +1 ou +2, du même type. */
export function promotions(run: RunState): { uid: number; to: string }[] {
  const r = rng(`${run.seed}|${run.act}|${run.node}|promo`);
  const from = run.deck.filter(c => CARDS[c.id]!.niveau <= 4);
  const out: { uid: number; to: string }[] = [];
  for (let k = 0; k < 20 && out.length < 3 && from.length; k++) {
    const c = from.splice(Math.floor(r() * from.length), 1)[0]!;
    const b = CARDS[c.id]!;
    const fits = (pairs: boolean) => COLLECTIBLE.filter(id => inFaction(championOf(run.champion).faction, pairs)(id) && CARDS[id]!.cardType === b.cardType && CARDS[id]!.niveau > b.niveau && CARDS[id]!.niveau <= b.niveau + 2);
    const mono = fits(false);
    const targets = mono.length ? mono : fits(true);
    if (targets.length) out.push({ uid: c.uid, to: pickOne(r, targets) });
  }
  return out;
}
export function addCard(run: RunState, id: string): void { run.deck.push({ uid: run.nextUid++, id, mods: {} }); }
export function removeCard(run: RunState, uid: number): void { run.deck = run.deck.filter(c => c.uid !== uid); }

/** Amélioration : retire d'abord les malus des Titans ; sinon renforce l'exemplaire. */
export function canImprove(rc: RunCard): boolean {
  const b = CARDS[rc.id]!;
  return isTouched(rc) || b.cardType !== 'Tactique' || b.cout + (rc.mods.cout ?? 0) > 0;
}
export function improve(rc: RunCard): string {
  if (isTouched(rc)) {
    delete rc.curse;
    return 'les malus des Titans sont effacés';
  }
  const b = CARDS[rc.id]!;
  if (b.cardType === 'Regiment') {
    for (const k of ['atk', 'end', 'arm', 'mor'] as const) { const v = (b[k] as number | undefined) ?? 0; if (v > 0) rc.mods[k] = (rc.mods[k] ?? 0) + Math.max(1, Math.round(v * 0.1)); }
    return '+10 % ATK, END, ARM et Moral';
  }
  if (b.cardType === 'Leader') { rc.mods.bonusPct = (rc.mods.bonusPct ?? 0) + 50; return '+50 % à ses bonus'; } // 22/11/2026 : +20 % → +50 %
  rc.mods.cout = (rc.mods.cout ?? 0) - 1;
  return 'coûte 1 de moins';
}

/** Applique un choix de cartes (`uids`) pour l'usage demandé. Retourne le texte du résultat. */
export function applyCards(run: RunState, purpose: CardPurpose, uids: number[]): string[] {
  const out: string[] = [];
  for (const uid of uids) {
    const rc = run.deck.find(c => c.uid === uid);
    if (!rc) continue;
    const name = CARD_TEXT_FR[rc.id]?.name ?? rc.id;
    if (purpose === 'retirer' || purpose === 'garde') { removeCard(run, uid); out.push(`${name} quitte ton deck.`); }
    if (purpose === 'ville') { run.ville = { cardLevel: CARDS[rc.id]!.niveau, offered: run.ville?.offered ?? false }; removeCard(run, uid); out.push(`${name} rejoint la garnison de la ville (niveau ${CARDS[rc.id]!.niveau}).`); }
    if (purpose === 'ameliorer') out.push(`${name} : ${improve(rc)}.`);
    if (purpose === 'humain') { rc.mods.arm = (rc.mods.arm ?? 0) + 5; rc.mods.mor = (rc.mods.mor ?? 0) + 2; out.push(`${name} : +5 ARM, +2 Moral.`); }
    if (purpose === 'elfe') { rc.mods.ini = (rc.mods.ini ?? 0) + 10; rc.mods.cout = (rc.mods.cout ?? 0) - 1; out.push(`${name} : coûte 1 de moins, +10 INI.`); }
  }
  return out;
}
/** Cartes du deck utilisables pour un usage. */
export function eligible(run: RunState, purpose: CardPurpose): RunCard[] {
  return run.deck.filter(c => {
    const b = CARDS[c.id]!;
    if (purpose === 'garde' || purpose === 'humain') return b.cardType === 'Regiment';
    if (purpose === 'elfe') return b.cardType === 'Regiment';
    if (purpose === 'ameliorer') return canImprove(c);
    return true;
  });
}

/** Étendards proposés (pas déjà possédés), tirage reproductible. */
export function etendardChoices(run: RunState, n: number): string[] {
  const r = rng(`${run.seed}|${run.act}|${run.node}|etendard`);
  const left = ETENDARDS.filter(e => !e.champion || e.champion === (run.champion ?? 'augustus')).map(e => e.id).filter(e => !(run.etendards ?? []).includes(e));
  const out: string[] = [];
  while (out.length < n && left.length) out.push(left.splice(Math.floor(r() * left.length), 1)[0]!);
  return out;
}

// ---------- Marché ----------
/** 5 offres tirées parmi : une carte, retirer une carte, baisser la lassitude, améliorer une carte (répétitions possibles). */
export const BENEDICTION_PRICE = 2;
/** Chance qu'une bénédiction à débloquer soit en vente : faible, plus forte avec beaucoup d'or. */
export const benedictionChance = (gold: number) => Math.min(0.6, 0.05 + gold / 300);
export function marketOffers(run: RunState, meta?: RunMeta, gold0 = run.gold): MarketOffer[] {
  const r = rng(`${run.seed}|${run.act}|${run.node}|marche`);
  const vol = volunteers({ ...run, node: run.node + 100 }, 0).concat(volunteers({ ...run, node: run.node + 100 }, 1));
  const out: MarketOffer[] = [];
  for (let i = 0; i < 5; i++) {
    const k = pickOne(r, ['carte', 'carte', 'retirer', 'lassitude', 'ameliorer'] as const);
    if (i === 4 && !out.some(o => o.kind === 'etendard') && r() < 0.5) { const e = etendardChoices(run, 1)[0]; if (e) { out.push({ kind: 'etendard', etendard: e, price: PRICES.etendard }); continue; } }
    if (k === 'carte') { const id = vol[i % vol.length]!; out.push({ kind: 'carte', cardId: id, price: CARDS[id]!.niveau >= 3 ? PRICES.carteHaute : PRICES.carte }); }
    else out.push({ kind: k, price: PRICES[k] });
  }
  // Bénédictions Intérêt et Coffre plein : à débloquer ici, contre des Offrandes.
  const locked = ['interet', 'coffre'].filter(b => !meta?.unlocks.includes(b));
  if (meta && locked.length && r() < benedictionChance(gold0)) out.push({ kind: 'benediction', benediction: pickOne(r, locked), price: BENEDICTION_PRICE });
  return out;
}

// ---------- Événements ----------
export interface EventChoice { id: string; label: string; disabled?: string }
/** Offrandes à faire à l'entraînement pour débloquer le premier champion (04/11/2026 : 3 au lieu de 6). */
export const CHAMPION_OFFERINGS = 3;
/** Offrandes au plus par événement : au-delà, les choix qui en demandent disparaissent (Nathan, 22/11/2026). */
export const EVENT_MAX_OFFERINGS: Record<EventId, number> = { camp: 3, entrainement: 6, fontaine: 3, bazar: 5, chantier: 3, ville: 3 };
export const EVENT_TEXT: Record<EventId, { title: string; text: string }> = {
  camp: { title: 'Le camp abandonné', text: 'Une armée a monté un camp ici, mais aucune trace de ce qui a pu lui arriver.' },
  entrainement: { title: 'L’entraînement', text: 'Un régiment coalisé d’Elfes et d’Humains s’entraîne ; les meneurs de chaque peuple proposent de vous aider.' },
  fontaine: { title: 'La fontaine des Elfes', text: 'Tu arrives dans un sanctuaire elfe épargné par les conflits. Une des fontaines d’immortalité elfes est la pièce centrale de ce lieu.' },
  bazar: { title: 'Le bazar de l’oasis', text: 'Un marché s’est formé près d’une oasis : une pause bien méritée dans cette campagne éprouvante.' },
  chantier: { title: 'Le chantier d’un sceau', text: 'Un énorme chantier s’étale sur une superficie plus grande que la plupart des villes que vous connaissez. Des glyphes complexes, dans un panachage de matériaux différents, prennent forme sous la supervision d’un Dieu : un plan de secours, si les Titans s’avèrent indestructibles.' },
  ville: { title: 'La ville assiégée', text: 'Une armée de Cultistes défend une ville assiégée par une armée trompée par les Titans. Ils vous demandent de l’aide pour briser le siège.' },
};
/** Garnison de la ville assiégée selon le bonus (niveau de la carte offerte + Offrandes faites à la ville). */
export const garrisonStats = (b: number) => ({ atk: 2 * b, end: 20 + 10 * b, arm: b, ini: 5 + 2 * b, mor: 5 + b });
/** Bonus de la garnison : niveau de la carte offerte pendant la visite + Offrandes déjà faites à la ville. */
export const garrisonBonus = (run: RunState, meta: RunMeta) => (run.ville?.cardLevel ?? 0) + (meta.offeredAt.ville ?? 0);
/** Bazar de l'oasis : toutes les cartes que le champion peut recevoir (sa faction et les neutres, sans binômes). */
export const catalogueFor = (run: RunState) => COLLECTIBLE.filter(inFaction(championOf(run.champion).faction))
  .sort((a, b) => CARDS[a]!.niveau - CARDS[b]!.niveau || (CARD_TEXT_FR[a]?.name ?? a).localeCompare(CARD_TEXT_FR[b]?.name ?? b));

export function eventChoices(run: RunState, meta: RunMeta, id: EventId, second = false): EventChoice[] {
  const off = meta.offeredAt[id] ?? 0;
  const canOffer = off < EVENT_MAX_OFFERINGS[id]; // au-delà du maximum, les choix à Offrande disparaissent
  const noOffer = meta.offrandes < 1 ? 'Il te faut une Offrande' : undefined;
  const noneYet = off === 0 ? 'aucune Offrande faite ici pour l’instant' : undefined;
  const out: EventChoice[] = [];
  if (id === 'camp') {
    out.push({ id: 'repos', label: `Profiter du camp pour se reposer : lassitude maximale +${5 * off} pour le reste de la run (5 par Offrande faite ici)`, disabled: noneYet });
    if (canOffer) out.push({ id: 'offrande', label: `Faire une Offrande (−1 Offrande) : débloque la Régénération${meta.unlocks.includes('regeneration') ? ' (déjà débloquée)' : ''}`, disabled: noOffer });
    out.push({ id: 'garde', label: 'Laisser des régiments surveiller le camp : retire jusqu’à 2 régiments de ton deck' });
    return out;
  }
  if (id === 'entrainement') {
    const n = 1 + Math.floor(off / 3);
    out.push({ id: 'humain', label: `Humain : ${n} régiment(s) gagne(nt) +5 ARM et +2 Moral` });
    out.push({ id: 'elfe', label: `Elfe : ${n} régiment(s) coûte(nt) 1 de moins et gagne(nt) +10 INI` });
    if (!second) {
      if (canOffer) out.push({ id: 'offrande', label: 'Faire une Offrande et faire un 2e choix', disabled: noOffer });
      if (off >= CHAMPION_OFFERINGS && !meta.unlocks.includes('champion:elfe')) out.push({ id: 'champion', label: 'Débloquer Eldrin, le premier Bourgeon (champion Elfe)' });
    }
    return out;
  }
  if (id === 'fontaine') {
    const touched = run.deck.filter(isTouched).length;
    out.push({ id: 'boire', label: `Boire à la fontaine : lassitude −${5 * off} (5 par Offrande faite ici)`, disabled: noneYet });
    out.push({ id: 'tremper', label: `Tremper les armes des soldats dans l’eau magique : retire les malus des Titans de ${3 * off} carte(s) au hasard (3 par Offrande faite ici)`,
      disabled: noneYet ?? (touched ? undefined : 'aucune carte touchée par les Titans') });
    if (canOffer) out.push({ id: 'offrande', label: 'Faire une Offrande aux gardiens du sanctuaire (−1 Offrande)', disabled: noOffer });
    if (off >= 3 && !meta.unlocks.includes('incorruptible')) out.push({ id: 'incorruptible', label: 'Les protecteurs t’enseignent leur secret pour rester loin de l’influence des Titans : débloque la bénédiction Incorruptible' });
    return out;
  }
  if (id === 'bazar') {
    out.push({ id: 'dime', label: `Les marchands versent une dîme à l’armée des Dieux : +${30 * off} or (30 par Offrande faite ici)`, disabled: noneYet });
    out.push({ id: 'carte', label: 'En discutant à gauche et à droite avec les caravaniers, tu trouves exactement ce dont tu as besoin : une carte au choix parmi toutes celles de ton champion' });
    const done = run.caravane ? 'déjà en place pour cette run' : undefined;
    if (canOffer) out.push({ id: 'offrande', label: 'Faire une Offrande à l’oasis (−1 Offrande) : des Nomades te remercient, et chaque combat de cette run commence avec une Caravane marchande en isolé', disabled: done ?? noOffer });
    else out.push({ id: 'logistique', label: 'Tes amis nomades mettent en place une ligne logistique : chaque combat de cette run commence avec une Caravane marchande en isolé', disabled: done });
    return out;
  }
  if (id === 'chantier') {
    if (canOffer) out.push({ id: 'offrande', label: 'Faire une Offrande pour aider au chantier (−1 Offrande)', disabled: noOffer });
    if (!meta.unlocks.includes('parangon')) out.push({ id: 'benediction', label: 'Le Dieu reconnaît tes efforts et t’octroie une bénédiction : débloque Parangon',
      disabled: (meta.upg.incorruptible ?? 0) < 1 ? 'il faut la bénédiction Incorruptible au niveau 1 ou plus' : undefined });
    out.push({ id: 'sceau', label: off ? `Le sceau, bien qu’incomplet, agit déjà sur l’essence des Titans : ${off === 1 ? 'le prochain Titan boss d’acte commence' : `les ${off} prochains Titans boss d’acte commencent`} avec ${15 * off} d’END en moins` : 'Le sceau agit sur l’essence des Titans (15 d’END en moins par Offrande faite ici)', disabled: noneYet });
    return out;
  }
  // Ville assiégée : une carte offerte et une Offrande au plus par visite, puis partir ou combattre.
  const v = run.ville ?? { cardLevel: 0, offered: false };
  if (!v.cardLevel) out.push({ id: 'carte', label: 'Offrir une carte pour aider la garnison à tenir les murs : retire une carte de ton deck (son niveau renforce la garnison), puis fais un autre choix' });
  if (!v.offered && canOffer) out.push({ id: 'offrande', label: 'Faire une Offrande aux démons qui protègent la ville (−1 Offrande), puis faire un autre choix', disabled: noOffer });
  out.push({ id: 'partir', label: 'Notre combat est plus important qu’une ville : laisser la garnison défendre la ville' });
  const g = garrisonStats(garrisonBonus(run, meta));
  out.push({ id: 'combat', label: `Chaque combat compte : briser le siège (garnison ${g.atk} ATK, ${g.end} END, ${g.arm} ARM, ${g.ini} INI, ${g.mor} Moral ; si elle tombe, la run est perdue)` });
  return out;
}

/** Applique un choix d'événement ; ajoute les étapes qui en découlent. Retourne les lignes du résumé. */
export function resolveEvent(run: RunState, meta: RunMeta, id: EventId, choice: string): string[] {
  const off = meta.offeredAt[id] ?? 0;
  const offer = () => { meta.offrandes--; meta.offeredAt[id] = off + 1; };
  if (id === 'camp') {
    if (choice === 'repos') { run.bonusLimit = (run.bonusLimit ?? 0) + 5 * off; return [`Tu te reposes : lassitude maximale +${5 * off} pour le reste de la run.`]; }
    if (choice === 'offrande') { offer(); if (!meta.unlocks.includes('regeneration')) meta.unlocks.push('regeneration'); return ['Ton Offrande est acceptée : la Régénération est débloquée.']; }
    run.steps.unshift({ kind: 'cartes', purpose: 'garde', n: 2, optional: true });
    return [];
  }
  if (id === 'entrainement') {
    const n = 1 + Math.floor(off / 3);
    if (choice === 'humain' || choice === 'elfe') { run.steps.unshift({ kind: 'cartes', purpose: choice, n, optional: false }); return []; }
    if (choice === 'offrande') { offer(); run.steps.unshift({ kind: 'evenement', id, second: true }); return ['Ton Offrande est acceptée : tu peux faire un 2e choix.']; }
    if (choice === 'champion') { meta.unlocks.push('champion:elfe'); return ['Eldrin, le premier Bourgeon, rejoint les champions des Dieux.']; }
    return [];
  }
  if (id === 'fontaine') {
    if (choice === 'boire') { const d = Math.min(run.lassitude, 5 * off); run.lassitude -= d; return [`Tu bois à la fontaine : lassitude −${d}.`]; }
    if (choice === 'tremper') {
      const r = rng(`${run.seed}|${run.act}|${run.node}|fontaine`);
      const touched = run.deck.filter(isTouched);
      const out: string[] = [];
      for (let k = 0; k < 3 * off && touched.length; k++) {
        const rc = touched.splice(Math.floor(r() * touched.length), 1)[0]!;
        delete rc.curse;
        out.push(`${CARD_TEXT_FR[rc.id]?.name ?? rc.id} est lavée de l’influence des Titans.`);
      }
      return out.length ? out : ['Aucune carte n’était touchée par les Titans.'];
    }
    if (choice === 'offrande') { offer(); return ['Les gardiens du sanctuaire acceptent ton Offrande.']; }
    if (choice === 'incorruptible') { meta.unlocks.push('incorruptible'); return ['La bénédiction Incorruptible est débloquée.']; }
    return [];
  }
  if (id === 'bazar') {
    if (choice === 'dime') { run.gold += 30 * off; return [`Les marchands versent leur dîme : +${30 * off} or.`]; }
    if (choice === 'carte') { run.steps.unshift({ kind: 'catalogue' }); return []; }
    if (choice === 'offrande' || choice === 'logistique') {
      const lines: string[] = [];
      if (choice === 'offrande') {
        offer();
        lines.push('Un groupe de Nomades remarque ton Offrande et t’en remercie.');
        if (off + 1 >= 2 && !meta.unlocks.includes('mobilisation_initiale')) { meta.unlocks.push('mobilisation_initiale'); lines.push('La bénédiction Mobilisation initiale est débloquée.'); }
      } else lines.push('Tes amis nomades mettent en place une ligne logistique pour soutenir l’armée des Dieux.');
      run.caravane = true;
      lines.push('Chaque combat de cette run commence avec une Caravane marchande en isolé.');
      return lines;
    }
    return [];
  }
  if (id === 'chantier') {
    if (choice === 'offrande') { offer(); return ['Ton Offrande aide au chantier du sceau.']; }
    if (choice === 'benediction') { meta.unlocks.push('parangon'); return ['La bénédiction Parangon est débloquée.']; }
    if (choice === 'sceau') { run.sceau = { left: off, end: 15 * off }; return [`Le sceau agit : ${off === 1 ? 'le prochain Titan boss d’acte commencera' : `les ${off} prochains Titans boss d’acte commenceront`} avec ${15 * off} d’END en moins.`]; }
    return [];
  }
  // Ville assiégée.
  if (choice === 'carte') { run.steps.unshift({ kind: 'evenement', id }); run.steps.unshift({ kind: 'cartes', purpose: 'ville', n: 1, optional: false }); return []; }
  if (choice === 'offrande') { offer(); run.ville = { cardLevel: run.ville?.cardLevel ?? 0, offered: true }; run.steps.unshift({ kind: 'evenement', id }); return ['Les démons protecteurs de la ville acceptent ton Offrande.']; }
  if (choice === 'combat') {
    const r = rng(`${run.seed}|${run.act}|${run.node}|ville`);
    run.current = { kind: 'ville', deck: run.act >= 2 ? actDeckKey(r, run.act) : pickOne(r, ACT1_DECKS), bonus: garrisonBonus(run, meta) };
    delete run.ville;
    return [];
  }
  delete run.ville;
  return ['La garnison défendra la ville sans toi.'];
}

// ---------- Avancer ----------
/** Toutes les étapes du nœud sont faites : nœud suivant. */
export function nextNode(run: RunState): RunState {
  const next = structuredClone(run);
  next.node++;
  // Fontaine d'immortalité (Eldrin) : à chaque nœud, avant tout le reste, −1 lassitude par niveau.
  if (next.upg?.fontaine) next.lassitude = Math.max(0, next.lassitude - next.upg.fontaine);
  next.current = null;
  next.steps = [];
  next.options = optionsFor(next);
  return next;
}

// ---------- Méta et sauvegarde ----------
export const newMeta = (): RunMeta => ({ essence: 0, xp: 0, offrandes: 0, offeredAt: {}, unlocks: [], upg: {}, runs: 0, wins: 0 });
const RUN_KEY = 'ligneDeFront.jeu.roguelite.run.v1';
const META_KEY = 'ligneDeFront.jeu.roguelite.meta.v1';
export function loadRun(): RunState | null {
  try { const raw = localStorage.getItem(keyFor(RUN_KEY)); const r = raw ? (JSON.parse(raw) as RunState) : null; if (r?.version === 1) { registerRun(r); return r; } } catch { /* rien */ }
  return null;
}
export function saveRun(run: RunState | null): void {
  try { if (run) localStorage.setItem(keyFor(RUN_KEY), JSON.stringify(run)); else localStorage.removeItem(keyFor(RUN_KEY)); } catch { /* stockage indisponible */ }
}
export function loadMeta(): RunMeta {
  try {
    const raw = localStorage.getItem(keyFor(META_KEY));
    if (raw) {
      const m = { ...newMeta(), ...(JSON.parse(raw) as RunMeta) };
      // Avant Eldrin (04/11/2026), les améliorations d'Expérience étaient celles d'Augustus, sans préfixe.
      for (const u of UPGRADES) if (u.currency === 'xp' && m.upg[u.id] !== undefined) { m.upg[`augustus:${u.id}`] = m.upg[u.id]!; delete m.upg[u.id]; }
      // Avant le Sultan (21/11/2026) : une run gagnée prouve que le boss de l'acte 1 a déjà été battu.
      if (m.wins > 0 && !m.unlocks.includes(SULTAN_UNLOCK)) m.unlocks = [...m.unlocks, SULTAN_UNLOCK];
      // Mobilisation finale déjà achetée avant qu'elle ne demande le Titan du Reflet (22/11/2026) : elle reste débloquée.
      if ((m.upg.mobilisation_finale ?? 0) > 0 && !m.unlocks.includes('mobilisation_finale')) m.unlocks = [...m.unlocks, 'mobilisation_finale'];
      return m;
    }
  } catch { /* rien */ }
  return newMeta();
}
export function saveMeta(m: RunMeta): void { try { localStorage.setItem(keyFor(META_KEY), JSON.stringify(m)); } catch { /* rien */ } }
/** Fin de run : l'Essence divine gagnée rejoint la méta (l'Expérience y est versée à la fin de chaque combat, voir xpWon). */
export function closeRun(meta: RunMeta, run: RunState): RunMeta {
  return { ...meta, essence: meta.essence + run.essence, runs: meta.runs + 1, wins: meta.wins + (run.over?.won ? 1 : 0), designated: nextDesignated(meta, run) };
}
/** Après chaque run, le champion désigné est tiré au hasard parmi les champions débloqués, en évitant celui qu'on vient
 *  de jouer quand c'est possible : le joueur est poussé à alterner (05/11/2026). */
export function nextDesignated(meta: RunMeta, run: RunState): ChampionId {
  const open = CHAMPIONS.filter(c => !c.unlock || meta.unlocks.includes(c.unlock)).map(c => c.id);
  const pool = open.length > 1 ? open.filter(c => c !== run.champion) : open;
  return pickOne(rng(`${run.seed}|designated`), pool);
}

// ---------- Améliorations entre les runs ----------
export interface Upgrade {
  id: string;
  currency: 'essence' | 'xp';
  name: string;
  desc: string;
  max: number;
  /** Prix du niveau suivant (lvl = niveau déjà acheté). */
  cost: (lvl: number) => number;
  /** Améliorations d'Expérience : champions concernés (aucun = tous). */
  champions?: ChampionId[];
  /** Déblocage nécessaire (méta), et comment l'obtenir. */
  unlock?: { key: string; text: string };
}
/** Essence divine : améliorations des matchs ; Expérience : améliorations d'Augustus (document, 03/11/2026). */
export const UPGRADES: Upgrade[] = [
  { id: 'lassitude', currency: 'essence', name: 'Lassitude', desc: 'Seuil de défaite +1 par niveau (au plus 20 à l’acte 1, 30 à l’acte 2, 60 à l’acte 3).', max: 10, cost: l => 3 + l },
  { id: 'regeneration', currency: 'essence', name: 'Régénération', desc: 'Après un combat, tu gardes 5 % de lassitude de moins par niveau (jamais sous ton départ).', max: 10, cost: l => 4 + 2 * l,
    unlock: { key: 'regeneration', text: 'Fais une Offrande au camp abandonné' } },
  { id: 'mobilisation_initiale', currency: 'essence', name: 'Mobilisation initiale', desc: '+1 ressource au début de chaque combat par niveau.', max: 3, cost: l => [6, 12, 20][l]!,
    unlock: { key: 'mobilisation_initiale', text: 'Fais 2 Offrandes au Bazar de l’oasis' } },
  { id: 'incorruptible', currency: 'essence', name: 'Incorruptible', desc: 'Après une défaite, le combat recommence avec 50 % de la lassitude maximale de l’acte. Une relance par niveau et par run.', max: 3, cost: l => [12, 18, 25][l]!,
    unlock: { key: 'incorruptible', text: 'Fais 3 Offrandes à la Fontaine des Elfes, puis reviens-y' } },
  { id: 'parangon', currency: 'essence', name: 'Parangon', desc: 'Une relance d’Incorruptible part avec 5 % de lassitude de moins par niveau.', max: 5, cost: l => 3 + l,
    unlock: { key: 'parangon', text: 'Au Chantier d’un sceau, avec Incorruptible au niveau 1 ou plus' } },
  { id: 'mobilisation_finale', currency: 'essence', name: 'Mobilisation finale !', desc: 'Crée un 6e niveau (6 ressources par tour) à 50 de lassitude. Chaque niveau de bénédiction avance d’1 point de lassitude les niveaux à partir du sien : le 1er les niveaux 2 à 6, le 2e les niveaux 2 à 6 encore, le 3e les niveaux 3 à 6, etc.', max: 5, cost: l => [6, 9, 13, 18, 24][l]!,
    unlock: { key: 'mobilisation_finale', text: 'Bats le Titan du Reflet (mini-boss de l’acte 3)' } },
  { id: 'interet', currency: 'essence', name: 'Intérêt', desc: 'Tes gains d’or augmentent de 33 % par niveau (+100 % au niveau 3).', max: 3, cost: l => [8, 12, 16][l]!,
    unlock: { key: 'interet', text: 'Se débloque au marchand (contre des Offrandes)' } },
  { id: 'coffre', currency: 'essence', name: 'Coffre plein', desc: 'Tu commences la run avec 50 or de plus par niveau.', max: 4, cost: l => 5 + 3 * l,
    unlock: { key: 'coffre', text: 'Se débloque au marchand (contre des Offrandes)' } },
  { id: 'armee_elue', currency: 'xp', name: 'Armée élue', desc: 'Les régiments du deck de départ gagnent +10 % à leurs 5 stats par niveau.', max: 5, cost: l => 5 + 3 * l },
  { id: 'genie', currency: 'xp', name: 'Génie du champ de bataille', desc: 'Niveau 1 : les Tactiques à 2+ coûtent 1 de moins. Niveau 2 : celles à 1 aussi. Niveau 3 : celles à 3+ encore 1 de moins.', max: 3, cost: l => [6, 10, 14][l]! },
  { id: 'generalissime', currency: 'xp', name: 'Généralissime', desc: 'Les bonus de tes Leaders augmentent de 20 % par niveau.', max: 5, cost: l => 5 + 3 * l },
  { id: 'imperator', champions: ['augustus'], currency: 'xp', name: 'Imperator', desc: 'Tes Leaders coûtent 1 de moins.', max: 1, cost: () => 10 },
  { id: 'magister_equitum', champions: ['augustus'], currency: 'xp', name: 'Magister Equitum', desc: 'Tes régiments Montés gagnent +20 % d’ATK par niveau.', max: 5, cost: l => 4 + 2 * l },
  { id: 'praefectus', champions: ['augustus'], currency: 'xp', name: 'Praefectus Praetorio', desc: 'Tes régiments de niveau 4 et 5 coûtent 1 de moins.', max: 1, cost: () => 10 },
  { id: 'inepuisable', champions: ['eldrin'], currency: 'xp', name: 'Inépuisable', desc: 'Niveau 1 : toutes les 3 Tactiques jouées, pioche une carte. Niveau 2 : toutes les 2.', max: 2, cost: l => [8, 14][l]! },
  { id: 'protecteur_foret', champions: ['eldrin'], currency: 'xp', name: 'Protecteur de la forêt', desc: 'Tes régiments Élémentaux gagnent +10 % d’END et de Moral par niveau.', max: 5, cost: l => 4 + 2 * l },
  { id: 'fontaine', champions: ['eldrin'], currency: 'xp', name: 'Fontaine d’immortalité', desc: 'À chaque nœud, avant tout le reste, −1 lassitude par niveau.', max: 5, cost: l => 6 + 3 * l },
  // Sultan (Nathan, 21/11/2026 ; noms et prix proposés par Claude).
  { id: 'razzia', champions: ['sultan'], currency: 'xp', name: 'Razzia', desc: 'Quand l’adversaire défausse une carte (de sa main ou de sa pioche), il en défausse une de plus, au plus 1 fois par tour par niveau.', max: 3, cost: l => [8, 12, 16][l]! },
  { id: 'maitre_basilics', champions: ['sultan'], currency: 'xp', name: 'Maître des Basilics', desc: 'Tes régiments Basilics gagnent +5 % d’ATK, +10 % d’END et +10 % d’INI par niveau.', max: 5, cost: l => 4 + 2 * l },
  { id: 'caravanes', champions: ['sultan'], currency: 'xp', name: 'Caravanes du désert', desc: 'Tes régiments isolés coûtent 1 de moins par niveau.', max: 2, cost: l => [8, 14][l]! },
  { id: 'mirage_royal', champions: ['sultan'], currency: 'xp', name: 'Mirage royal', desc: 'Quand tu joues un Leader, son porteur gagne Mirage 1 par niveau.', max: 2, cost: l => [8, 14][l]! },
  // Maskin-Pa (Nathan, 06/12/2026 ; noms des trois dernières et prix proposés par Claude).
  { id: 'demonologie', champions: ['maskinpa'], currency: 'xp', name: 'Démonologie ancestrale', desc: 'Tes Démons à sacrifice gagnent +10 % d’ATK et d’END par niveau.', max: 5, cost: l => 4 + 2 * l },
  { id: 'expiation', champions: ['maskinpa'], currency: 'xp', name: 'Expiation', desc: 'Après une victoire, avant de calculer la lassitude gardée, chaque régiment sacrifié pendant le combat retire 1 point à ta lassitude de fin, ou autant que son niveau, jusqu’au niveau de cette amélioration (niveau 2 : 2 points pour un régiment de niveau 2 ou plus).', max: 3, cost: l => [8, 12, 16][l]! },
  { id: 'soif_pacte', champions: ['maskinpa'], currency: 'xp', name: 'Soif du pacte', desc: 'Tous les 5 points de lassitude gagnés par l’effet de tes cartes (4 au niveau 2, 3 au niveau 3), pioche 1 carte et gagne 1 ressource.', max: 3, cost: l => [8, 12, 16][l]! },
  { id: 'moisson_ames', champions: ['maskinpa'], currency: 'xp', name: 'Moisson des âmes', desc: 'Tous les 4 niveaux de régiments sacrifiés (3 au niveau 2, 2 au niveau 3), gagne 1 ressource et un régiment adverse au hasard perd 2 Moral.', max: 3, cost: l => [8, 12, 16][l]! },
];
/** Clé d'enregistrement : les améliorations d'Expérience sont propres à chaque champion. */
export const upgradeKey = (u: Upgrade, champ: ChampionId) => (u.currency === 'xp' ? `${champ}:${u.id}` : u.id);
export const upgradeLevel = (meta: RunMeta, u: Upgrade | string, champ: ChampionId = 'augustus') => {
  const up = typeof u === 'string' ? UPGRADES.find(x => x.id === u)! : u;
  return meta.upg?.[upgradeKey(up, champ)] ?? 0;
};
export const upgradesFor = (champ: ChampionId) => UPGRADES.filter(u => u.currency === 'essence' || !u.champions || u.champions.includes(champ));
/** Niveaux d'amélioration valables pour une run de ce champion (clés sans préfixe). */
export function runUpgrades(meta: RunMeta, champ: ChampionId): Record<string, number> {
  const out: Record<string, number> = {};
  for (const u of upgradesFor(champ)) { const l = upgradeLevel(meta, u, champ); if (l) out[u.id] = l; }
  return out;
}
/** Pourquoi une amélioration ne s'achète pas (null = achetable). */
export function cannotBuy(meta: RunMeta, u: Upgrade, champ: ChampionId = 'augustus'): string | null {
  const lvl = upgradeLevel(meta, u, champ);
  if (lvl >= u.max) return 'Niveau maximum';
  if (u.unlock && !meta.unlocks.includes(u.unlock.key)) return u.unlock.text;
  if (meta[u.currency] < u.cost(lvl)) return u.currency === 'essence' ? 'Pas assez d’Essence divine' : 'Pas assez d’Expérience';
  return null;
}
export function buyUpgrade(meta: RunMeta, id: string, champ: ChampionId = 'augustus'): RunMeta {
  const u = UPGRADES.find(x => x.id === id)!;
  if (cannotBuy(meta, u, champ)) return meta;
  const lvl = upgradeLevel(meta, u, champ);
  return { ...meta, [u.currency]: meta[u.currency] - u.cost(lvl), upg: { ...meta.upg, [upgradeKey(u, champ)]: lvl + 1 } };
}
