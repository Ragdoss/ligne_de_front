// Combat de fin de tour et comparaison de Moral.

import { Ctx, addKeyword, card, keywordValue, opponentOf } from './ctx';
import { scenarioMoralCheckLost } from './scenario';
import type { PlayerId, Unit, Zone } from './types';

function lowestMoral(list: (Unit | null | undefined)[]): Unit | null {
  let best: Unit | null = null;
  for (const u of list) if (u && (!best || u.currentMor < best.currentMor)) best = u;
  return best;
}

/**
 * Cible d'un attaquant :
 * - avec Distance (avant, arrière ou isolé) : le plus faible en Moral de tout l'avant et l'arrière adverses
 *   (Traqueuse sylvestre : la plus basse END ; Marque du chasseur : le régiment marqué) ;
 * - avant sans Distance : le régiment en miroir, sinon le plus faible en Moral parmi les arrières adjacents (percée)
 *   (Visez les faibles : le régiment arrière désigné) ;
 * - arrière sans Distance : le plus faible des deux avants adjacents, sinon l'arrière en miroir.
 */
export function pickTarget(ctx: Ctx, a: Unit, p: PlayerId, zone: Zone, idx: number): Unit | null {
  const opp = ctx.player(opponentOf(p)).board;
  const distance = ctx.hasDistance(a);
  // Terrain scindé (Titan de la Fracture) : on ne frappe que sur son propre terrain.
  const here = (z: 'avant' | 'arriere', i: number) => ctx.sameSeg({ zone, idx }, { zone: z, idx: i });
  const all = [...opp.avant.map((u, i) => (here('avant', i) ? u : null)), ...opp.arriere.map((u, i) => (here('arriere', i) ? u : null))];
  if (a.leader && !a.brokenMorale && card(a.leader).leaderTargetsPrey) { // Druide Ancien (équilibrage 14) : la Proie en priorité
    const prey = all.find(u => u && u.prey === p);
    if (prey) return prey;
  }
  if (distance) {
    // Marque du chasseur : les régiments à Distance de ce joueur attaquent le régiment marqué.
    const marked = all.find(u => u && u.markedBy === p);
    if (marked) return marked;
    // Sentinelle de chêne : les régiments à Distance doivent l'attaquer.
    const preyFirst = card(a.cardId).targetsPreyFirst && !a.brokenMorale ? all.find(u => u && u.prey === p) : null; // Traqueuse sylvestre
    const taunts = all.filter(u => u && !u.brokenMorale && card(u.cardId).tauntsDistance);
    if (taunts.length) return lowestMoral(taunts);
    if (preyFirst) return preyFirst;
    if (card(a.cardId).targetsLowestEnd && !a.brokenMorale) { // Traqueuse sylvestre
      let best: Unit | null = null;
      for (const u of all) if (u && (!best || u.currentEnd < best.currentEnd)) best = u;
      return best;
    }
    return lowestMoral(all);
  }
  if (zone === 'avant') {
    const exposed = all.find(u => u && u.exposedTo === p); // Visez les faibles (rangée arrière, ou la Proie)
    if (exposed) return exposed;
    if (card(a.cardId).attacksPreyInFront && !a.brokenMorale) { // Cavalier Elfe : charge la Proie si elle est en première ligne
      const prey = opp.avant.find((u, i) => u && u.prey === p && here('avant', i));
      if (prey) return prey;
    }
    return opp.avant[idx] ?? lowestMoral(ctx.adjBack(idx).map(k => opp.arriere[k]));
  }
  if (zone === 'arriere') return lowestMoral(ctx.adjFront(idx).map(i => opp.avant[i])) ?? opp.arriere[idx] ?? null;
  return null;
}

/** Chant de la traque : les régiments à Distance de `p` frappent tout de suite (par initiative décroissante). */
export function volley(ctx: Ctx, p: PlayerId, atPrey = false): void {
  const shooters = ctx.units(p).filter(u => ctx.hasDistance(u) && ctx.effectiveAtk(u) > 0 && !u.stunned)
    .sort((x, y) => ctx.effectiveIni(y) - ctx.effectiveIni(x));
  for (const u of shooters) {
    if (ctx.over) return;
    const pos = ctx.slotOf(u.uid);
    if (!pos || pos.player !== p || isRooted(ctx, u)) continue;
    const prey = atPrey ? ctx.preyOf(p) : null; // Chant de la traque : la Proie d'abord
    const t = prey ?? pickTarget(ctx, u, p, pos.zone, pos.idx);
    if (t) attack(ctx, u, t);
  }
  if (!ctx.over) for (const x of ctx.units(opponentOf(p))) if (x.markedBy === p) x.markedBy = null;
}

/** Racines immobilisantes : le régiment ne peut pas attaquer tant que le lanceur contrôle un Élémentaux. */
function isRooted(ctx: Ctx, u: Unit): boolean {
  return !!u.rootedBy && ctx.units(u.rootedBy).some(x => x.types.includes('Élémentaux'));
}

export function resolveCombat(ctx: Ctx, ending: PlayerId): void {
  ctx.emit({ type: 'combatStart', player: ending });

  // Soins récurrents des Leaders (Chamane de la Forêt) : à chaque fin de tour, pour les deux joueurs.
  for (const p of ['A', 'B'] as PlayerId[]) {
    for (const u of ctx.units(p)) {
      const h = u.leader ? card(u.leader).healEachTurn : 0;
      if (h) ctx.heal(u, h, 0, u.leader!);
    }
  }
  // Soigneurs (Dryades, Élémentaire d'Eau) : à la fin du tour de leur contrôleur, soignent le plus blessé.
  for (const healer of ctx.units(ending)) {
    const d = card(healer.cardId);
    if (!d.healsMostInjuredEachTurn) continue;
    let best: Unit | null = null, miss = 0;
    for (const x of ctx.units(ending)) if (x.maxEnd - x.currentEnd > miss) { best = x; miss = x.maxEnd - x.currentEnd; }
    if (!best) continue;
    const r = ctx.heal(best, d.healsMostInjuredEachTurn, (d.healMorWithHeal as number | undefined) ?? 0, healer.cardId);
    if (d.moralOnFullHeal && r.end > 0 && best.currentEnd >= best.maxEnd) ctx.heal(best, 0, d.moralOnFullHeal, healer.cardId);
  }

  // Tréant Millénaire : soigne tous les régiments de son contrôleur.
  for (const healer of ctx.units(ending)) {
    const n = card(healer.cardId).healsAllEachTurn as number | undefined;
    if (n) for (const x of ctx.units(ending)) ctx.heal(x, n, 0, healer.cardId);
  }

  // Maître du Chenil Infernal : avant les attaques, comble le rang avant de son contrôleur de Chiens (Minions).
  if (ctx.units(ending).some(u => card(u.cardId).summonsChienInfernalEachTurn)) {
    const row = ctx.player(ending).board.avant;
    row.forEach((slot, idx) => {
      if (slot) return;
      const pup = ctx.makeUnit('chien_infernal', ending, true);
      if (!pup.keywords.includes('Minions')) pup.keywords.push('Minions');
      row[idx] = pup;
      ctx.emit({ type: 'deployed', player: ending, uid: pup.uid, cardId: pup.cardId, slot: { player: ending, zone: 'avant', idx } });
    });
  }

  // Gardienne du seuil : avant les attaques, ses voisins de la ligne avant regagnent END et Moral (à chaque combat).
  for (const p of ['A', 'B'] as PlayerId[]) {
    for (const g of ctx.units(p)) {
      const h = card(g.cardId).healsFrontNeighborsBeforeCombat as { end: number; mor: number } | undefined;
      const ref = h && !g.brokenMorale ? ctx.slotOf(g.uid) : null;
      if (!ref) continue;
      for (const n of ctx.neighbors(ref)) if (ctx.slotOf(n.uid)?.zone === 'avant') ctx.heal(n, h!.end, h!.mor, g.cardId);
    }
  }

  type Att = { u: Unit; p: PlayerId; zone: Zone; idx: number };
  const attackers: Att[] = [];
  for (const p of ['A', 'B'] as PlayerId[]) {
    const b = ctx.player(p).board;
    b.avant.forEach((u, idx) => { if (u) attackers.push({ u, p, zone: 'avant', idx }); });
    b.arriere.forEach((u, idx) => { if (u) attackers.push({ u, p, zone: 'arriere', idx }); });
    if (b.isole && ctx.hasDistance(b.isole)) attackers.push({ u: b.isole, p, zone: 'isole', idx: 0 });
  }
  // Lent : n'attaque qu'au combat de fin de tour de son contrôleur.
  const eligible = attackers.filter(a => !(a.u.keywords.includes('Lent') && a.p !== ending));
  // Initiative décroissante ; à égalité, le joueur dont c'est le tour frappe en premier.
  eligible.sort((x, y) => {
    const d = ctx.effectiveIni(y.u) - ctx.effectiveIni(x.u);
    if (d !== 0) return d;
    if (x.p === y.p) return 0;
    return x.p === ending ? -1 : 1;
  });

  // Chevaucheurs du mirage : nombre d'attaques de chaque camp avant la première attaque adverse.
  const firstCount: Record<PlayerId, number> = { A: 0, B: 0 };
  const attacked: Record<PlayerId, boolean> = { A: false, B: false };
  // Prime : on retient qui a déjà attaqué pendant ce combat.
  const done = new Set<number>();
  ctx.combatAttacked = done;
  // Vent de l'aurore : ce tour-ci, les régiments moins rapides que le régiment ciblé n'attaquent pas.
  const marker = ctx.turnMarker();
  const aur = ctx.player(ending).aurora;
  const aurUnit = aur && aur.marker === marker ? ctx.findUnit(aur.uid) : null;
  const aurIni = aurUnit ? ctx.effectiveIni(aurUnit) : null;
  for (const a of eligible) {
    if (ctx.over) return;
    const pos = ctx.slotOf(a.u.uid);
    if (!pos || pos.player !== a.p) continue; // détruit (ou libéré : il a changé de camp) plus tôt dans ce combat
    if (a.u.stunned) {
      a.u.stunned = false;
      ctx.emit({ type: 'skipAttack', uid: a.u.uid, cardId: a.u.cardId, reason: 'stunned' });
      continue;
    }
    if (isRooted(ctx, a.u)) { ctx.emit({ type: 'skipAttack', uid: a.u.uid, cardId: a.u.cardId, reason: 'rooted' }); continue; }
    if (aurIni !== null && ctx.effectiveIni(a.u) < aurIni) { ctx.emit({ type: 'skipAttack', uid: a.u.uid, cardId: a.u.cardId, reason: 'aurora' }); continue; }
    if (ctx.effectiveAtk(a.u) <= 0 || card(a.u.cardId).neverAttacks) { // (captifs du Geôlier, chariot du tribut : jamais)
      if ((card(a.u.cardId).atk ?? 0) > 0) ctx.emit({ type: 'skipAttack', uid: a.u.uid, cardId: a.u.cardId, reason: 'noAtk' });
      continue;
    }
    // La position est relue : un régiment peut avoir été déplacé avant son attaque.
    const target = pickTarget(ctx, a.u, a.p, pos.zone, pos.idx);
    if (!target) continue;
    if (!attacked[opponentOf(a.p)]) firstCount[a.p]++;
    attacked[a.p] = true;
    const prime = attack(ctx, a.u, target);
    done.add(a.u.uid);
    // Première Lame : Prime, elle attaque une seconde fois.
    if (prime && !ctx.over && card(a.u.cardId).primeExtraAttack && ctx.isAlive(a.u) && !a.u.brokenMorale) {
      const posP = ctx.slotOf(a.u.uid);
      const tP = posP && posP.player === a.p ? pickTarget(ctx, a.u, a.p, posP.zone, posP.idx) : null;
      if (tP) attack(ctx, a.u, tP);
    }
    // Cuirassiers lourds : une seconde attaque après avoir détruit un régiment (une fois par combat).
    if (!ctx.over && card(a.u.cardId).extraAttackOnKill && !ctx.isAlive(target) && ctx.isAlive(a.u) && !a.u.brokenMorale) {
      const pos3 = ctx.slotOf(a.u.uid);
      const t3 = pos3 && pos3.player === a.p ? pickTarget(ctx, a.u, a.p, pos3.zone, pos3.idx) : null;
      if (t3) attack(ctx, a.u, t3);
    }
    // Grand Maître d'armes : seconde frappe à moitié d'ATK.
    if (!ctx.over && a.u.leader && !a.u.brokenMorale && card(a.u.leader).leaderDoubleStrike) {
      const pos2 = ctx.slotOf(a.u.uid);
      const t2 = pos2 && pos2.player === a.p ? pickTarget(ctx, a.u, a.p, pos2.zone, pos2.idx) : null;
      if (t2) attack(ctx, a.u, t2, 0.5);
    }
  }
  ctx.combatAttacked = null;
  if (ctx.over) return;
  // Avantage décisif : au moins 3 de tes régiments ont attaqué avant le premier adverse → pioche 2 (par exemplaire).
  const dec = ctx.player(ending).decisive;
  if (dec && dec.marker === marker && firstCount[ending] >= 3) {
    ctx.emit({ type: 'effect', key: 'avantageDecisifOk', player: ending, cardId: 'avantage_decisif' });
    for (let i = 0; i < 2 * dec.count && !ctx.over; i++) ctx.draw(ending, 'avantage_decisif');
    if (ctx.over) return;
  }
  for (const p of ['A', 'B'] as PlayerId[]) {
    if (firstCount[p] < 3) continue;
    for (const u of ctx.units(p)) if (card(u.cardId).mirageIfThreeFirstAttacks) { addKeyword(u, 'Mirage 1'); ctx.emit({ type: 'effect', key: 'mirageGained', player: p, cardId: u.cardId, data: { uid: u.uid } }); }
  }

  // Fin des effets ponctuels de combat et de la pénalité d'apparition.
  for (const p of ['A', 'B'] as PlayerId[]) {
    for (const u of ctx.units(p)) {
      u.justDeployed = false;
      u.ignoreArmor = false;
      u.tempAtk = 0; u.tempDebuffAtk = 0; u.tempArm = 0; u.tempIni = 0;
      if (u.lingerCombats && --u.lingerCombats <= 0) { u.lingerCombats = 0; u.lingerAtk = 0; } // Rançon d'Âmes
      u.stunned = !!u.stunHold; // Chaînes de l'Abîme avec Offrande : reste sonné jusqu'au prochain tour du lanceur
      u.woundedByFrondeur = false;
      u.blinded = false;
      u.markedBy = null; u.exposedTo = null; // Marque du chasseur, Visez les faibles : « ce tour-ci »
      u.tempAtkVsPrey = 0;
      u.tempPrimeAtk = 0;
    }
  }
  if (ctx.over) return;
  moralCheck(ctx);
}

/** Prime : bonus d'ATK si l'attaquant a Prime (mot-clé, Leader, aura, tactique) ; null s'il n'a pas Prime. */
function primeBonus(ctx: Ctx, a: Unit): number | null {
  if (a.brokenMorale) return null;
  const d = card(a.cardId);
  let has = a.keywords.includes('Prime'), bonus = (d.primeAtk as number | undefined) ?? 0;
  const lp = a.leader ? card(a.leader).leaderPrimeAtk as number | undefined : undefined; // Vif-argent
  if (lp) { has = true; bonus += lp; }
  if (a.tempPrimeAtk) { has = true; bonus += a.tempPrimeAtk; } // Coup d'avance
  for (const x of ctx.units(a.controller)) { // Maîtresse de l'initiative : tes régiments ont Prime : +5 ATK
    const au = x.leader && !x.brokenMorale ? card(x.leader).auraPrimeAtk as number | undefined : undefined;
    if (au) { has = true; bonus += au; }
  }
  return has ? bonus : null;
}

/** Une attaque. Retourne true si Prime s'est déclenchée (l'attaquant a frappé avant que sa cible ait attaqué). */
export function attack(ctx: Ctx, a: Unit, target: Unit, mult = 1): boolean {
  // Mirage X : l'attaque frappe le vide (X fois par partie ; perdu avec le Moral brisé).
  const mirage = target.brokenMorale ? 0 : keywordValue(target, 'Mirage');
  if (mirage > 0) {
    target.keywords = target.keywords.filter(k => !k.startsWith('Mirage '));
    if (mirage > 1) target.keywords.push(`Mirage ${mirage - 1}`);
    ctx.emit({ type: 'effect', key: 'mirage', player: target.controller, cardId: target.cardId, data: { uid: target.uid, attacker: a.cardId } });
    return false;
  }
  const pb = primeBonus(ctx, a);
  const prime = pb !== null && !ctx.combatAttacked?.has(target.uid);
  const ad = card(a.cardId);
  if (prime) {
    ctx.emit({ type: 'effect', key: 'prime', player: a.controller, cardId: a.cardId, data: { uid: a.uid, target: target.cardId } });
    if (ad.primeArm) a.tempArm += ad.primeArm as number; // Gardien du crépuscule
  }
  let atk = Math.round(ctx.effectiveAtk(a) * mult) + (prime ? pb! : 0);
  // Sentinelle de chêne : Communion, ses attaquants perdent de l'ATK.
  const loss = card(target.cardId).communionAttackerAtkLoss as number | undefined;
  if (loss && !target.brokenMorale && ctx.communion(target.controller)) atk = Math.max(0, atk - loss);
  // Gardien des chaînes : attaquer un de ses voisins coûte de l'ATK.
  const tPos = ctx.slotOf(target.uid);
  if (tPos) for (const g of ctx.neighbors(tPos)) if (!g.brokenMorale && g.chainsLoss) atk = Math.max(0, atk - g.chainsLoss);
  const vsMounted = card(a.cardId).bonusVsMounted ?? (a.types.includes('Lancier') ? 10 : 0);
  if (vsMounted && target.types.includes('Monté') && !a.brokenMorale) atk += vsMounted;
  const vsTypes = card(a.cardId).bonusVsTypes as Record<string, number> | undefined;
  if (vsTypes && !a.brokenMorale) for (const [t, v] of Object.entries(vsTypes)) if (target.types.includes(t)) atk += v;
  const vsBroken = card(a.cardId).bonusVsBroken as number | undefined; // Sentinelle des cimes (Moral brisé ou Proie)
  const isPrey = target.prey === a.controller;
  if (vsBroken && (target.brokenMorale || (isPrey && card(a.cardId).bonusVsBrokenAlsoPrey)) && !a.brokenMorale) atk += vsBroken;
  if (isPrey) {
    if (!a.brokenMorale) atk += (card(a.cardId).bonusVsPrey as number | undefined) ?? 0; // Archer des Bois
    atk += a.tempAtkVsPrey ?? 0; // Volée de Flèches
    for (const x of ctx.units(a.controller)) if (!x.brokenMorale) atk += (card(x.cardId).alliesAtkVsPrey as number | undefined) ?? 0; // Éclaireuse des fourrés
    if (a.leader && !a.brokenMorale) atk += (card(a.cardId).preyAtkWithLeader as number | undefined) ?? 0; // Archers de la Garde sylvestre
    if (a.leader && !a.brokenMorale) atk += (card(a.leader).leaderAtkVsPrey as number | undefined) ?? 0; // Druide Ancien
  }
  // Maître des embuscades : + l'avance d'INI de l'attaquant sur sa cible.
  if (a.leader && !a.brokenMorale && card(a.leader).leaderIniDiffAtk) atk += Math.max(0, ctx.effectiveIni(a) - ctx.effectiveIni(target));
  if (target.markedBy === a.controller && ctx.hasDistance(a)) atk += (card('marque_chasseur').markAtk as number | undefined) ?? 0; // Marque du chasseur
  // Pénétration d'armure X : l'attaquant ignore les X premiers points d'Armure de sa cible.
  const penVal = (a.brokenMorale ? 0 : keywordValue(a, 'Pénétration')) // cumulée, comme tout mot-clé chiffré
    + (target.markedBy === a.controller && ctx.hasDistance(a) ? ((card('marque_chasseur').markPen as number | undefined) ?? 5) : 0); // Marque du chasseur
  const arm = a.ignoreArmor ? 0 : Math.max(0, ctx.effectiveArm(target) - penVal);
  let damage = Math.max(0, atk - arm);
  if (target.pactShield && damage > 0) {
    // Pacte de Survie : les dégâts évités deviennent de la lassitude (1 par tranche de 10, reliquat conservé).
    const sh = target.pactShield;
    sh.endAcc += damage;
    const g = Math.floor(sh.endAcc / 10);
    sh.endAcc %= 10;
    ctx.emit({ type: 'effect', key: 'pactEnd', player: sh.owner, cardId: 'pacte_survie', data: { uid: target.uid, avoided: damage } });
    damage = 0;
    if (g) ctx.gainLassitude(sh.owner, g, 'pacte_survie');
    if (ctx.over) return prime;
  }
  target.currentEnd = Math.max(0, target.currentEnd - damage);
  if (damage > 0 && card(a.cardId).woundInflictsFrondeurMill) target.woundedByFrondeur = true;
  const fearVal = a.brokenMorale ? 0 : ctx.fear(a);
  let wanted = 1 + fearVal + (prime ? ((ad.primeMoral as number | undefined) ?? 0) : 0); // Archère du premier trait
  const capM = target.moralCapOwner ? ctx.turnMarker() : null; // Rempart de chair : 1 Moral au plus par tour par les attaques
  if (capM !== null) wanted = Math.min(wanted, Math.max(0, 1 - (target.moralCapMarker === capM ? target.moralCapUsed ?? 0 : 0)));
  const moralLoss = ctx.loseMoral(target, wanted);
  if (capM !== null) { target.moralCapUsed = (target.moralCapMarker === capM ? target.moralCapUsed ?? 0 : 0) + moralLoss; target.moralCapMarker = capM; }
  ctx.checkBroken(target);
  ctx.emit({
    type: 'attack', attacker: a.uid, attackerCard: a.cardId, target: target.uid, targetCard: target.cardId,
    atk, arm, damage, moralLoss, end: target.currentEnd, mor: target.currentMor,
  });
  // Roguelite, Archère du Glissement : Prime, la cible perd définitivement de l'END maximale.
  const titanEnd = prime ? (ad.primeTitanEnd as number | undefined) : undefined;
  if (titanEnd) {
    target.maxEnd = Math.max(1, target.maxEnd - titanEnd);
    target.currentEnd = Math.min(target.currentEnd, target.maxEnd);
    ctx.permaDebuff(target.controller, target.cardId, { end: -titanEnd });
  }
  // Roguelite, Essence de la réalité : chaque attaque contre elle use définitivement des régiments de son camp
  // (autant que le niveau de l'attaquant) : -1 ATK, -1 INI, -1 ARM.
  if (card(target.cardId).essenceDrain) {
    const pool = ctx.units(target.controller).filter(x => x.uid !== target.uid);
    for (let i = 0; i < ctx.player(a.controller).level && pool.length; i++) {
      const v = pool.splice(ctx.randomInt(pool.length), 1)[0]!;
      v.baseAtk = Math.max(0, v.baseAtk - 1); v.ini = Math.max(0, v.ini - 1); v.baseArm = Math.max(0, v.baseArm - 1);
      ctx.permaDebuff(target.controller, v.cardId, { atk: -1, ini: -1, arm: -1 });
    }
  }
  const dead = target.currentEnd <= 0 || target.currentMor <= 0;
  if (prime && !dead && ad.primeStun) { // Duelliste sylvestre
    target.stunned = true; target.stunnedBy = a.uid;
    ctx.emit({ type: 'stunned', uid: target.uid, cardId: target.cardId, by: a.uid });
  }
  if (prime && ad.primeDiscard) { // Coursiers du mirage
    const oh = ctx.player(target.controller).hand;
    for (let i = 0; i < (ad.primeDiscard as number) && oh.length && !ctx.over; i++) ctx.discardFromHand(target.controller, oh[ctx.randomInt(oh.length)]!.uid, a.cardId);
    if (ctx.over) return prime;
  }
  if (card(a.cardId).stunsTargetOnAttack && !dead) {
    target.stunned = true;
    target.stunnedBy = a.uid;
    ctx.emit({ type: 'stunned', uid: target.uid, cardId: target.cardId, by: a.uid });
  }
  // Rangers, porteur de Chant du Vent : leur cible devient la Proie.
  if (!dead && (card(a.cardId).preyOnAttack || (a.leader && !a.brokenMorale && card(a.leader).leaderPreyOnAttack))) ctx.setPrey(a.controller, target, a.cardId);
  // Terreur, la sentinelle (ex-Gargouille sentinelle) : attaquer un de ses alliés adjacents coûte du Moral à l'attaquant.
  const tRef = ctx.slotOf(target.uid);
  let punish = 0;
  if (tRef) for (const g of ctx.neighbors(tRef)) if (!g.brokenMorale) punish += (card(g.cardId).punishesAttackersOfNeighbors as number | undefined) ?? 0;
  const owner = target.controller;
  // Débordement X : frapper un régiment de première ligne blesse aussi les deux régiments derrière lui.
  const over = a.brokenMorale ? 0 : keywordValue(a, 'Débordement');
  if (over && tRef?.zone === 'avant') {
    for (const k of ctx.adjBack(tRef.idx)) {
      const b = ctx.player(owner).board.arriere[k];
      if (!b) continue;
      b.currentEnd = Math.max(0, b.currentEnd - over);
      ctx.emit({ type: 'effect', key: 'debordement', player: a.controller, cardId: a.cardId, data: { uid: b.uid, target: b.cardId, damage: over } });
      if (b.currentEnd <= 0) { ctx.destroy(b, 'end', a); if (ctx.over) return prime; }
    }
  }
  if (dead) {
    const cause = target.currentEnd <= 0 && target.currentMor <= 0 ? 'both' : target.currentEnd <= 0 ? 'end' : 'moral';
    ctx.destroy(target, cause, a);
    if (ctx.over) return prime;
    // Seigneur des tourments : chaque régiment détruit par le porteur donne de la lassitude à l'adversaire.
    const kl = a.leader && !a.brokenMorale && !ctx.isAlive(target) ? card(a.leader).leaderKillLassitude as number | undefined : undefined;
    if (kl) { ctx.gainLassitude(owner, kl, a.leader!); if (ctx.over) return prime; }
    if (ctx.isAlive(a) && !a.brokenMorale && !ctx.isAlive(target)) { // (Racines protectrices, Bénédiction : la cible a pu survivre)
      // Pillage X : l'adversaire défausse le dessus de sa pioche.
      let pil = keywordValue(a, 'Pillage');
      // Escadron des sables : ses voisins Montés sur sa ligne gagnent Pillage 1.
      const aRef0 = a.types.includes('Monté') ? ctx.slotOf(a.uid) : null;
      if (aRef0) for (const n of ctx.rowNeighbors(aRef0)) if (!n.brokenMorale) pil += (card(n.cardId).pillageAuraMounted as number | undefined) ?? 0;
      if (pil) ctx.mill(owner, pil, a.cardId);
      // Cavaliers de la Garde : ses alliés adjacents regagnent du Moral.
      const rally = card(a.cardId).killRalliesNeighbors as number | undefined;
      const aRef = ctx.slotOf(a.uid);
      if (rally && aRef) for (const n of ctx.neighbors(aRef)) ctx.heal(n, 0, rally, a.cardId);
    }
  }
  if (punish && !ctx.over && ctx.isAlive(a)) {
    const lost = ctx.loseMoral(a, punish);
    if (lost) ctx.emit({ type: 'moralLoss', uid: a.uid, cardId: a.cardId, amount: lost, source: 'gargouille_sentinelle' });
    ctx.checkBroken(a);
    if (a.currentMor <= 0) ctx.destroy(a, 'moral');
  }
  // Titan de la Discorde (roguelite) : à sa 3e attaque contre lui, le régiment passe de son côté (après le combat).
  const dc = ctx.s.scenario?.discorde;
  if (dc && !ctx.over && target.cardId === dc.titan && a.controller !== dc.pid && ctx.isAlive(a)) {
    a.discordeHits = (a.discordeHits ?? 0) + 1;
    if (a.discordeHits >= dc.switchAt) a.discordeSwitch = true;
    ctx.emit({ type: 'effect', key: 'discordeHit', player: a.controller, cardId: a.cardId, data: { uid: a.uid, n: a.discordeHits, of: dc.switchAt } });
  }
  return prime;
}

/** Lassitude de la comparaison de Moral selon le plus haut niveau des deux joueurs (niveaux 1 à 5). */
export const MORAL_CHECK_LASSITUDE = [1, 1, 2, 2, 3];

/** Le joueur au Moral total le plus bas gagne de la lassitude (selon le plus haut niveau des deux joueurs, ou réglage). */
export function moralCheck(ctx: Ctx): void {
  const cfg = ctx.s.config;
  if (!cfg.moralCheck) return;
  const top = Math.max(ctx.player('A').level, ctx.player('B').level);
  const lvl = cfg.moralCheckLassitude ?? MORAL_CHECK_LASSITUDE[Math.min(5, Math.max(1, top)) - 1]!;
  // Maréchal d'Empire : seul régiment en jeu + ce Leader = comparaison gagnée d'office.
  const solo = (p: PlayerId) => {
    const us = ctx.units(p);
    return us.length === 1 && !!us[0]!.leader && !!card(us[0]!.leader!).soloWinsMoralCheck;
  };
  const sA = solo('A'), sB = solo('B');
  const total = (p: PlayerId) => ctx.units(p).filter(u => !card(u.cardId).excludeFromMoralTotal).reduce((s, u) => s + u.currentMor, 0);
  const totals = { A: total('A'), B: total('B') };
  let loser: PlayerId | null = null;
  if (sA !== sB) loser = sA ? 'B' : 'A';
  else if (totals.A < totals.B) loser = 'A';
  else if (totals.B < totals.A) loser = 'B';
  ctx.emit({ type: 'moralCheck', totals, loser, amount: loser ? lvl : 0 });
  if (loser) {
    ctx.gainLassitude(loser, lvl, 'moralCheck');
    scenarioMoralCheckLost(ctx, loser);
  }
}
