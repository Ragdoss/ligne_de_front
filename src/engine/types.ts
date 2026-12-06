// Types du moteur de règles de Ligne de Front.
// Règle d'or : l'état de partie est un objet JSON pur (aucune référence d'objet, aucune fonction),
// pour pouvoir le copier, le sauvegarder, le rejouer et l'envoyer sur le réseau.

export type PlayerId = 'A' | 'B';
export type Zone = 'avant' | 'arriere' | 'isole';
export type Faction = 'empire' | 'elfe' | 'demons' | 'nomades' | 'neutre';
export type CardType = 'Regiment' | 'Leader' | 'Tactique';

export type TargetRule =
  | 'none'
  | 'ennemi-arriere-ou-proie'
  | 'allie-quelconque'
  | 'allie-avec-leader'
  | 'lancier-allie'
  | 'empire-allie'
  | 'archer-allie'
  | 'elfe-allie'
  | 'demon-allie'
  | 'nomade-allie'
  | 'ennemi-quelconque'
  | 'ennemi-avec-leader'
  | 'ennemi-puis-case-vide'
  | 'ennemi-moral-brise'
  | 'ennemi-arriere'
  | 'elfe-allie-puis-case'
  | 'allie-avec-leader-puis-allie'
  | 'allie-avec-leader-puis-empire';

/** Définition d'une carte (données). Les champs optionnels décrivent les capacités spéciales. */
export interface CardDef {
  id: string;
  cardType: CardType;
  faction: Faction;
  niveau: number;
  cout: number;
  // Régiments
  types?: string[];
  slotType?: Zone;
  slotTypes?: Zone[];
  atk?: number;
  end?: number;
  arm?: number;
  ini?: number;
  mor?: number;
  startMor?: number;
  keywords?: string[];
  arrivesReady?: boolean;
  vieTours?: number;
  // Leaders
  typesRequired?: string[];
  bonusAtk?: number;
  bonusArm?: number;
  bonusIni?: number;
  bonusMor?: number;
  bonusEnd?: number;
  targetsEnemy?: boolean;
  requiresLeader?: boolean;
  requiresOwnEmpireLeaderToCast?: boolean;
  grantsKeywordOnAttach?: string;
  healOnAttach?: number;
  healMorOnAttach?: number;
  healCarrierEachTurn?: { end: number; mor: number };
  healEachTurn?: number;
  visionOnAttach?: boolean;
  tacticCostReduction?: number;
  moralPerAdjacentEmpireEachTurn?: boolean;
  soloWinsMoralCheck?: boolean;
  lassitudePerHealStep?: number;
  bonusNiveauOnAttach?: number;
  grantsReadyOnAttach?: boolean;
  // Tactiques
  targetRule?: TargetRule;
  effect?: string;
  dynamicCost?: 'frontEmpty' | 'brokenEnemyCount';
  elementalDiscount?: number;
  // Capacités de régiments
  armBonusWithLeader?: number;
  moralToLeaderCarriersEachTurn?: number;
  moralFloorWithLeader?: number;
  createsLieutenantOnArrival?: boolean;
  healAllMoralOnArrival?: boolean;
  generatesResourceEachTurn?: number;
  ralliesBrokenEmpireEachTurn?: number;
  healsMostInjuredEachTurn?: number;
  moralOnFullHeal?: number;
  stunsTargetOnAttack?: boolean;
  /** Effet doublé si le joueur contrôle un Élémentaux (Sérénité de la Forêt). */
  doubledWithElemental?: boolean;
  /** Bonus d'ATK contre les régiments Monté (Lanciers : 10 par défaut). */
  bonusVsMounted?: number;
  excludeFromMoralTotal?: boolean;
  onEnemyDeathMoral?: number;
  onAllyDeathMoralGain?: number;
  /** Régiment unique : un seul exemplaire en jeu à la fois, tous joueurs confondus. */
  unique?: boolean;
  /** Leader : le régiment porteur ne perd pas de Moral quand un allié est détruit (hors Moral brisé). */
  leaderNoAllyDeathMoralLoss?: boolean;
  onDeathDraw?: number;
  // Autres capacités (Démons, Nomades) pas encore portées : tolérées dans les données.
  [extra: string]: unknown;
}

export interface SlotRef {
  player: PlayerId;
  zone: Zone;
  idx: number;
}

export interface Unit {
  uid: number;
  cardId: string;
  controller: PlayerId;
  types: string[];
  keywords: string[];
  niveau: number;
  baseAtk: number;
  baseArm: number;
  ini: number;
  maxEnd: number;
  currentEnd: number;
  maxMor: number;
  currentMor: number;
  leader: string | null;
  leaderOwner: PlayerId | null;
  justDeployed: boolean;
  arrivesReady: boolean;
  brokenMorale: boolean;
  vieTours: number | null;
  isToken: boolean;
  // Effets temporaires (remis à zéro après chaque combat)
  tempAtk: number;
  tempDebuffAtk: number;
  tempArm: number;
  tempIni: number;
  ignoreArmor: boolean;
  stunned: boolean;
  /** uid du régiment (Rangers) qui a sonné cette unité, pour le bonus de Moral à la destruction. */
  stunnedBy: number | null;
  /** Formation en Carré : bonus d'Armure jusqu'au prochain tour de `squareOwner`. */
  squareArm: number;
  squareOwner: PlayerId | null;
  /** Pacte de Survie : pertes converties en lassitude pour `owner` jusqu'à son prochain tour. */
  pactShield: { owner: PlayerId; endAcc: number } | null;
  /** Blessé ce tour-ci par un Frondeur Nomade. */
  woundedByFrondeur: boolean;
  /** Compteur de tours (éclosion de l'Œuf de Dragon). */
  counter?: number;
  /** Tempête de Sable : perd Distance pour ce combat. */
  blinded?: boolean;
  /** Croissance : nombre de fois où le régiment a déjà grandi. */
  growthCount?: number;
  /** Prise de contrôle temporaire : rendu à `owner` à la fin du tour. */
  /** Régiment pris à `owner` : rendu en fin de tour, ou (`until`) quand son Moral se brise / quand le régiment `until` quitte le jeu. */
  borrowed?: { owner: PlayerId; until?: 'broken' | number } | null;
  /** Geôlier (roguelite) : captif du camp adverse — la carte d'origine et son propriétaire. */
  captiveOf?: string;
  captive?: PlayerId;
  /** Roguelite, Titan de la Discorde : attaques de ce régiment contre le Titan ; passage de son côté à régler après le combat. */
  discordeHits?: number;
  discordeSwitch?: boolean;
  /** Propriétaire d'origine (carte volée pour de bon) : sa carte retourne dans cette défausse. */
  owner?: PlayerId;
  /** Marque du chasseur : les régiments à Distance de ce joueur l'attaquent ce tour-ci. */
  markedBy?: PlayerId | null;
  /** Visez les faibles : les régiments avant de ce joueur l'attaquent ce tour-ci. */
  exposedTo?: PlayerId | null;
  /** Proie : désignée par ce joueur (Elfes) ; une seule à la fois, jusqu'à sa destruction. */
  prey?: PlayerId | null;
  /** ATK en plus contre la Proie de son camp, ce tour-ci (Volée de Flèches). */
  tempAtkVsPrey?: number;
  /** Racines immobilisantes : ne peut pas attaquer tant que ce joueur contrôle un Élémentaux. */
  rootedBy?: PlayerId | null;
  /** Racines protectrices : ne peut pas être détruit jusqu'au prochain tour de ce joueur. */
  guardOwner?: PlayerId | null;
  /** Gardien des chaînes : ATK retirée à ceux qui attaquent ses voisins. */
  chainsLoss?: number;
  /** Chaînes de l'Abîme (Offrande) : reste sonné jusqu'au prochain tour de ce joueur. */
  stunHold?: PlayerId | null;
  /** Dernier carré : ne perd pas de Moral à la mort d'un allié jusqu'au prochain tour de ce joueur. */
  steadyOwner?: PlayerId | null;
  /** Dernier carré (équilibrage 14, seconde passe) : ne perd plus jamais de Moral à la mort d'un allié. */
  steadyForever?: boolean;
  /** Rempart de chair : ne perd pas plus de 1 Moral par les attaques à chaque tour, jusqu'au prochain tour de ce joueur. */
  moralCapOwner?: PlayerId | null;
  moralCapMarker?: number;
  moralCapUsed?: number;
  /** Rançon d'Âmes : ATK gagnée pour les `lingerCombats` prochains combats (jusqu'à la fin du prochain tour du lanceur). */
  lingerAtk?: number;
  lingerCombats?: number;
  /** Tour où le Leader actuel a été attaché (Quartier-maître). */
  leaderSince?: number;
  /** Tour d'arrivée en jeu (Vaisseau de chair). */
  bornTurn?: number;
  /** Seigneur des holocaustes : nombre de passages d'un porteur sacrifié à un Démon invoqué (chacun : +5 ATK, +1 Moral). */
  leaderStacks?: number;
  /** Coup d'avance : Prime gagnée ce tour-ci (+ATK). */
  tempPrimeAtk?: number;
}

export interface HandCard {
  uid: number;
  cardId: string;
  /** Carte générée (Soin simple, Lieutenant créé…) : disparaît au lieu d'aller en défausse. */
  generated?: boolean;
  /** Peut être jouée sans respecter le niveau requis (renforts de scénario). */
  levelFree?: boolean;
  /** Réduction de coût propre à cet exemplaire (Suppôt Infernal, Charmeur de Basilics). */
  discount?: number;
  /** Disparaît de la main à la fin du tour (copie de Volée de Flèches). */
  ephemeral?: boolean;
  /** Copie gratuite d'Archéotacticiens : coût 0, détruite à la fin du tour de son propriétaire. */
  freeCopy?: boolean;
  /** Reine des Basilics : le régiment arrive en jeu avec Minions. */
  minion?: boolean;
  /** Capacocha : niveaux de Sacrifice ajoutés à ce régiment (Sacrifice niveau 1+ s'il n'en avait pas). */
  sacrificeBonus?: number;
  /** Dresseuse de basilics : bonus du régiment à son arrivée en jeu. */
  buff?: { atk?: number; end?: number; mor?: number };
}

export interface Board {
  avant: (Unit | null)[];
  arriere: (Unit | null)[];
  isole: Unit | null;
}

export interface PlayerState {
  /** Maître du bazar : tour du dernier bonus de Marché. */
  bazarAt?: number;
  id: PlayerId;
  faction: Faction;
  resource: number;
  level: number;
  points: number;
  deck: string[];
  /** Cartes de niveau 4-5 tenues hors de la pioche jusqu'au niveau 4. */
  reserve: string[];
  hand: HandCard[];
  discard: string[];
  board: Board;
  /** Reliquat d'Endurance soignée pour la Veilleuse des Sources. */
  healAcc: number;
  /** Tactiques jouées pendant le tour en cours. */
  tacticsThisTurn?: number;
  /** Oracle des épines : réduction de la prochaine Tactique du tour (`marker` = demi-tour). */
  oracle?: { marker: number; n: number };
  /** Formation en Carré : jusqu'à son prochain tour, ses régiments ciblés par une Tactique adverse gagnent de l'Armure. */
  squareGuard?: number;
  /** Cartes mises dans la défausse de ce joueur pendant le tour en cours. */
  discardedThisTurn?: number;
  /** Maître des pactes : tour (numéro de demi-tour) où la pioche a déjà été déclenchée. */
  pactDrawnAt?: number;
  /** Dernier tour (repère tour × 2 + joueur actif) où une Proie de ce joueur a été détruite (Hallali). */
  preyKilledAt?: number;
  /** Dryade corrompue : reliquat d'END de soins annulés. */
  dryadAcc?: number;
  /** Interrogatoire : surcoût de certaines cartes de ce joueur, pour toute la partie (cardId → +coût). */
  costTax?: Record<string, number>;
  /** Roguelite, Sceau impérial : le premier Leader de chaque tour coûte 1 de moins (tour où il a servi). */
  leaderSeal?: boolean;
  leaderSealTurn?: number;
  /** Roguelite, Inépuisable : une carte piochée toutes les N Tactiques jouées (compteur). */
  tacticDrawEvery?: number;
  tacticCount?: number;
  /** Roguelite, Flèche de chasse : sans Proie, le régiment adverse au Moral le plus bas le devient (début de tour). */
  huntArrow?: boolean;
  /** Roguelite, Bannière du chasseur insatiable : Proie détruite → un régiment adverse au hasard perd N END. */
  preyKillEnd?: number;
  /** Roguelite, Sablier du Sultan : au début de ses tours, l'adversaire défausse le dessus de sa pioche (N cartes). */
  turnMill?: number;
  /** Roguelite, Voile de mirage : au début de ses tours, son régiment au Moral le plus bas gagne Mirage N. */
  mirageLowest?: number;
  /** Roguelite, Razzia : chaque défausse adverse en entraîne une de plus, N fois par tour au plus (compteur du tour). */
  razzia?: number;
  razziaAt?: number;
  razziaUsed?: number;
  /** Roguelite (Maskin-Pa, 06/12/2026) : niveaux des régiments sacrifiés pendant le combat (lu après la victoire). */
  sacLog?: number[];
  /** Autel des offrandes : chaque sacrifice crée en main une carte à Offrande au hasard. */
  sacOffrande?: boolean;
  /** Moisson des âmes : tous les N niveaux sacrifiés, +1 ressource et un régiment adverse au hasard perd 2 Moral. */
  sacHarvest?: number;
  sacHarvestAcc?: number;
  /** Soif du pacte : tous les N points de lassitude gagnés par l'effet d'une carte, pioche 1 et +1 ressource. */
  cardLassDraw?: number;
  cardLassAcc?: number;
  /** Bannière de la fureur : chaque perte de Moral d'un de ses régiments lui donne +N ATK jusqu'à la fin du tour. */
  moralLossAtk?: number;
  /** Ressources perdues au début de son prochain tour (Rançonnement, Bourse de guerre). */
  resourcePenalty?: number;
  /** Avantage décisif : nombre d'exemplaires joués pour le combat de ce tour (repère de tour). */
  decisive?: { marker: number; count: number };
  /** Vent de l'aurore : régiment de référence pour le combat de ce tour. */
  aurora?: { marker: number; uid: number };
}

export type ChoiceKind =
  | 'vision'            // Vision : une des 3 prochaines tactiques du deck
  | 'promotionDiscard'  // Promotion : Leader de la main à défausser
  | 'promotionPick'     // Promotion : Leader révélé à piocher
  | 'recoverDemon'      // Suppôt Infernal : copie d'un Démon de la défausse (moins chère)
  | 'recoverDemonOs'    // Veilleur d'Os : récupérer un Démon de la défausse (ou rien)
  | 'ranconAmes'        // Rançon d'Âmes : lassitude payée (1 à 5)
  | 'tuteur'            // Tuteur Démoniaque : niveau de Démon cherché
  | 'handDiscard'       // Défausse de main au choix (Marché Noir, Frappez/Volez le ravitaillement)
  | 'relics'            // Chasseur de Reliques : régiment de la défausse adverse + stat gagnée
  | 'shadow'            // Marchand d'Ombres : carte de la main adverse à défausser
  | 'caravane'          // Caravane Marchande : carte de la défausse adverse à supprimer
  | 'ransomDesert'      // Rançon du Désert : carte de la défausse adverse à supprimer
  | 'frondeurStun'      // Frondeur Nomade : régiment adverse à sonner
  | 'offrande'          // Offrande X : payer (ou non) la lassitude pour l'effet renforcé
  | 'augure'            // Augure de l'Abîme : chaque carte regardée, au-dessus ou en dessous
  | 'grimoire'          // Grimoire interdit : cartes de la main remises sur la pioche
  | 'chuchoteur'        // Chuchoteur des abysses : garder ou défausser la carte du dessus
  | 'presage'           // Présage des sables : carte du dessus de la pioche adverse à défausser
  | 'marchandAmes'      // Marchand d'âmes : régiment de la défausse adverse à retirer
  | 'marche'            // Marché : défausser une carte pour en piocher une (ou non)
  | 'placeControlled'   // Prise de contrôle : case où poser le régiment pris (aucune case = défausse)
  | 'placeToken'        // Jeton à poser dans une case avant vide choisie (Éveil Élémentaire)
  | 'pacteSuccession'   // Pacte de succession : Offrande 0, 1 ou 2
  | 'ranconnement'      // Rançonnement : l'adversaire défausse une carte ou perdra 2 ressources
  | 'dresseuse'         // Dresseuse de basilics : carte de la défausse adverse à retirer
  | 'recupTactic'       // Récupérateur : Tactique de sa défausse à reprendre
  | 'mirageMorts'       // Mirage des morts : Tactique Nomade de sa défausse à rejouer
  | 'interrogatoire'    // Interrogatoire : carte de la main adverse à taxer (ou défausser)
  | 'necropole'         // Basilic de la nécropole : régiment Nomade de sa défausse dont l'arrivée est rejouée
  | 'reineBasilics'     // Reine des Basilics : Basilics de sa défausse à reprendre en main (autant qu'on veut)
  | 'pacteMineurCost'   // Pacte mineur : carte piochée qui coûtera 1 de moins
  | 'forgeron';         // Forgeron de campagne : régiment qui gagne +5 ARM permanent

export interface ChoiceOption {
  cardId?: string;
  handUid?: number;
  value?: number;
  stat?: 'atk' | 'arm';
  skip?: boolean;
  /** Position d'un régiment ciblé (affichage). */
  where?: string;
  /** Libellé prêt à afficher (sinon calculé à partir des autres champs). */
  label?: string;
  /** Case visée (pose d'un régiment pris). */
  slot?: { zone: 'avant' | 'arriere'; idx: number };
}

/**
 * Choix en attente. Les choix s'empilent dans une file (GameState.pending) ; seul le premier est actif.
 * Ses options sont calculées au moment où il devient actif (l'état a pu changer entre-temps).
 */
export interface PendingChoice {
  kind: ChoiceKind;
  player: PlayerId;
  /** Carte à l'origine du choix. */
  source: string;
  options: ChoiceOption[] | null;
  data: Record<string, number | string | null>;
}

/** Réglages de partie (valeurs par défaut = règles standard ; les scénarios les modifient). */
export interface GameConfig {
  layout: { avant: number; arriere: number };
  /** Roguelite, Titan de la Fracture : terrain coupé en deux terrains de 3 avant / 2 arrière qui ne communiquent pas. */
  split?: boolean;
  levelThresholds: Record<PlayerId, number[]>;
  defeatLassitude: Record<PlayerId, number>;
  moralCheck: boolean;
  /** Lassitude fixe donnée par la comparaison de Moral (sinon : niveau max des deux joueurs). */
  moralCheckLassitude: number | null;
  /** Lassitude automatique en fin de tour, par joueur. */
  endTurnLassitude: Record<PlayerId, number>;
  /** Tour à partir duquel « aucun régiment en fin de tour » fait perdre. */
  noRegimentDefeatFromTurn: Record<PlayerId, number>;
  /** Régiment (cardId) dont la destruction fait perdre son contrôleur. */
  mustSurvive: Partial<Record<PlayerId, string>>;
  handLimit: number;
  startingHand: number;
  /** false : piocher dans une pioche vide ne fait pas perdre (on ne pioche simplement rien). Absent = true. */
  emptyDeckDefeat?: boolean | Partial<Record<PlayerId, boolean>>;
  /** Victoire du joueur dès que ce tour commence (« tenir jusqu'au tour X »). */
  winAtTurn?: Partial<Record<PlayerId, number>>;
  /** Libération : ces régiments de `pid` passent dans l'autre camp quand leur Moral se brise. */
  liberation?: { pid: PlayerId; cardIds: string[] };
  /** Ces régiments ne peuvent pas être sacrifiés (invocation par sacrifice, Rituel de sang noir, Exécution exemplaire). */
  noSacrifice?: string[];
}

// ---------- Scénarios ----------
/** Condition sur les drapeaux d'une campagne à embranchements : tous ceux de `all`, aucun de `none`, au moins un de `any`. */
export interface FlagCond { all?: string[]; none?: string[]; any?: string[] }
/** Réponse proposée au joueur dans un dialogue : pose des drapeaux. */
export interface DialogChoice { label: string; set?: string[] }
export interface DialogLine {
  who: string;
  text: string;
  /** Campagne à embranchements : réplique affichée seulement si la condition est remplie. */
  if?: FlagCond;
  /** Réponses à choisir (le dialogue attend le choix avant de continuer). */
  choices?: DialogChoice[];
}
export interface ScenarioEvent {
  /** Campagne à embranchements : événement gardé seulement si la condition est remplie. */
  if?: FlagCond;
  turn: number;
  pid: PlayerId;
  dialog?: DialogLine[];
  resource?: number;
  /** Cartes ajoutées à la main (générées : elles ne vont pas en défausse). */
  giveCards?: string[];
  /** Les cartes données peuvent être jouées sans le niveau requis. */
  levelFree?: boolean;
  spawn?: { cardId: string; zone: 'avant' | 'arriere'; idx: number }[];
  /** Points de lassitude donnés au joueur (tutoriel : montrer la montée de niveau). */
  lassitude?: number;
}
/** Météo périodique : actif `duration` tours tous les `every` tours à partir de `first`. Tempête, ou nuit (sinon jour). */
export interface Weather { kind: 'tempete' | 'nuit'; first: number; every: number; duration: number }
/** Alarme : `pid` ne pose aucun régiment (ordinateur) avant l'alarme, donnée au tour `turn` ou à sa première perte. */
export interface Alarm { pid: PlayerId; turn: number; resource?: number; spawn?: ScenarioEvent['spawn']; dialog?: DialogLine[] }
export interface ScenarioRules {
  events: ScenarioEvent[];
  /** Convoi : avance d'une case vers la droite (rang arrière) tous les `every` tours à partir de `firstTurn`. */
  convoy?: { cardId: string; pid: PlayerId; firstTurn: number; every: number };
  /** Ressources gagnées par le perdant de la comparaison de Moral (base, ou level3 à partir du niveau 3). */
  moralCheckLostResource?: Partial<Record<PlayerId, { base: number; level3: number }>>;
  weather?: Weather;
  alarm?: Alarm;
  /** Aide de campagne : ATK des régiments du camp `weak` multipliée par `atk` ; END des régiments vitaux de `helped` multipliée par `vitalEnd`, et `vitalMor` Moral en plus (maximum et départ). */
  ease?: { weak: PlayerId; atk: number; helped: PlayerId; vitalEnd: number; vitalMor: number; vitalArm: number };
  /** Roguelite, Titan du Glissement : au début de chaque tour de l'adversaire de `victim`, ses régiments glissent d'une case
   *  vers la droite (ceux qui sortent sont détruits), sauf s'il a joué `tactic` ; `tactic` lui est donnée à chaque tour s'il ne l'a pas en main. */
  glissement?: { victim: PlayerId; tactic: string };
  /** Roguelite, mini-boss des Fragments : au début de chaque tour de `pid`, s'il a moins de `max` `cardId`, un apparaît au hasard. */
  fragments?: { pid: PlayerId; cardId: string; max: number };
  /** Roguelite, mini-boss de la Fracture : un tour sur deux de `victim` (ses tours impairs), chaque régiment qu'il déploie perd
   *  définitivement 10 % de ses stats, et son adversaire gagne 1 lassitude. */
  fracture?: { victim: PlayerId };
  /** Roguelite, boss de l'acte 2 : `titan` détruit → le terrain se scinde et `shards` apparaissent ; victoire quand ils sont tous détruits. */
  fractureBoss?: { pid: PlayerId; titan: string; shards: string[] };
  /** Roguelite, boss de l'acte 3 : un régiment adverse qui attaque `titan` pour la `switchAt`-ième fois passe du côté de `pid`. */
  discorde?: { pid: PlayerId; titan: string; switchAt: number };
  /** Roguelite, mini-boss de l'acte 3 (Titan du Reflet) : chaque régiment joué par l'adversaire de `pid` crée en face une copie
   *  à `pct` % de ses stats ; `pid` ne pose ses régiments qu'en face d'un régiment adverse. */
  reflet?: { pid: PlayerId; pct: number };
  /** Roguelite, mini-boss de l'acte 2 (le Geôlier, 06/12/2026) : chaque régiment de `victim` détruit (hors jetons et sacrifices)
   *  devient un captif `token` chez `pid` (ATK 0, son END, Moral = son niveau, n'attaque pas, hors Moral total). Un captif
   *  détruit revient dans la main de `victim` ; ceux qui restent captifs à la fin quittent le deck de la run. */
  geolier?: { victim: PlayerId; pid: PlayerId; token: string };
  /** Roguelite, mini-boss de l'acte 2 (le Percepteur) : tant que `wagon` (convoi de `pid`) est en jeu, `victim` perd `tax`
   *  ressource au début de chacun de ses tours ; s'il sort du terrain, la partie continue (malus de run, voir run.ts). */
  percepteur?: { victim: PlayerId; pid: PlayerId; wagon: string; tax: number };
  /** Roguelite, mini-boss de l'acte 3 (la Famine) : au début de chaque tour de `pid`, `victim` défausse `mill` cartes de sa
   *  pioche ; chaque régiment ainsi défaussé nourrit `titan` (+5 ATK, +10 END) et perd définitivement 5 END et 1 Moral. */
  famine?: { victim: PlayerId; pid: PlayerId; titan: string; mill: number };
}
export interface ScenarioSetup extends ScenarioRules {
  start?: Partial<Record<PlayerId, { avant?: Record<string, string>; arriere?: Record<string, string>; isole?: string }>>;
  startHand?: Partial<Record<PlayerId, string[]>>;
  startLevel?: Partial<Record<PlayerId, number>>;
  /** Unités de départ : stats imposées (garnison de la ville assiégée), END en moins (sceau), Minions. */
  startOverrides?: Record<string, { atk?: number; end?: number; arm?: number; ini?: number; mor?: number; endLoss?: number; minion?: boolean }>;
  /** Ressources supplémentaires au départ (aide après plusieurs défaites en campagne). */
  startResource?: Partial<Record<PlayerId, number>>;
  /** Cartes piochées en plus au départ (mode Histoire de la campagne). */
  startDraw?: Partial<Record<PlayerId, number>>;
  /** Roguelite, Sceau impérial. */
  leaderSeal?: Partial<Record<PlayerId, boolean>>;
  /** Roguelite : Inépuisable, Flèche de chasse, Bannière du chasseur insatiable. */
  tacticDrawEvery?: Partial<Record<PlayerId, number>>;
  huntArrow?: Partial<Record<PlayerId, boolean>>;
  preyKillEnd?: Partial<Record<PlayerId, number>>;
  /** Roguelite (Sultan) : Sablier du Sultan, Voile de mirage, Razzia. */
  turnMill?: Partial<Record<PlayerId, number>>;
  mirageLowest?: Partial<Record<PlayerId, number>>;
  razzia?: Partial<Record<PlayerId, number>>;
  /** Roguelite (Maskin-Pa) : Autel des offrandes, Moisson des âmes, Soif du pacte, Bannière de la fureur. */
  sacOffrande?: Partial<Record<PlayerId, boolean>>;
  sacHarvest?: Partial<Record<PlayerId, number>>;
  cardLassDraw?: Partial<Record<PlayerId, number>>;
  moralLossAtk?: Partial<Record<PlayerId, number>>;
  /** Roguelite : lassitude de départ (le niveau suit). */
  startLassitude?: Partial<Record<PlayerId, number>>;
}
export interface ScenarioRuntime extends ScenarioRules {
  fired: string[];
  convoyHold: number;
  /** Alarme donnée (et renforts déjà arrivés). */
  alarmRaised?: boolean;
  alarmDone?: boolean;
  /** Régiments libérés (Libération). */
  liberated?: number;
  /** Glissement : la victime a tenu bon pour le prochain glissement. */
  holdGround?: boolean;
  /** Percepteur : le chariot du tribut est sorti du terrain. */
  tributeEscaped?: boolean;
}

/** Roguelite : malus définitifs infligés pendant la partie à un exemplaire de carte (appliqués à la run après la partie). */
export interface RunMod { atk?: number; end?: number; arm?: number; ini?: number; mor?: number; cout?: number; bonusPct?: number; /** Fragments de réalité détruits par cet exemplaire. */ frag?: number }

export interface GameState {
  config: GameConfig;
  players: Record<PlayerId, PlayerState>;
  active: PlayerId;
  /** Joueur qui a commencé la partie (A par défaut) : le tour avance quand l'autre finit le sien. */
  first?: PlayerId;
  turn: number;
  nextUid: number;
  rng: number;
  pending: PendingChoice[];
  scenario: ScenarioRuntime | null;
  /** Roguelite : malus définitifs par id de carte (exemplaire), cumulés pendant la partie. */
  runMods?: Record<string, RunMod>;
  over: { winner: PlayerId; reason: string } | null;
}

export type Action =
  | { type: 'play'; handUid: number; target?: SlotRef; target2?: SlotRef }
  | { type: 'choose'; option: number }
  | { type: 'endTurn' };

export type GameEvent =
  | { type: 'turnStart'; player: PlayerId; turn: number; resource: number; leftover: number; drawn: string[]; blocked: number }
  | { type: 'cardPlayed'; player: PlayerId; cardId: string; cost: number }
  | { type: 'deployed'; player: PlayerId; uid: number; cardId: string; slot: SlotRef }
  | { type: 'leaderAttached'; player: PlayerId; leaderId: string; uid: number; cardId: string }
  | { type: 'combatStart'; player: PlayerId }
  | { type: 'attack'; attacker: number; attackerCard: string; target: number; targetCard: string; atk: number; arm: number; damage: number; moralLoss: number; end: number; mor: number }
  | { type: 'stunned'; uid: number; cardId: string; by: number | null }
  | { type: 'skipAttack'; uid: number; cardId: string; reason: 'stunned' | 'noAtk' | 'rooted' | 'aurora' }
  | { type: 'destroyed'; player: PlayerId; uid: number; cardId: string; cause: 'end' | 'moral' | 'both' | 'effect'; lassitude: number }
  | { type: 'heal'; uid: number; cardId: string; end: number; mor: number; source: string }
  | { type: 'moralLoss'; uid: number; cardId: string; amount: number; source: string }
  | { type: 'lassitude'; player: PlayerId; amount: number; total: number; source: string }
  | { type: 'levelUp'; player: PlayerId; level: number }
  | { type: 'reserveJoined'; player: PlayerId; count: number }
  | { type: 'moralCheck'; totals: Record<PlayerId, number>; loser: PlayerId | null; amount: number }
  | { type: 'resource'; player: PlayerId; amount: number; source: string }
  | { type: 'draw'; player: PlayerId; cardId: string; source: string }
  | { type: 'generated'; player: PlayerId; cardId: string; source: string }
  | { type: 'returnedToHand'; player: PlayerId; cardId: string }
  | { type: 'moved'; uid: number; cardId: string; from: SlotRef; to: SlotRef }
  | { type: 'leaderDestroyed'; uid: number; cardId: string; leaderId: string }
  | { type: 'left'; player: PlayerId; uid: number; cardId: string; reason: 'lifespan' | 'titan' }
  | { type: 'effect'; key: string; player: PlayerId; cardId: string; data?: Record<string, unknown> }
  | { type: 'choice'; player: PlayerId; kind: ChoiceKind }
  | { type: 'discarded'; player: PlayerId; cardId: string; source: string }
  | { type: 'intercepted'; player: PlayerId; cardId: string; saboteur: number; moralLoss: number }
  | { type: 'freeCopy'; player: PlayerId; cardId: string }
  | { type: 'sacrificed'; player: PlayerId; uid: number; cardId: string; forCard: string }
  | { type: 'dialog'; lines: DialogLine[] }
  | { type: 'gameOver'; winner: PlayerId; reason: string };

export type ActionResult =
  | { ok: true; state: GameState; events: GameEvent[] }
  | { ok: false; error: string };
