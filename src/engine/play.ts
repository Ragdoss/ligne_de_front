// Jouer une carte : coût, conditions, cibles valides, effets (régiments, Leaders, tactiques, effets d'arrivée).
// Les effets qui demandent une décision passent par la file de choix (voir choices.ts).

import { volley } from './combat';
import { Ctx, addKeyword, baseCard, card, keywordValue, opponentOf } from './ctx';
import type { CardDef, HandCard, PlayerId, SlotRef, Unit } from './types';

/** Régiment Basilic (Reine des Basilics). */
export const isBasilicRegiment = (id: string): boolean => card(id).cardType === 'Regiment' && !!card(id).types?.includes('Basilic');

// ---------- Coût ----------
export function tacticReduction(ctx: Ctx, p: PlayerId): number {
  return ctx.units(p).reduce((n, u) => n + (u.leader ? card(u.leader).tacticCostReduction ?? 0 : 0)
    + ((card(u.cardId).unitTacticCostReduction as number | undefined) ?? 0), 0); // Vision, Lettrée du Conclave
}
/** Oracle des épines : réduction de la prochaine Tactique du tour, gagnée par la lassitude venue des cartes. */
let skipOracle = false;
export function oracleDiscount(ctx: Ctx, p: PlayerId): number {
  const o = ctx.player(p).oracle;
  return !skipOracle && o && o.marker === ctx.turnMarker() ? o.n : 0;
}
export function dynamicRawCost(ctx: Ctx, c: CardDef, p: PlayerId): number {
  if (c.dynamicCost === 'frontEmpty') return ctx.player(p).board.avant.filter(u => !u).length;
  if (c.dynamicCost === 'brokenEnemyCount') return ctx.units(opponentOf(p)).filter(u => u.brokenMorale).length;
  return 0;
}
export function cardCost(ctx: Ctx, p: PlayerId, h: HandCard): number {
  if (h.freeCopy) return 0;
  const c = card(h.cardId);
  if (c.dynamicCost) {
    const raw = dynamicRawCost(ctx, c, p);
    return raw <= 0 ? 0 : Math.max(0, raw - tacticReduction(ctx, p) - oracleDiscount(ctx, p));
  }
  let cost = c.cout - (h.discount ?? 0) + (ctx.player(p).costTax?.[baseCard(c.id)] ?? 0); // Interrogatoire : surcoût de toutes les copies
  if (c.types?.includes('Basilic')) {
    for (const u of ctx.units(p)) cost -= (card(u.cardId).basilicCostReduction as number | undefined) ?? 0;
  }
  if (c.elementalDiscount && ctx.controlsElemental(p)) cost -= c.elementalDiscount;
  if (c.cardType === 'Tactique') cost -= tacticReduction(ctx, p) + oracleDiscount(ctx, p);
  if (c.cardType === 'Leader') for (const u of ctx.units(p)) cost -= (card(u.cardId).leaderCostReduction as number | undefined) ?? 0; // Le Commandant
  if (c.cardType === 'Leader' && ctx.player(p).leaderSeal && ctx.player(p).leaderSealTurn !== ctx.s.turn) cost -= 1; // Sceau impérial (roguelite)
  return Math.max(0, cost);
}

/** Coût réel avec la cible : moins cher contre ta Proie (Racines, Changement Tectonique), +1 pour une Tactique
 *  qui cible un régiment à toi désigné comme Proie par l'adversaire. */
export function targetedCost(ctx: Ctx, p: PlayerId, h: HandCard, target?: SlotRef): number {
  let cost = cardCost(ctx, p, h);
  const c = card(h.cardId);
  const u = target ? ctx.unitAt(target) : null;
  if (c.cardType !== 'Tactique' || !u || h.freeCopy) return cost;
  if (u.prey === p && c.costVsPrey !== undefined) cost = Math.min(cost, c.costVsPrey as number);
  if (u.controller === p && u.prey === opponentOf(p)) cost += 1;
  return cost;
}

// ---------- Jouabilité ----------
/** Raison pour laquelle la carte ne peut pas être jouée maintenant (null = jouable, hors choix de cible). */
export function unplayableReason(ctx: Ctx, p: PlayerId, h: HandCard): string | null {
  const c = card(h.cardId);
  const pl = ctx.player(p);
  if (c.niveau > pl.level && !h.levelFree) return 'level';
  if (c.unique && [...ctx.units('A'), ...ctx.units('B')].some(u => baseCard(u.cardId) === baseCard(c.id) || (u.leader && baseCard(u.leader) === baseCard(c.id)))) return 'unique'; // un seul en jeu, tous joueurs confondus
  if (c.dynamicCost && dynamicRawCost(ctx, c, p) <= 0 && !h.freeCopy) return 'noEffect';
  if (cardCost(ctx, p, h) > pl.resource && !(c.costVsPrey !== undefined && ctx.preyOf(p) && (c.costVsPrey as number) <= pl.resource)) return 'resource';
  if (c.requiresOwnEmpireLeaderToCast && !ctx.units(p).some(u => u.types.includes('Empire') && u.leader)) return 'condition';
  switch (c.effect) {
    case 'tectonique': {
      const b = ctx.player(opponentOf(p)).board;
      const slots = [...b.avant, ...b.arriere];
      if (!slots.some(Boolean) || !slots.some(x => !x)) return 'condition';
      break;
    }
    case 'eveilElementaire': if (!pl.board.avant.some(u => !u)) return 'condition'; break;
    case 'promotion': if (!pl.deck.some(id => card(id).cardType === 'Leader')) return 'condition'; break; // Équilibrage 14 : plus de Leader à défausser
    case 'tuteurDemoniaque': if (!pl.deck.some(id => isDemonRegiment(id))) return 'condition'; break;
    case 'halteConvoi': if (!ctx.s.scenario?.convoy) return 'scenarioOnly'; break;
  }
  return null;
}

export const isDemonRegiment = (id: string) => card(id).cardType === 'Regiment' && !!card(id).types?.includes('Démon');

/** La carte demande-t-elle une cible ? Et une seconde ? */
export function targetCount(c: CardDef): 0 | 1 | 2 {
  if (c.cardType === 'Tactique') {
    if (c.targetRule === 'none') return 0;
    if (c.targetRule === 'ennemi-puis-case-vide' || c.targetRule === 'elfe-allie-puis-case'
      || c.targetRule === 'allie-avec-leader-puis-allie' || c.targetRule === 'allie-avec-leader-puis-empire') return 2;
  }
  return 1;
}

function targetsOpponent(c: CardDef): boolean {
  return (c.cardType === 'Tactique' && (c.targetRule === 'ennemi-quelconque' || c.targetRule === 'ennemi-arriere-ou-proie' || c.targetRule === 'ennemi-avec-leader' || c.targetRule === 'ennemi-puis-case-vide' || c.targetRule === 'ennemi-moral-brise' || c.targetRule === 'ennemi-arriere'))
    || (c.cardType === 'Leader' && !!c.targetsEnemy);
}

/** Première cible valide pour la carte jouée par `p`. */
export function validFirstTarget(ctx: Ctx, p: PlayerId, c: CardDef, ref: SlotRef): boolean {
  if (ref.player !== (targetsOpponent(c) ? opponentOf(p) : p)) return false;
  const u = ctx.unitAt(ref);
  // Scénario : certains régiments ne peuvent pas être sacrifiés (Forteresse enchaînée, campagne 5).
  const sacrifice = (c.cardType === 'Regiment' && !!c.sacrificeMinLevel) || c.effect === 'rituelSang' || c.effect === 'executionExemplaire';
  if (sacrifice && u && ctx.s.config.noSacrifice?.includes(u.cardId)) return false;
  if (c.cardType === 'Regiment') {
    // Titan du Reflet (roguelite) : son camp ne pose ses régiments qu'en face d'un régiment adverse.
    const rf = ctx.s.scenario?.reflet;
    if (rf && rf.pid === p && !ctx.unitAt({ player: opponentOf(p), zone: ref.zone, idx: ref.idx })) return false;
    const min = c.sacrificeMinLevel as number | undefined;
    if (min) return !!u && (c.slotTypes ?? [c.slotType]).includes(ref.zone) && u.niveau >= min; // invocation par sacrifice
    const zones = c.slotTypes ?? [c.slotType];
    return zones.includes(ref.zone) && !u;
  }
  if (!u) return false;
  // Capitaine de la Garde : son porteur ne peut pas être ciblé par les Tactiques adverses.
  if (c.cardType === 'Tactique' && ref.player !== p && u.leader && card(u.leader).untargetableByEnemyTactics) return false;
  if (c.cardType === 'Leader') {
    if (c.requiresLeader && !u.leader) return false;
    if (!c.requiresLeader && !c.targetsEnemy && u.leader) return false; // un seul Leader par régiment
    const any = c.typesRequiredAny as string[] | undefined; // Leaders bicolores : porteur de l'une ou l'autre race
    if (any && !any.some(t => u.types.includes(t))) return false;
    return (c.typesRequired ?? []).every(t => u.types.includes(t));
  }
  // Prise de contrôle : régiment avant ou arrière (sans case libre de ton côté, il partira en défausse).
  if (c.needsFreeSlot && ref.zone === 'isole') return false;
  if (c.targetNotBroken && u.brokenMorale) return false; // Manipulation des faibles
  const maxLvl = c.maxTargetLevel as number | undefined;
  if (maxLvl !== undefined && u.niveau > maxLvl) return false;
  switch (c.targetRule) {
    case 'ennemi-moral-brise': return u.brokenMorale;
    case 'ennemi-arriere': return ref.zone === 'arriere';
    case 'ennemi-arriere-ou-proie': return ref.zone === 'arriere' || (ref.zone === 'avant' && u.prey === opponentOf(ref.player));
    case 'ennemi-puis-case-vide': return ref.zone !== 'isole';
    case 'elfe-allie-puis-case': return ref.zone !== 'isole' && u.types.includes('Elfe');
    case 'allie-quelconque': case 'ennemi-quelconque': return true;
    case 'lancier-allie': return u.types.includes('Lancier');
    case 'empire-allie': return u.types.includes('Empire');
    case 'archer-allie': return u.types.includes('Archer');
    case 'elfe-allie': return u.types.includes('Elfe');
    case 'demon-allie': return u.types.includes('Démon');
    case 'nomade-allie': return u.types.includes('Nomade');
    case 'allie-avec-leader': case 'ennemi-avec-leader': return !!u.leader;
    case 'allie-avec-leader-puis-allie': case 'allie-avec-leader-puis-empire': return !!u.leader && ref.zone !== 'isole';
    default: return false;
  }
}

export function validSecondTarget(ctx: Ctx, c: CardDef, first: SlotRef, ref: SlotRef): boolean {
  if (ref.zone === 'isole') return false;
  // Terrain scindé : un déplacement ne passe pas d'un terrain à l'autre.
  if ((c.targetRule === 'ennemi-puis-case-vide' || c.targetRule === 'elfe-allie-puis-case') && !ctx.sameSeg(first, ref)) return false;
  if (c.targetRule === 'ennemi-puis-case-vide') return ref.player === first.player && !ctx.unitAt(ref);
  if (c.targetRule === 'elfe-allie-puis-case') return ref.player === first.player && !(ref.zone === first.zone && ref.idx === first.idx);
  if (c.targetRule === 'allie-avec-leader-puis-allie' || c.targetRule === 'allie-avec-leader-puis-empire') {
    // Rite de passation, Ordre de relève : le Leader passe sur un autre de tes régiments sans Leader, qui peut le porter.
    const from = ctx.unitAt(first), to = ctx.unitAt(ref);
    if (!from?.leader || !to || to === from || to.leader || ref.player !== first.player) return false;
    if (c.targetRule === 'allie-avec-leader-puis-empire' && !to.types.includes('Empire')) return false;
    const l = card(from.leader);
    const any = l.typesRequiredAny as string[] | undefined;
    if (any && !any.some(t => to.types.includes(t))) return false;
    return (l.typesRequired ?? []).every(t => to.types.includes(t));
  }
  return false;
}

/** Carte d'une main, avec ce que la main y a changé (Capacocha : Sacrifice gagné ou relevé). */
export function handCardDef(h: HandCard): CardDef {
  const c = card(h.cardId);
  if (!h.sacrificeBonus || c.cardType !== 'Regiment') return c;
  const base = (c.sacrificeMinLevel as number | undefined) ?? 0;
  return { ...c, sacrificeMinLevel: base + h.sacrificeBonus, ...(base ? {} : { sacrificeGainsStats: false, sacrificeGainsKeywords: false }) } as CardDef;
}

// ---------- Jouer ----------
export function playCard(ctx: Ctx, p: PlayerId, handUid: number, target?: SlotRef, target2?: SlotRef): string | null {
  const pl = ctx.player(p);
  const hIdx = pl.hand.findIndex(h => h.uid === handUid);
  if (hIdx === -1) return 'notInHand';
  const h = pl.hand[hIdx]!;
  const c = handCardDef(h);
  const why = unplayableReason(ctx, p, h);
  if (why) return why;
  const n = targetCount(c);
  if (n >= 1 && (!target || !validFirstTarget(ctx, p, c, target))) return 'badTarget';
  if (n === 2 && (!target2 || !validSecondTarget(ctx, c, target!, target2))) return 'badTarget2';

  const cost = targetedCost(ctx, p, h, target);
  if (cost > pl.resource) return 'resource';
  // Oracle des épines : la réduction est consommée par cette Tactique ; si elle dépassait son coût, une carte piochée.
  const od = c.cardType === 'Tactique' && !h.freeCopy ? oracleDiscount(ctx, p) : 0;
  let oracleDraw = false;
  if (od) { skipOracle = true; const raw = targetedCost(ctx, p, h, target); skipOracle = false; pl.oracle = undefined; oracleDraw = od > raw; }
  pl.resource -= cost;
  if (c.cardType === 'Leader' && pl.leaderSeal && pl.leaderSealTurn !== ctx.s.turn) pl.leaderSealTurn = ctx.s.turn;
  pl.hand.splice(hIdx, 1);
  ctx.emit({ type: 'cardPlayed', player: p, cardId: c.id, cost });

  if (c.cardType === 'Regiment') deployRegiment(ctx, p, c, target!, h.minion, h.buff);
  else if (c.cardType === 'Leader') attachLeader(ctx, p, c, ctx.unitAt(target!)!);
  else {
    if (!h.generated) ctx.discard(p, c.id, true);
    pl.tacticsThisTurn = (pl.tacticsThisTurn ?? 0) + 1;
    if (oracleDraw) ctx.draw(p, 'oracle_epines');
    // Inépuisable (roguelite) : une carte piochée toutes les N Tactiques.
    if (pl.tacticDrawEvery) { pl.tacticCount = (pl.tacticCount ?? 0) + 1; if (pl.tacticCount % pl.tacticDrawEvery === 0) ctx.draw(p, 'inepuisable'); }
    // Formation en Carré adverse : ses régiments ciblés gagnent de l'Armure avant la résolution.
    const guard = ctx.player(opponentOf(p)).squareGuard;
    if (guard) for (const ref of [target, target2]) {
      const u = ref && ref.player !== p ? ctx.unitAt(ref) : null;
      if (u) { u.squareArm += guard; u.squareOwner = opponentOf(p); ctx.emit({ type: 'effect', key: 'formationGuard', player: opponentOf(p), cardId: 'formation_carre', data: { uid: u.uid, arm: guard } }); }
    }
    resolveTactic(ctx, p, c, target, target2);
    // Volée de Flèches : une copie qui coûte 1 de plus revient en main, jusqu'à la fin du tour.
    if (c.echoCopy && !ctx.over) {
      const copy = ctx.addToHand(p, c.id, { generated: true, ephemeral: true, discount: (h.discount ?? 0) - ((c.echoCopy as number) ?? 1) });
      ctx.emit({ type: 'generated', player: p, cardId: copy.cardId, source: c.id });
    }
    if (!ctx.over) onTacticPlayed(ctx, p);
  }
  return null;
}

/** Déclencheurs « chaque fois que tu joues une Tactique » (Elfes de la première vague). */
function onTacticPlayed(ctx: Ctx, p: PlayerId): void {
  const q = opponentOf(p);
  for (const u of ctx.units(p)) {
    if (ctx.over) return;
    const d = card(u.cardId);
    const bonus = d.atkPerTacticThisTurn as number | undefined; // Danseuses des lames
    if (bonus && !u.brokenMorale) u.tempAtk += bonus; // capacité du régiment : perdue au Moral brisé
    const every = d.drawEveryTactics as number | undefined; // Chœur des saisons
    if (every) {
      u.counter = (u.counter ?? 0) + 1;
      if (u.counter % every === 0) ctx.draw(p, u.cardId);
    }
    const ping = d.tacticPing as number | undefined; // Lyra
    if (ping) {
      let t: Unit | null = d.tacticPingPreyFirst ? ctx.preyOf(p) : null; // Lyra : la Proie d'abord
      if (!t) for (const e of ctx.units(q)) { const r = ctx.slotOf(e.uid); if (r && r.zone !== 'isole' && (!t || e.currentEnd < t.currentEnd)) t = e; }
      if (!t) continue;
      t.currentEnd = Math.max(0, t.currentEnd - ping);
      ctx.emit({ type: 'effect', key: 'lyraPing', player: p, cardId: u.cardId, data: { uid: t.uid, target: t.cardId, damage: ping } });
      if (t.currentEnd <= 0) ctx.destroy(t, 'end');
    }
  }
}

function deployRegiment(ctx: Ctx, p: PlayerId, c: CardDef, ref: SlotRef, minion = false, buff?: HandCard['buff']): void {
  const pl = ctx.player(p);
  const u = ctx.makeUnit(c.id, p);
  if (buff) { // Dresseuse de basilics
    u.baseAtk += buff.atk ?? 0;
    if (buff.end) { u.maxEnd += buff.end; u.currentEnd += buff.end; }
    if (buff.mor) { u.maxMor += buff.mor; u.currentMor += buff.mor; }
  }
  if (minion) addKeyword(u, 'Minions'); // Basilic repris par la Reine des Basilics
  // Fracture (roguelite) : un tour sur deux, le régiment déployé perd définitivement 10 % de ses stats ; l'adversaire gagne 1 lassitude.
  if (ctx.fractured(p)) {
    const cut = (v: number) => Math.round(v * 0.1);
    const d = { atk: -cut(u.baseAtk), end: -cut(u.maxEnd), arm: -cut(u.baseArm), ini: -cut(u.ini), mor: -cut(u.maxMor) };
    u.baseAtk += d.atk; u.maxEnd += d.end; u.currentEnd = u.maxEnd; u.baseArm += d.arm; u.ini += d.ini; u.maxMor += d.mor; u.currentMor = u.maxMor;
    ctx.permaDebuff(p, c.id, Object.fromEntries(Object.entries(d).filter(([, v]) => v)));
    ctx.gainLassitude(opponentOf(p), 1, 'fracture');
  }
  if (c.readyIfTacticThisTurn && (pl.tacticsThisTurn ?? 0) > 0) u.arrivesReady = true; // Chevaucheurs du mirage
  const min = c.sacrificeMinLevel as number | undefined;
  let sacLevel = 0, sacCard: string | null = null;
  if (min) {
    // Invocation par sacrifice : le régiment sacrifié est détruit (avec ses conséquences habituelles).
    const sac = ctx.unitAt(ref)!;
    if (c.sacrificeGainsStats) {
      u.baseAtk += sac.baseAtk; u.maxEnd += sac.maxEnd; u.currentEnd += sac.maxEnd; u.baseArm += sac.baseArm; u.ini += sac.ini;
    }
    if (c.sacrificeGainsMor) { u.maxMor += sac.maxMor; u.currentMor += sac.maxMor; }
    if (c.sacrificeGainsKeywords) for (const k of sac.keywords) addKeyword(u, k);
    sacLevel = sac.niveau; sacCard = sac.cardId;
    // Roguelite, Démon rongé par les Titans : un Leader adverse en jeu perd définitivement une part de ses bonus.
    const drain = c.titanLeaderDrain as number | undefined;
    if (drain) {
      const carriers = ctx.units(opponentOf(p)).filter(x => x.leader && x.leaderOwner === opponentOf(p));
      const t = carriers[ctx.randomInt(carriers.length)];
      if (t) ctx.permaDebuff(opponentOf(p), t.leader!, { bonusPct: -drain * sac.niveau });
    }
    const fgive = card(sac.cardId).sacrificeGivesFormationAtk as number | undefined; // Conscrits du Pacte
    if (fgive) u.baseAtk += fgive * ctx.rowNeighbors(ref).filter(x => x.uid !== sac.uid && x.types.includes('Empire')).length;
    if (sac.leader && card(sac.leader).sacrificeGivesEmpire && !u.types.includes('Empire')) u.types = [...u.types, 'Empire']; // Chapelain
    const grant = card(sac.cardId).onSacrificeGrant as { keywords?: string[]; arrivesReady?: boolean } | undefined;
    if (grant) {
      for (const k of grant.keywords ?? []) addKeyword(u, k);
      if (grant.arrivesReady) u.arrivesReady = true;
    }
    ctx.emit({ type: 'sacrificed', player: p, uid: sac.uid, cardId: sac.cardId, forCard: c.id });
    // Seigneur des holocaustes : son porteur sacrifié pour invoquer un Démon, il passe sur le Démon invoqué et grandit.
    let heir: { id: string; owner: PlayerId; stacks: number } | null = null;
    const hol = sac.leader ? card(sac.leader).holocaustLeader as { atk: number; mor: number } | undefined : undefined;
    if (hol && u.types.includes('Démon')) {
      heir = { id: sac.leader!, owner: sac.leaderOwner ?? p, stacks: (sac.leaderStacks ?? 0) + 1 };
      sac.leader = null; sac.leaderOwner = null;
    }
    const born = sac.bornTurn ?? ctx.s.turn;
    ctx.destroy(sac, 'effect');
    if (ctx.over) return;
    afterSacrifice(ctx, p, sac.cardId, born, sac.niveau);
    if (ctx.over) return;
    if (heir) {
      const l = card(heir.id);
      u.leader = heir.id; u.leaderOwner = heir.owner; u.leaderStacks = heir.stacks;
      const mor = (l.bonusMor ?? 0) + heir.stacks * hol!.mor;
      if (mor) { u.maxMor += mor; u.currentMor += mor; }
      if (l.bonusEnd) { u.maxEnd += l.bonusEnd; u.currentEnd += l.bonusEnd; }
      if (l.grantsKeywordOnAttach) addKeyword(u, l.grantsKeywordOnAttach);
      ctx.emit({ type: 'effect', key: 'holocaust', player: p, cardId: heir.id, data: { stacks: heir.stacks } });
    }
  }
  if (u.types.includes('Basilic') && ctx.units(p).some(x => card(x.cardId).grantsBasilicsArriveReady)) u.arrivesReady = true;
  ctx.setAt(ref, u);
  // Titan du Reflet (roguelite) : une copie à 75 % de ses stats apparaît en face, si la case est libre.
  const rf = ctx.s.scenario?.reflet;
  if (rf && rf.pid === opponentOf(p) && ref.zone !== 'isole') {
    const dest: SlotRef = { player: rf.pid, zone: ref.zone, idx: ref.idx };
    if (!ctx.unitAt(dest)) {
      const k = rf.pct / 100, m = ctx.makeUnit(c.id, rf.pid, true);
      m.baseAtk = Math.round(u.baseAtk * k); m.baseArm = Math.round(u.baseArm * k); m.ini = Math.round(u.ini * k);
      m.maxEnd = m.currentEnd = Math.max(1, Math.round(u.maxEnd * k)); m.maxMor = m.currentMor = Math.max(1, Math.round(u.maxMor * k));
      m.keywords = u.keywords.slice();
      ctx.setAt(dest, m);
      ctx.emit({ type: 'effect', key: 'refletCopy', player: rf.pid, cardId: c.id, data: { uid: m.uid } });
    }
  }
  ctx.emit({ type: 'deployed', player: p, uid: u.uid, cardId: c.id, slot: ref });
  arrivalEffects(ctx, p, u, c.id, sacLevel);
  // Légion de Morvak : rejoue aussi l'effet d'arrivée du régiment sacrifié.
  if (c.sacrificeReplaysArrival && sacCard && !ctx.over && ctx.isAlive(u)) arrivalEffects(ctx, p, u, sacCard, 0);
}

/** Effets d'arrivée en jeu de la carte `asCard`, appliqués au régiment `u` (rejoués par Légat Varro, Légion de Morvak). */
export function arrivalEffects(ctx: Ctx, p: PlayerId, u: Unit, cardKey: string, sacLevel = 0): void {
  const c = card(cardKey);
  const asCard = baseCard(cardKey); // effets propres à une carte : par sa carte d'origine (exemplaires du roguelite)
  const q = opponentOf(p);
  // Ralliement X : les alliés voisins regagnent X Moral.
  const rally = keywordValue({ keywords: c.keywords ?? [] } as unknown as Unit, 'Ralliement'); // mot-clé imprimé sur la carte (pas ceux gagnés)
  if (rally) { const ref = ctx.slotOf(u.uid); if (ref) for (const n of ctx.neighbors(ref)) ctx.heal(n, 0, rally, asCard); }
  const ad = c.onArrivalDraw as number | undefined; // Ravitailleur
  if (ad) for (let i = 0; i < ad && !ctx.over; i++) ctx.draw(p, asCard);
  if (c.preyOnArrival) ctx.designatePreyFrom(u, asCard); // Éclaireur Elfe, Éclaireuse des fourrés
  if (asCard === 'chuchoteur_abysses' && sacLevel > 0) ctx.queueChoice('chuchoteur', p, asCard, { left: sacLevel });
  const chains = c.chainsLossPerLevel as number | undefined; // Gardien des chaînes
  if (chains) u.chainsLoss = chains * sacLevel;
  if (c.arrivalDestroyHighestMoral) { // Archidémon des Origines
    for (let k = 0; k < (sacLevel >= 5 ? 2 : 1) && !ctx.over; k++) {
      let t: Unit | null = null;
      for (const e of ctx.units(q)) if (!t || e.currentMor > t.currentMor) t = e;
      if (!t) break;
      ctx.emit({ type: 'effect', key: 'archidemon', player: p, cardId: asCard, data: { target: t.cardId } });
      ctx.destroy(t, 'effect');
    }
  }
  if (asCard === 'marchand_ames') ctx.queueChoice('marchandAmes', p, asCard);
  // Marchand de damnés : l'adversaire défausse une carte de sa main (son choix), deux si le sacrifié était de niveau 3+.
  if (asCard === 'marchand_damnes') { // Équilibrage 14 : au hasard
    const n = sacLevel >= 3 ? 2 : 1;
    if (c.discardAtRandom) { for (let i = 0; i < n && ctx.player(q).hand.length && !ctx.over; i++) ctx.discardFromHand(q, ctx.player(q).hand[ctx.randomInt(ctx.player(q).hand.length)]!.uid, asCard); }
    else ctx.queueChoice('handDiscard', q, asCard, { n, sum: 0, thief: null, gainBase: 0 });
  }
  // Capacocha (équilibrage 14) : (niveau du sacrifié − 3) régiments au hasard de la main adverse gagnent Sacrifice niveau 1+ (ou +1).
  if (c.handSacrificeTax && sacLevel > 3) {
    const regs = ctx.shuffle(ctx.player(q).hand.filter(x => card(x.cardId).cardType === 'Regiment')).slice(0, sacLevel - 3);
    for (const x of regs) x.sacrificeBonus = (x.sacrificeBonus ?? 0) + 1;
    if (regs.length) ctx.emit({ type: 'effect', key: 'capacochaTax', player: p, cardId: asCard, data: { count: regs.length } });
  }
  // Basilic de la nécropole : rejoue l'arrivée de 2 régiments Nomades de ta défausse (leurs bonus de stats sont pour lui).
  if (asCard === 'basilic_necropole') ctx.queueChoice('necropole', p, asCard, { uid: u.uid, left: 2 });
  if (asCard === 'morvak') {
    let t: Unit | null = null;
    for (const e of ctx.units(q)) { const r = ctx.slotOf(e.uid); if (r && r.zone !== 'isole' && (!t || e.currentMor < t.currentMor)) t = e; }
    if (t) ctx.takeControl(t, p, true, asCard);
  }
  if (c.createsLieutenantOnArrival) ctx.generate(p, 'lieutenant', c.id);
  if (c.healAllMoralOnArrival) {
    for (const x of ctx.units(p)) {
      if (!x.types.includes('Empire')) continue;
      ctx.heal(x, 0, x.maxMor, c.id);
      x.brokenMorale = false;
    }
  }
  if ((c.types ?? []).includes('Nomade')) nomadArrival(ctx, p, u, asCard);
  if (asCard === u.cardId && u.types.includes('Basilic')) {
    for (const e of ctx.units(p)) {
      const d = card(e.cardId);
      const bonus = d.basilicEndBonus as number | undefined;
      if (bonus) { u.maxEnd += bonus; u.currentEnd += bonus; }
      const selfHeal = d.healsOnBasilicArrival as number | undefined;
      if (selfHeal) ctx.heal(e, selfHeal, 0, e.cardId);
    }
  }
  if (c.recoversDemonOnArrival) ctx.queueChoice('recoverDemonOs', p, c.id);
  // Dragon Infernal : tous les régiments adverses perdent du Moral à son arrivée.
  const terror = c.onArrivalEnemyMoralLoss as number | undefined;
  if (terror) {
    const q = opponentOf(p);
    for (const e of ctx.units(q)) {
      const lost = ctx.loseMoral(e, terror);
      if (lost) ctx.emit({ type: 'moralLoss', uid: e.uid, cardId: e.cardId, amount: lost, source: c.id });
      ctx.checkBroken(e);
    }
    for (const e of ctx.units(q).filter(x => x.currentMor <= 0)) { if (ctx.over) return; if (ctx.isAlive(e)) ctx.destroy(e, 'moral'); }
  }
}

export function attachLeader(ctx: Ctx, p: PlayerId, c: CardDef, u: Unit): void {
  const replaced = u.leader;
  if (u.leader) { ctx.discardLeader(u); u.leaderStacks = 0; } // remplacement (Leaders « requiert un Leader » uniquement)
  u.leader = c.id;
  u.leaderOwner = p;
  u.leaderSince = ctx.s.turn; // Quartier-maître
  // Fauconnier de la Marche : le régiment adverse en face du porteur d'un Leader joué devient la Proie.
  if (u.controller === p && ctx.units(p).some(x => card(x.cardId).preyOnLeaderAttach && !x.brokenMorale)) {
    const r = ctx.slotOf(u.uid);
    if (r && r.zone !== 'isole') ctx.setPrey(p, ctx.player(opponentOf(p)).board[r.zone][r.idx], 'fauconnier_marche');
  }
  if (c.bonusMor) { u.maxMor += c.bonusMor; u.currentMor = Math.min(u.maxMor, u.currentMor + c.bonusMor); }
  ctx.emit({ type: 'leaderAttached', player: p, leaderId: c.id, uid: u.uid, cardId: u.cardId });
  if (c.bonusEnd) { u.maxEnd += c.bonusEnd; u.currentEnd += c.bonusEnd; }
  if (c.healOnAttach) ctx.heal(u, c.healOnAttach, 0, c.id);
  if (c.healMorOnAttach) ctx.heal(u, 0, c.healMorOnAttach, c.id);
  if (c.grantsKeywordOnAttach) addKeyword(u, c.grantsKeywordOnAttach);
  const lm = c.leaderMirage as number | undefined; // Mirage royal (roguelite, Sultan)
  if (lm) { u.keywords.push(`Mirage ${lm}`); ctx.emit({ type: 'effect', key: 'voileMirage', player: p, cardId: u.cardId, data: { uid: u.uid, n: lm } }); }
  const cm = c.communionMorOnAttach as number | undefined; // Prêtresse des saisons
  if (cm && ctx.communion(u.controller)) { u.maxMor += cm; u.currentMor += cm; }
  if (c.bonusNiveauOnAttach) u.niveau += c.bonusNiveauOnAttach;
  if (c.grantsReadyOnAttach) u.arrivesReady = true;
  if (c.visionOnAttach) ctx.queueChoice('vision', p, c.id);
  if (c.replaysArrivalEffectOnAttach && u.types.includes('Nomade')) nomadArrival(ctx, u.controller, u);
  if (c.replaysAnyArrivalOnAttach) arrivalEffects(ctx, u.controller, u, u.cardId); // Légat Varro
  const res = c.resourceOnAttach as number | undefined; // Capitaine mercenaire
  if (res) { ctx.player(p).resource += res; ctx.emit({ type: 'resource', player: p, amount: res, source: c.id }); }
  ctx.recheckBroken(u); // le Moral apporté par le Leader peut sortir le régiment du Moral brisé
  const dr = c.drawOnAttach as number | undefined; // Usurpateur infernal
  if (dr) for (let i = 0; i < dr && !ctx.over; i++) ctx.draw(p, c.id);
  if (c.recoverTacticOnAttach) ctx.queueChoice('recupTactic', p, c.id); // Récupérateur
  // Porte-drapeau de la Garde : un Leader qui s'attache à un de ses voisins lui rend du Moral.
  const ref = ctx.slotOf(u.uid);
  if (ref) for (const n of ctx.neighbors(ref)) {
    const m = n.controller === u.controller && !n.brokenMorale ? card(n.cardId).moralOnNeighborLeaderAttach as number | undefined : undefined;
    if (m) ctx.heal(u, 0, m, n.cardId);
  }
  // Héritier de l'Abîme : 1 Moral perdu par un régiment adverse au hasard, par niveau du Leader remplacé.
  const per = c.moralLossPerReplacedLevel as number | undefined;
  if (per && replaced && !ctx.over) {
    const q = opponentOf(u.controller);
    for (let i = 0; i < card(replaced).niveau * per; i++) {
      const pool = ctx.units(q);
      if (!pool.length) break;
      const t = pool[ctx.randomInt(pool.length)]!;
      const lost = ctx.loseMoral(t, 1);
      if (lost) ctx.emit({ type: 'moralLoss', uid: t.uid, cardId: t.cardId, amount: lost, source: c.id });
      ctx.checkBroken(t);
      if (t.currentMor <= 0) { ctx.destroy(t, 'moral'); if (ctx.over) return; }
    }
  }
}

// ---------- Effets d'arrivée des Nomades (rejoués par Mirage, Embuscade, Maître de Caravane) ----------
function nomadArrival(ctx: Ctx, p: PlayerId, u: Unit, asCard: string = u.cardId): void {
  const q = opponentOf(p);
  const opp = ctx.player(q);
  const note = (key: string, data?: Record<string, unknown>) => ctx.emit({ type: 'effect', key, player: p, cardId: asCard, data });
  switch (baseCard(asCard)) {
    case 'sergent_oasis': // binôme : usure si un Leader est en place
      if (ctx.units(p).some(x => x.leader && x.leaderOwner === p)) ctx.mill(q, 1, asCard); else note('noTarget');
      break;
    case 'rabatteur_oasis': { // binôme : Proie au Moral le plus bas, puis usure
      let t: Unit | null = null;
      for (const e of [...opp.board.avant, ...opp.board.arriere]) if (e && (!t || e.currentMor < t.currentMor)) t = e;
      ctx.setPrey(p, t, asCard);
      if (!ctx.over) ctx.mill(q, 1, asCard);
      break;
    }
    case 'jeune_nomade': {
      if (!opp.hand.length) { note('noTarget'); break; }
      ctx.discardFromHand(q, opp.hand[ctx.randomInt(opp.hand.length)]!.uid, u.cardId);
      break;
    }
    case 'frondeur_nomade': {
      // Son contrôleur choisit le régiment adverse à sonner.
      if (!ctx.units(q).length) { note('noTarget'); break; }
      ctx.queueChoice('frondeurStun', p, u.cardId, { uid: u.uid });
      break;
    }
    case 'charmeur_basilics': {
      const bas = ctx.player(p).hand.filter(h => card(h.cardId).types?.includes('Basilic'));
      if (!bas.length) { note('noTarget'); break; }
      const h = bas[ctx.randomInt(bas.length)]!;
      h.discount = (h.discount ?? 0) + 1;
      note('basilicDiscount', { cardId: h.cardId });
      break;
    }
    case 'basilics_oasis': {
      const ref = ctx.slotOf(u.uid);
      if (ref?.zone === 'avant') { u.maxEnd += 10; u.currentEnd += 10; note('oasisAvant'); }
      else if (ref?.zone === 'arriere') { if (!u.keywords.includes('Distance')) u.keywords.push('Distance'); u.ini += 30; note('oasisArriere'); }
      break;
    }
    case 'archeotacticiens': {
      for (const type of ((card('archeotacticiens').archeoTypes as ('Tactique' | 'Leader' | 'Regiment')[] | undefined) ?? ['Tactique', 'Leader', 'Regiment'])) {
        const idxs = opp.deck.map((id, i) => [id, i] as const).filter(([id]) => card(id).cardType === type);
        if (!idxs.length) continue;
        const max = Math.max(...idxs.map(([id]) => card(id).cout));
        const tied = idxs.filter(([id]) => card(id).cout === max);
        const [id, i] = tied[ctx.randomInt(tied.length)]!;
        opp.deck.splice(i, 1);
        ctx.discard(q, id);
        ctx.emit({ type: 'discarded', player: q, cardId: id, source: u.cardId });
      }
      break;
    }
    case 'chasseur_reliques': ctx.queueChoice('relics', p, u.cardId, { uid: u.uid }); break;
    case 'chapardeuse': {
      // Une carte au hasard de la main adverse coûte autant de plus que son niveau (pour cet exemplaire, tant qu'il reste en main).
      if (!opp.hand.length) { note('noTarget'); break; }
      const h = opp.hand[ctx.randomInt(opp.hand.length)]!;
      const tax = card(h.cardId).niveau;
      h.discount = (h.discount ?? 0) - tax;
      note('chapardeuse', { cardId: h.cardId, tax });
      break;
    }
    case 'dresseuse_basilics': ctx.queueChoice('dresseuse', p, u.cardId); break;
    case 'percepteur_imperial': {
      const carriers = (x: PlayerId) => ctx.units(x).filter(v => v.leader).length;
      if (carriers(p) <= carriers(q) || !opp.hand.length) { note('noTarget'); break; }
      for (let i = 0; i < 2 && opp.hand.length && !ctx.over; i++) ctx.discardFromHand(q, opp.hand[ctx.randomInt(opp.hand.length)]!.uid, u.cardId);
      break;
    }
    case 'marchand_ombres': ctx.queueChoice('shadow', p, u.cardId); break;
    case 'caravane_marchande': ctx.queueChoice('caravane', p, u.cardId, { uid: u.uid }); break;
    case 'reine_basilics': // Équilibrage 13 : autant de Basilics de la défausse qu'on veut, avec Minions et coût −1.
      if (!ctx.player(p).discard.some(isBasilicRegiment)) { note('noTarget'); break; }
      ctx.queueChoice('reineBasilics', p, u.cardId);
      break;
    case 'basilics_desert': {
      const n = opp.discard.filter(id => card(id).cardType === 'Regiment').length;
      if (!n) { note('noTarget'); break; }
      u.maxEnd += 5 * n; u.currentEnd += 5 * n; u.baseArm += n; u.ini += 3 * n; u.maxMor += n; u.currentMor += n;
      note('basilicsDesert', { count: n });
      break;
    }
  }
}

// ---------- Tactiques ----------
function resolveTactic(ctx: Ctx, p: PlayerId, c: CardDef, t1?: SlotRef, t2?: SlotRef): void {
  const pl = ctx.player(p);
  const q = opponentOf(p);
  const target = t1 ? ctx.unitAt(t1) : null;
  const note = (key: string, data?: Record<string, unknown>) => ctx.emit({ type: 'effect', key, player: p, cardId: c.id, data });
  switch (c.effect) {
    // --- Neutres ---
    case 'palissade': {
      let n = 0;
      pl.board.avant.forEach((u, i) => { if (!u) { pl.board.avant[i] = ctx.makeUnit('palissade_regiment', p, true); n++; } });
      note('palissade', { count: n });
      break;
    }
    case 'chocEtEffroi': {
      let n = 0;
      for (const u of ctx.units(q)) if (u.brokenMorale) { u.stunned = true; n++; }
      note('chocEtEffroi', { count: n });
      break;
    }
    case 'couvert': {
      const pre = ctx.effectiveAtk(target!);
      if (pre - 20 <= 0) { target!.tempDebuffAtk += Math.max(0, pre - 1); target!.tempArm += 20; }
      else { target!.tempDebuffAtk += 20; target!.tempArm += 30; }
      note('couvert', { uid: target!.uid });
      break;
    }
    // --- Empire ---
    case 'formationCarre': {
      let n = 0;
      const arm = (c.squareArm as number | undefined) ?? 10;
      for (const u of ctx.units(p)) if (u.leader) { u.squareArm = Math.max(u.squareArm, arm); u.squareOwner = p; n++; }
      if (c.squareGuardArm) ctx.player(p).squareGuard = c.squareGuardArm as number;
      note('formationCarre', { count: n });
      break;
    }
    case 'ordreHautCommandement': {
      let n = 0;
      for (const u of ctx.units(p)) if (u.leader) { u.tempAtk += 10; u.tempArm += 5; ctx.heal(u, 20, 4, c.id); n++; }
      note('ordreHautCommandement', { count: n });
      break;
    }
    case 'promotion': ctx.queueChoice('promotionPick', p, c.id); break; // Équilibrage 14 : cherche directement un Leader du deck
    case 'assassinat': {
      if (target?.leader) {
        ctx.discardLeader(target);
        ctx.emit({ type: 'leaderDestroyed', uid: target.uid, cardId: target.cardId, leaderId: target.leader });
        target.leader = null;
      }
      break;
    }
    case 'ignoreArmure': target!.ignoreArmor = true; if (target!.types.includes('Lancier')) target!.tempAtk += (c.lancierAtk as number | undefined) ?? 0; note('ignoreArmure', { uid: target!.uid }); break;
    case 'ralliement': ctx.heal(target!, 0, target!.brokenMorale ? 5 : 3, c.id); break;
    // --- Elfes ---
    case 'eveilElementaire': {
      // Un jeton (deux avec Communion) ; le joueur choisit la case avant de chacun.
      const n = ctx.communion(p) ? ((c.communionTokens as number | undefined) ?? 1) : 1;
      ctx.queueChoice('placeToken', p, c.id, { cardId: 'elem_eveil_regiment', left: n });
      break;
    }
    case 'briseMatin': {
      let n = 0;
      for (const u of ctx.units(p)) if (u.types.includes('Elfe')) { u.tempIni += 15; n++; }
      note('briseMatin', { count: n });
      for (let i = 0; i < ((c.drawAfter as number | undefined) ?? 0) && !ctx.over; i++) ctx.draw(p, c.id); // Équilibrage 14
      break;
    }
    case 'serenite': { // Équilibrage 14 : recule la limite de défaite (au lieu de retirer de la lassitude, ce qui retardait le niveau)
      const k = c.doubledWithElemental && ctx.controlsElemental(p) ? 2 : 1;
      if (c.defeatLimitGain) ctx.raiseDefeatLimit(p, (c.defeatLimitGain as number) * k, c.id);
      else ctx.loseLassitude(p, ((c.lassitudeLoss as number | undefined) ?? 3) * k, c.id);
    }
      for (let i = 0; i < ((c.drawAfter as number | undefined) ?? 0) && !ctx.over; i++) ctx.draw(p, c.id);
      break;
    case 'buffArchers': {
      for (const u of ctx.units(p)) if (u.types.includes('Archer')) { u.tempAtk += 10; u.tempAtkVsPrey = (u.tempAtkVsPrey ?? 0) + ((c.preyBonus as number | undefined) ?? 0); }
      note('buffArchers');
      break;
    }
    case 'soin10': ctx.heal(target!, (c.healAmount as number | undefined) ?? 10, (c.healMor as number | undefined) ?? 0, c.id); break; // Soin simple
    case 'brumeTrompeuse': {
      const elems = ctx.units(p).filter(u => u.types.includes('Élémentaux')).length;
      target!.tempIni -= 20;
      if (c.preyMoralLoss && target!.prey === p) { // la Proie perd aussi du Moral
        const lost = ctx.loseMoral(target!, c.preyMoralLoss as number);
        if (lost) ctx.emit({ type: 'moralLoss', uid: target!.uid, cardId: target!.cardId, amount: lost, source: c.id });
        ctx.checkBroken(target!);
        if (target!.currentMor <= 0) { ctx.destroy(target!, 'moral'); if (ctx.over) break; }
      }
      const hit = [target!.uid];
      const pool = ctx.units(q).filter(u => u.uid !== target!.uid);
      for (let i = 0; i < elems && pool.length; i++) {
        const extra = pool.splice(ctx.randomInt(pool.length), 1)[0]!;
        extra.tempIni -= 20;
        hit.push(extra.uid);
      }
      note('brumeTrompeuse', { uids: hit });
      break;
    }
    case 'retraiteSylvestre': {
      ctx.discardLeader(target!);
      ctx.setAt(t1!, null);
      ctx.addToHand(p, target!.cardId);
      ctx.emit({ type: 'returnedToHand', player: p, cardId: target!.cardId });
      break;
    }
    case 'bourgeonnement': case 'floraison': case 'fructification': {
      const cfg = { bourgeonnement: { end: 10, mor: 1, next: 'floraison' }, floraison: { end: 30, mor: 3, next: 'fructification' }, fructification: { end: 50, mor: 5, next: null } }[c.effect];
      const elem = ctx.controlsElemental(p);
      ctx.heal(target!, cfg.end, cfg.mor, c.id);
      if (elem && cfg.next) ctx.generate(p, cfg.next, c.id);
      if (elem && c.effect === 'fructification') for (const u of ctx.units(p)) if (u.uid !== target!.uid) ctx.heal(u, 10, 1, c.id);
      break;
    }
    case 'tectonique': {
      const u = target!;
      ctx.setAt(t1!, null);
      ctx.setAt(t2!, u);
      ctx.emit({ type: 'moved', uid: u.uid, cardId: u.cardId, from: t1!, to: t2! });
      break;
    }
    case 'repositionnement': {
      const first = target!;
      const second = ctx.unitAt(t2!);
      ctx.setAt(t1!, second);
      ctx.setAt(t2!, first);
      first.tempIni += 20;
      ctx.emit({ type: 'moved', uid: first.uid, cardId: first.cardId, from: t1!, to: t2! });
      if (second) { second.tempIni += 20; ctx.emit({ type: 'moved', uid: second.uid, cardId: second.cardId, from: t2!, to: t1! }); }
      // L'Elfe déplacé face à la Proie : +10 ATK ce tour ; Éclaireurs : nouvelle Proie après un déplacement.
      const facing = t2!.zone === 'isole' ? null : ctx.player(q).board[t2!.zone][t2!.idx];
      if (c.preyFacingAtk && facing && facing.prey === p) first.tempAtk += c.preyFacingAtk as number;
      ctx.designatePreyFrom(first);
      if (second) ctx.designatePreyFrom(second);
      break;
    }
    // --- Démons ---
    case 'effroiDemoniaque': {
      const demons = ctx.units(p).filter(u => u.types.includes('Démon')).length;
      const lost = ctx.loseMoral(target!, 2 + demons);
      ctx.emit({ type: 'moralLoss', uid: target!.uid, cardId: target!.cardId, amount: lost, source: c.id });
      ctx.checkBroken(target!);
      if (target!.currentMor <= 0) {
        ctx.destroy(target!, 'moral');
        if (!ctx.over) for (const u of ctx.units(p)) if (u.types.includes('Démon')) ctx.addMoralRaw(u, 1);
      }
      break;
    }
    case 'pacteSang': {
      ctx.gainLassitude(p, 4, c.id);
      if (ctx.over) break;
      pl.resource += 2;
      ctx.emit({ type: 'resource', player: p, amount: 2, source: c.id });
      for (let i = 0; i < 2 && !ctx.over; i++) ctx.draw(p, c.id);
      break;
    }
    case 'ranconAmes': ctx.queueChoice('ranconAmes', p, c.id, { uid: target!.uid }); break;
    case 'detteInfernale': {
      const u = target!;
      u.baseAtk += 10; u.maxEnd += 20; u.currentEnd += 20;
      note('detteInfernale', { uid: u.uid });
      ctx.gainLassitude(p, u.niveau, c.id);
      break;
    }
    case 'pacteSurvie': target!.pactShield = { owner: p, endAcc: 0 }; note('pacteSurvie', { uid: target!.uid }); break;
    case 'banquetInfernal': {
      const u = target!;
      if (ctx.units(p).some(x => x.types.includes('Démon')) && !u.keywords.includes('Minions')) u.keywords.push('Minions');
      const gain = Math.max(0, u.currentMor);
      ctx.destroy(u, 'effect');
      if (ctx.over) break;
      pl.resource += gain;
      ctx.emit({ type: 'resource', player: p, amount: gain, source: c.id });
      break;
    }
    case 'tuteurDemoniaque': ctx.queueChoice('tuteur', p, c.id); break;
    // --- Scénario ---
    case 'halteConvoi': {
      ctx.s.scenario!.convoyHold++;
      note('halteConvoi');
      ctx.draw(p, c.id);
      break;
    }
    // --- Nouvelles cartes ---
    case 'tempeteSable': {
      for (const u of ctx.units(q)) { u.blinded = true; u.tempIni -= 20; }
      note('tempeteSable');
      break;
    }
    case 'oasisCachee': {
      for (let i = 0; i < 2 && !ctx.over; i++) ctx.draw(p, c.id);
      if (ctx.over) break;
      if (ctx.units(p).some(u => baseCard(u.cardId) === 'caravane_marchande')) { pl.resource += 1; ctx.emit({ type: 'resource', player: p, amount: 1, source: c.id }); }
      ctx.queueChoice('handDiscard', p, c.id, { n: 1, sum: 0, thief: null, gainBase: 0 });
      break;
    }
    case 'purification': {
      const u = target!;
      const d = card(u.cardId);
      u.keywords = u.keywords.filter(k => !k.startsWith('Effrayant'));
      u.baseAtk = Math.min(u.baseAtk, d.atk ?? 0);
      u.baseArm = Math.min(u.baseArm, d.arm ?? 0);
      if (u.maxEnd > (d.end ?? 1)) { u.maxEnd = d.end ?? 1; u.currentEnd = Math.min(u.currentEnd, u.maxEnd); }
      note('purification', { uid: u.uid });
      if (u.types.includes('Démon')) {
        const lost = ctx.loseMoral(u, 2);
        ctx.emit({ type: 'moralLoss', uid: u.uid, cardId: u.cardId, amount: lost, source: c.id });
        ctx.checkBroken(u);
        if (u.currentMor <= 0) ctx.destroy(u, 'moral');
      }
      break;
    }
    case 'ravitaillement': for (let i = 0; i < 2 && !ctx.over; i++) ctx.draw(p, c.id); break;
    case 'banniereDechiree': ctx.heal(target!, 0, target!.brokenMorale ? 4 : 2, c.id); break;
    // --- Nomades ---
    case 'mirage': for (const u of ctx.units(p)) if (u.types.includes('Nomade')) nomadArrival(ctx, p, u); break;
    case 'embuscade': target!.tempIni += 50; nomadArrival(ctx, p, target!); break;
    case 'marcheNoir': {
      for (const who of [p, q]) for (let i = 0; i < 3 && !ctx.over; i++) ctx.draw(who, c.id);
      if (ctx.over) break;
      for (let i = 0; i < 2 && ctx.player(q).hand.length; i++) {
        const opp = ctx.player(q);
        ctx.discardFromHand(q, opp.hand[ctx.randomInt(opp.hand.length)]!.uid, c.id);
      }
      ctx.queueChoice('handDiscard', p, c.id, { n: 2, sum: 0, thief: null, gainBase: 0 });
      break;
    }
    case 'ranconDesert': ctx.queueChoice('ransomDesert', p, c.id); break;
    case 'frappezRavitaillement': ctx.queueChoice('handDiscard', q, c.id, { n: 2, sum: 0, thief: null, gainBase: 0 }); break;
    case 'volezRavitaillement': ctx.queueChoice('handDiscard', q, c.id, { n: 3, sum: 0, thief: p, gainBase: 7 }); break;
    // --- Première vague ---
    case 'appelAuxArmes': {
      pl.board.avant.forEach((x, i) => {
        if (x) return;
        const r = ctx.makeUnit('recrue_imp', p, true);
        r.arrivesReady = true;
        pl.board.avant[i] = r;
        ctx.emit({ type: 'deployed', player: p, uid: r.uid, cardId: r.cardId, slot: { player: p, zone: 'avant', idx: i } });
      });
      for (const x of ctx.units(p)) ctx.heal(x, 0, 3, c.id);
      break;
    }
    case 'chantSeve': // Équilibrage 14 : 2e Tactique du tour +10 ATK ; 3e (ou plus) : aussi +1 Moral et pioche 1
      ctx.heal(target!, 10, 0, c.id);
      if ((pl.tacticsThisTurn ?? 0) >= 2) { target!.tempAtk += 10; note('chantSeve', { uid: target!.uid }); }
      if ((pl.tacticsThisTurn ?? 0) >= 3) { ctx.heal(target!, 0, 1, c.id); if (!ctx.over) ctx.draw(p, c.id); }
      break;
    case 'augure': {
      const looked = pl.deck.splice(0, 3);
      if (!looked.length) { note('noTarget'); break; }
      ctx.gainLassitude(p, 1, c.id);
      ctx.queueChoice('augure', p, c.id, { rest: looked.join(','), top: '', bottom: '' });
      break;
    }
    case 'pacteMineur': case 'murmure': case 'rempartChair':
      ctx.queueChoice('offrande', p, c.id, { x: (c.offrande as number) ?? 0, uid: target?.uid ?? null });
      break;
    case 'appat': ctx.takeControl(target!, p, true, c.id); break;
    case 'manipulation': ctx.takeControl(target!, p, true, c.id, false, true); break; // Titan de la Discorde : jusqu'à ce que son Moral se brise
    case 'fuiteDunes': {
      const lvl = target!.niveau;
      ctx.discardLeader(target!);
      ctx.setAt(t1!, null);
      ctx.addToHand(p, target!.cardId);
      ctx.emit({ type: 'returnedToHand', player: p, cardId: target!.cardId });
      ctx.mill(q, Math.min(lvl, (c.millCap as number | undefined) ?? Infinity), c.id);
      break;
    }
    case 'terreBrulee': {
      const regs = pl.discard.filter(id => card(id).cardType === 'Regiment');
      ctx.mill(q, Math.min(regs.length, (c.millCap as number | undefined) ?? Infinity), c.id);
      pl.discard = pl.discard.filter(id => card(id).cardType !== 'Regiment');
      note('terreBrulee', { count: regs.length });
      break;
    }
    // --- Roguelite ---
    case 'holdGround': // Lutter contre le mouvement : le prochain glissement n'a pas lieu ; chaque lancer coûte 1 de plus.
      if (ctx.s.scenario) ctx.s.scenario.holdGround = true;
      pl.costTax = { ...(pl.costTax ?? {}), [baseCard(c.id)]: (pl.costTax?.[baseCard(c.id)] ?? 0) + 1 };
      break;
    case 'titanEcho': { // Écho du Titan : la cible perd définitivement 10 % de son ATK.
      const d = Math.max(1, Math.round(target!.baseAtk * 0.1));
      target!.baseAtk = Math.max(0, target!.baseAtk - d);
      ctx.permaDebuff(target!.controller, target!.cardId, { atk: -d });
      break;
    }
    case 'mirageOasis': addKeyword(target!, 'Mirage 1'); note('mirageOasis', { uid: target!.uid }); break;
    // --- Vague 2 (suite) ---
    case 'dernierCarre': // Équilibrage 14 : l'ARM est permanente ; le Moral reste protégé jusqu'au prochain tour
      for (const x of pl.board.avant) if (x) { x.baseArm += 15; x.steadyForever = true; } // seconde passe : Moral protégé pour de bon
      break;
    case 'chargeDecisive':
      for (const x of ctx.units(p)) if (x.types.includes('Monté')) { x.tempAtk += 20; x.tempIni += 50; }
      break;
    case 'voileOmbre': case 'chainesAbime': case 'grimoire':
      ctx.queueChoice('offrande', p, c.id, { x: (c.offrande as number) ?? 0, uid: target?.uid ?? null });
      break;
    case 'rituelSang': {
      const lvl = target!.niveau, id = target!.cardId, born = target!.bornTurn ?? ctx.s.turn;
      ctx.emit({ type: 'sacrificed', player: p, uid: target!.uid, cardId: id, forCard: c.id });
      ctx.destroy(target!, 'effect');
      for (let i = 0; i < lvl && !ctx.over; i++) ctx.draw(p, c.id);
      if (!ctx.over) afterSacrifice(ctx, p, id, born, lvl);
      break;
    }
    case 'executionExemplaire': {
      const id = target!.cardId, born = target!.bornTurn ?? ctx.s.turn, lvl = target!.niveau;
      ctx.emit({ type: 'sacrificed', player: p, uid: target!.uid, cardId: id, forCard: c.id });
      ctx.destroy(target!, 'effect');
      if (ctx.over) break;
      afterSacrifice(ctx, p, id, born, lvl);
      if (ctx.over) break;
      for (const x of ctx.units(p)) ctx.heal(x, 0, 3, c.id);
      break;
    }
    case 'tempeteLames': for (const x of ctx.units(p)) if (keywordValue(x, 'Mirage') > 0) x.tempAtk += 20; else if (x.types.includes('Nomade')) x.tempAtk += 10; break; // Équilibrage 14
    case 'sermentTraite': for (const x of ctx.units(p)) if (x.leader) ctx.heal(x, 20, 0, c.id); break;
    case 'contratConvoi':
      pl.resource += 2; ctx.emit({ type: 'resource', player: p, amount: 2, source: c.id });
      ctx.draw(q, c.id);
      break;
    case 'sangSeve': ctx.gainLassitude(p, 3, c.id); if (!ctx.over && ctx.isAlive(target!)) ctx.heal(target!, 30, 3, c.id); break;
    case 'ventPorteur':
      for (const x of ctx.units(p)) x.tempIni += 20;
      if (ctx.controlsElemental(p)) ctx.draw(p, c.id);
      break;
    case 'vivresCampagne': for (const x of ctx.units(p)) ctx.heal(x, 10, 1, c.id); break;
    // --- Vague 2 (Elfes) ---
    case 'marqueChasseur':
      for (const e of ctx.units(q)) if (e.markedBy === p) e.markedBy = null;
      target!.markedBy = p;
      note('marqueChasseur', { uid: target!.uid });
      if (c.designatesPrey) ctx.setPrey(p, target!, c.id);
      break;
    case 'hallali': {
      // Hallali : si une Proie a été détruite depuis le début de ton tour précédent (son combat compris),
      // pioche 2 et +1 ressource ; dans tous les cas, le Moral adverse le plus bas devient la Proie.
      const killed = ctx.player(p).preyKilledAt;
      if (killed !== undefined && killed >= ctx.turnMarker() - 2) {
        for (let i = 0; i < 2 && !ctx.over; i++) ctx.draw(p, c.id);
        ctx.player(p).resource += 1;
        ctx.emit({ type: 'resource', player: p, amount: 1, source: c.id });
      }
      if (!ctx.over) {
        let t: Unit | null = null;
        const b = ctx.player(q).board;
        for (const e of [...b.avant, ...b.arriere]) if (e && (!t || e.currentMor < t.currentMor)) t = e;
        if (t) ctx.setPrey(p, t, c.id);
      }
      break;
    }
    case 'visezFaibles': target!.exposedTo = p; note('visezFaibles', { uid: target!.uid }); break;
    case 'racinesProtectrices': target!.guardOwner = p; note('racinesProtectrices', { uid: target!.uid }); break;
    case 'racinesImmobilisantes': target!.rootedBy = p; note('racinesImmobilisantes', { uid: target!.uid }); break;
    case 'chantTraque': volley(ctx, p, !!c.volleyAtPrey); break;
    case 'corRalliement': for (const x of ctx.units(p)) if (x.brokenMorale) ctx.heal(x, 0, (c.rallyBroken as number | undefined) ?? 2, c.id); break;
    // --- Vague 3 ---
    case 'pacteSuccession': { // Équilibrage 14 : le Leader revient dans ta main
      const lid = target!.leader!;
      ctx.addToHand(p, lid);
      ctx.emit({ type: 'returnedToHand', player: p, cardId: lid });
      target!.leader = null; target!.leaderOwner = null; target!.leaderStacks = 0;
      ctx.queueChoice('pacteSuccession', p, c.id);
      break;
    }
    // --- Binômes (décembre 2026) ---
    case 'hymneLigne': {
      const second = (pl.tacticsThisTurn ?? 0) >= 2;
      const plan = ctx.units(p).map(x => { const r = ctx.slotOf(x.uid); return { x, n: r ? ctx.rowNeighbors(r).length : 0 }; });
      for (const { x, n } of plan) if (!ctx.over && ctx.isAlive(x) && (n || second)) ctx.heal(x, 5 * n, second ? 1 : 0, c.id);
      break;
    }
    case 'sermentSang': {
      ctx.gainLassitude(p, (c.lassitudeCost as number | undefined) ?? 2, c.id);
      if (ctx.over) break;
      const to = ctx.unitAt(t2!)!;
      ctx.moveLeader(target!, to, c.id);
      to.keywords.push('Effrayant 1');
      break;
    }
    case 'requisition': {
      const n = Math.min(3, ctx.units(p).filter(x => x.leader && x.leaderOwner === p).length);
      if (n) ctx.mill(opponentOf(p), n, c.id); else note('noTarget');
      break;
    }
    case 'presage':
      if ((pl.tacticsThisTurn ?? 0) >= 2) ctx.mill(opponentOf(p), 3, c.id);
      else if (ctx.player(opponentOf(p)).deck.length) ctx.queueChoice('presage', p, c.id);
      else note('noTarget');
      break;
    case 'offrandeDesert': {
      const lvl = target!.niveau, id = target!.cardId, born = target!.bornTurn ?? ctx.s.turn;
      ctx.emit({ type: 'sacrificed', player: p, uid: target!.uid, cardId: id, forCard: c.id });
      ctx.destroy(target!, 'effect');
      if (!ctx.over) ctx.mill(opponentOf(p), lvl, c.id);
      if (!ctx.over) afterSacrifice(ctx, p, id, born, lvl);
      break;
    }
    case 'ritePassation': case 'ordreReleve': {
      const to = ctx.unitAt(t2!)!;
      ctx.moveLeader(target!, to, c.id);
      if (c.effect === 'ritePassation') ctx.heal(to, 0, 2, c.id); else ctx.heal(to, 10, 0, c.id);
      break;
    }
    case 'coupAvance': target!.tempPrimeAtk = (target!.tempPrimeAtk ?? 0) + ((c.primeAtkGiven as number | undefined) ?? 20); note('coupAvance', { uid: target!.uid }); break;
    case 'avantageDecisif': {
      const m = ctx.turnMarker();
      const d = pl.decisive && pl.decisive.marker === m ? pl.decisive : { marker: m, count: 0 };
      d.count++;
      pl.decisive = d;
      note('avantageDecisif');
      break;
    }
    case 'ventAurore': pl.aurora = { marker: ctx.turnMarker(), uid: target!.uid }; note('ventAurore', { uid: target!.uid }); break;
    case 'ranconnement': { // Équilibrage 14 : les deux, la carte défaussée (au choix de l'adversaire) et les 2 ressources
      const o = ctx.player(q);
      o.resourcePenalty = (o.resourcePenalty ?? 0) + 2;
      ctx.emit({ type: 'effect', key: 'ranconnementRes', player: q, cardId: c.id });
      if (o.hand.length) ctx.queueChoice('ranconnement', q, c.id);
      break;
    }
    case 'recyclageSables': {
      const pool = ctx.shuffle(pl.discard.map((id, i) => i)).slice(0, 5).sort((a, b) => b - a);
      const back = pool.map(i => pl.discard.splice(i, 1)[0]!);
      pl.deck = ctx.shuffle([...pl.deck, ...back]);
      note('recyclage', { count: back.length });
      ctx.draw(p, c.id);
      break;
    }
    case 'mirageMorts': ctx.queueChoice('mirageMorts', p, c.id); break;
    case 'interrogatoire': ctx.queueChoice('interrogatoire', p, c.id); break;
    case 'ecoleOfficiers': {
      const i = pl.deck.findIndex(id => card(id).cardType === 'Leader');
      if (i === -1) { note('noTarget'); break; }
      const id = pl.deck.splice(i, 1)[0]!;
      const before = pl.hand.length;
      ctx.deliverDrawn(p, id, c.id);
      if (pl.hand.length > before) pl.hand[pl.hand.length - 1]!.discount = (pl.hand[pl.hand.length - 1]!.discount ?? 0) + 1;
      break;
    }
    case 'bourseGuerre':
      pl.resource += 3; ctx.emit({ type: 'resource', player: p, amount: 3, source: c.id });
      pl.resourcePenalty = (pl.resourcePenalty ?? 0) + 1;
      break;
    default:
      throw new Error(`Effet de tactique non implémenté : ${c.effect} (${c.id})`);
  }
}

/** Effet d'une carte à Offrande, une fois la décision prise (payer `x` lassitude ou non). */
export function applyOffrande(ctx: Ctx, p: PlayerId, cardId: string, paid: boolean, x: number, uid: number | null): void {
  if (paid) ctx.gainLassitude(p, x, cardId);
  if (ctx.over) return;
  const target = uid !== null ? ctx.findUnit(uid) : null;
  switch (card(cardId).effect) {
    case 'pacteMineur': { // Équilibrage 14 : une des cartes piochées (au choix) coûte 1 de moins
      const before = new Set(ctx.player(p).hand.map(x => x.uid));
      for (let i = 0; i < (paid ? 3 : 1) && !ctx.over; i++) ctx.draw(p, cardId);
      const drawn = ctx.player(p).hand.filter(x => !before.has(x.uid));
      if (drawn.length === 1) { drawn[0]!.discount = (drawn[0]!.discount ?? 0) + 1; ctx.emit({ type: 'effect', key: 'pacteMineurCost', player: p, cardId, data: { cardId: drawn[0]!.cardId } }); }
      else if (drawn.length > 1) ctx.queueChoice('pacteMineurCost', p, cardId, { uids: drawn.map(x => x.uid).join(',') });
      break;
    }
    case 'murmure': {
      if (!target || target.controller === p) { ctx.emit({ type: 'effect', key: 'noTarget', player: p, cardId }); break; }
      ctx.takeControl(target, p, !paid, cardId, paid);
      break;
    }
    case 'voileOmbre': // Équilibrage 14 : Mirage 1, ou Mirage 2 avec l'Offrande
      if (target) { addKeyword(target, paid ? 'Mirage 2' : 'Mirage 1'); ctx.emit({ type: 'effect', key: 'voileOmbre', player: p, cardId, data: { uid: target.uid, n: paid ? 2 : 1 } }); }
      break;
    case 'chainesAbime':
      if (!target || target.controller === p) { ctx.emit({ type: 'effect', key: 'noTarget', player: p, cardId }); break; }
      target.stunned = true; target.stunnedBy = null;
      if (paid) target.stunHold = p;
      ctx.emit({ type: 'stunned', uid: target.uid, cardId: target.cardId, by: -1 });
      break;
    case 'grimoire': {
      for (let i = 0; i < 4 && !ctx.over; i++) ctx.draw(p, cardId); // Équilibrage 9 : pioche 4 (au lieu de 3)
      if (ctx.over) break;
      ctx.queueChoice('grimoire', p, cardId, { left: 2, placed: 0, shuffle: paid ? 1 : 0 });
      break;
    }
    case 'rempartChair': {
      const list = paid ? ctx.units(p).filter(u => u.types.includes('Démon')) : target ? [target] : [];
      for (const u of list) { u.squareArm = Math.max(u.squareArm, 20); u.squareOwner = p; u.moralCapOwner = p; } // Équilibrage 14 : +20 ARM, Moral protégé
      ctx.emit({ type: 'effect', key: 'rempartChair', player: p, cardId, data: { count: list.length } });
      break;
    }
  }
}

/** Conséquences d'un sacrifice (invocation, Rituel, Exécution) : effets du régiment sacrifié et déclencheurs en jeu. */
/** Cartes à Offrande que l'Autel des offrandes (Maskin-Pa) peut créer en main. */
export const OFFRANDE_CARDS = ['pacte_mineur', 'voile_ombre', 'rempart_chair', 'grimoire_interdit', 'chaines_abime', 'murmure_abime', 'pacte_succession'];

function afterSacrifice(ctx: Ctx, p: PlayerId, cardId: string, bornTurn: number, lvl: number): void {
  const d = card(cardId);
  // Roguelite, Maskin-Pa : journal des sacrifices, Autel des offrandes, Moisson des âmes.
  {
    const pl = ctx.player(p);
    pl.sacLog = [...(pl.sacLog ?? []), lvl];
    if (pl.sacOffrande) {
      const id = OFFRANDE_CARDS[ctx.randomInt(OFFRANDE_CARDS.length)]!;
      ctx.addToHand(p, id, { generated: true });
      ctx.emit({ type: 'effect', key: 'autelOffrandes', player: p, cardId: id, data: {} });
    }
    if (pl.sacHarvest) {
      pl.sacHarvestAcc = (pl.sacHarvestAcc ?? 0) + lvl;
      while (pl.sacHarvestAcc >= pl.sacHarvest && !ctx.over) {
        pl.sacHarvestAcc -= pl.sacHarvest;
        pl.resource += 1;
        ctx.emit({ type: 'resource', player: p, amount: 1, source: 'moisson_ames' });
        const pool = ctx.units(opponentOf(p)).filter(x => !x.captive);
        const t = pool.length ? pool[ctx.randomInt(pool.length)]! : null;
        if (!t) continue;
        const lost = ctx.loseMoral(t, 2);
        if (lost) ctx.emit({ type: 'moralLoss', uid: t.uid, cardId: t.cardId, amount: lost, source: 'moisson_ames' });
        ctx.checkBroken(t);
        if (t.currentMor <= 0) ctx.destroy(t, 'moral');
      }
      if (ctx.over) return;
    }
  }
  sacrificedDraw(ctx, p, cardId);
  if (ctx.over) return;
  ctx.pactDraw(p, true); // Maître des pactes (équilibrage 14) : un sacrifice compte aussi
  if (ctx.over) return;
  const pl = ctx.player(p);
  const sacRes = d.onSacrificedResource as number | undefined; // Vaisseau de chair
  if (sacRes) { pl.resource += sacRes; ctx.emit({ type: 'resource', player: p, amount: sacRes, source: cardId }); }
  const perTurn = d.onSacrificedDemonMoralPerTurn as number | undefined; // Vaisseau de chair : 1 Moral par tour passé en jeu
  if (perTurn) { const n = perTurn * Math.max(0, ctx.s.turn - bornTurn); if (n) for (const x of ctx.units(p)) if (x.types.includes('Démon')) ctx.heal(x, 0, n, cardId); }
  // Arbre des pendus : autant de soins que d'Élémentaux, chacun sur le régiment le plus blessé du moment.
  const elems = ctx.units(p).filter(x => x.types.includes('Élémentaux')).length;
  for (const tree of ctx.units(p)) {
    const hp = card(tree.cardId).healOnOwnSacrificePerElemental as { end: number; mor: number } | undefined;
    if (!hp || tree.brokenMorale) continue;
    for (let k = 0; k < elems && !ctx.over; k++) {
      let best: Unit | null = null, miss = 0;
      for (const x of ctx.units(p)) { const m = (x.maxEnd - x.currentEnd) + (x.maxMor - x.currentMor) * 10; if (m > miss) { best = x; miss = m; } }
      if (!best) break;
      ctx.heal(best, hp.end, hp.mor, tree.cardId);
    }
  }
  if (ctx.over) return;
  let res = 0, lass = 0;
  for (const x of ctx.units(p)) {
    const xd = card(x.cardId);
    // Gargouille de Cendres (Moral) et Seigneur des Abysses (soin du porteur) : chaque sacrifice les renforce.
    const m = xd.moralOnAllySacrificed as number | undefined;
    if (m) ctx.heal(x, 0, m, x.cardId);
    const h = x.leader ? card(x.leader).healOnOwnSacrifice as number | undefined : undefined;
    if (h) ctx.heal(x, h, 1, x.leader!);
    const dr = xd.drawOnOwnSacrifice as number | undefined; // Hiérophante Morvak
    if (dr) for (let i = 0; i < dr && !ctx.over; i++) ctx.draw(p, x.cardId);
    const atk = xd.atkOnOwnSacrifice as number | undefined; // Collecteur d'âmes
    if (atk && !x.brokenMorale) x.baseAtk += atk;
    res += (xd.resourceOnOwnSacrifice as number | undefined) ?? 0; // Autel des âmes
    lass += x.brokenMorale ? 0 : ((xd.lassitudeOnOwnSacrifice as number | undefined) ?? 0); // Capacocha
    const bl = x.leader && !x.brokenMorale ? card(x.leader).leaderOnSacrifice as { mor: number; atk: number; permanent?: boolean } | undefined : undefined; // Bourreau de la Légion
    if (bl) { ctx.heal(x, 0, bl.mor, x.leader!); if (bl.permanent) x.baseAtk += bl.atk; else x.tempAtk += bl.atk; }
  }
  if (ctx.over) return;
  if (res) { pl.resource += res; ctx.emit({ type: 'resource', player: p, amount: res, source: 'autel_ames' }); }
  if (lass) ctx.gainLassitude(opponentOf(p), lass, 'capacocha');
  // Chasseresse damnée : un sacrifice (de n'importe quel camp) désigne une Proie au hasard s'il n'y en a pas.
  for (const side of ['A', 'B'] as PlayerId[]) {
    if (ctx.over || ctx.preyOf(side)) continue;
    const hunter = ctx.units(side).find(x => card(x.cardId).preyOnAnySacrifice && !x.brokenMorale);
    if (!hunter) continue;
    const pool = ctx.units(opponentOf(side)).filter(e => ctx.slotOf(e.uid)?.zone !== 'isole');
    if (pool.length) ctx.setPrey(side, pool[ctx.randomInt(pool.length)]!, hunter.cardId);
  }
}

/** La Garde d'Asura : un régiment sacrifié (invocation, Rituel, Exécution) fait piocher son contrôleur. */
function sacrificedDraw(ctx: Ctx, p: PlayerId, cardId: string): void {
  const n = card(cardId).onSacrificedDraw as number | undefined;
  for (let i = 0; i < (n ?? 0) && !ctx.over; i++) ctx.draw(p, cardId);
}

/** Pisteuse des dunes : après l'action, les régiments du chasseur refont leur effet d'arrivée (une fois par Pisteuse). */
export function processArrivalReplays(ctx: Ctx): void {
  const todo = ctx.arrivalReplays.splice(0);
  if (!todo.length) return;
  ctx.replaying = true;
  for (const r of todo) {
    for (let k = 0; k < r.n && !ctx.over; k++) {
      ctx.emit({ type: 'effect', key: 'pisteuse', player: r.p, cardId: 'pisteuse_dunes', data: {} });
      for (const u of ctx.units(r.p)) { if (ctx.over) break; if (ctx.isAlive(u)) arrivalEffects(ctx, r.p, u, u.cardId); }
    }
  }
  ctx.replaying = false;
  ctx.arrivalReplays.length = 0; // une Proie détruite pendant le rejeu n'en relance pas
}
