// Binômes, décembre 2026 (Nathan) : Chasseresse damnée revue et 18 nouvelles cartes bi-factions.
import { describe, expect, it } from 'vitest';
import { Ctx } from '../src/engine/ctx';
import { processArrivalReplays } from '../src/engine/play';
import type { GameState, PlayerId } from '../src/engine/types';
import { act, blankGame, give, place, unitAt } from './helpers';

const slot = (player: PlayerId, zone: 'avant' | 'arriere' | 'isole', idx: number) => ({ player, zone, idx });
const game = (): GameState => {
  const s = blankGame({ moralCheck: false, noRegimentDefeatFromTurn: { A: 999, B: 999 } });
  s.players.A.resource = 10;
  return s;
};
const lead = { leader: 'capitaine_garde', leaderOwner: 'A' as PlayerId };

describe('Chasseresse damnée (06/12/2026)', () => {
  it('chaque Proie détruite recule ta défaite par lassitude de 2 points, sans toucher ta lassitude', () => {
    const s = blankGame({ moralCheck: false, noRegimentDefeatFromTurn: { A: 999, B: 999 } });
    place(s, 'A', 'arriere', 0, 'chasseresse_damnee');
    const prey = place(s, 'B', 'avant', 1, 'recrue_imp');
    prey.prey = 'A';
    s.players.A.points = 10;
    const limit = s.config.defeatLassitude.A;
    const ctx = new Ctx(s);
    ctx.destroy(prey, 'effect');
    expect(s.config.defeatLassitude.A).toBe(limit + 2);
    expect(s.players.A.points).toBe(10);
  });
});

describe('Nouveaux binômes (06/12/2026)', () => {
  it('Fauconnier de la Marche : un Leader joué désigne la Proie en face de son porteur', () => {
    let s = game();
    place(s, 'A', 'isole', 0, 'fauconnier_marche');
    place(s, 'A', 'avant', 1, 'recrue_imp');
    place(s, 'B', 'avant', 1, 'recrue_imp');
    s = act(s, { type: 'play', handUid: give(s, 'A', 'capitaine_garde', { levelFree: true }), target: slot('A', 'avant', 1) }).state;
    expect(unitAt(s, 'B', 'avant', 1)!.prey).toBe('A');
  });

  it('Hymne de la Ligne : 5 END par voisin de ligne, +1 Moral si 2e Tactique du tour', () => {
    let s = game();
    place(s, 'A', 'avant', 0, 'recrue_imp', { currentEnd: 5, currentMor: 2 });
    place(s, 'A', 'avant', 1, 'recrue_imp', { currentEnd: 5, currentMor: 2 });
    s = act(s, { type: 'play', handUid: give(s, 'A', 'hymne_ligne', { levelFree: true }) }).state;
    expect(unitAt(s, 'A', 'avant', 0)!.currentEnd).toBe(10);
    expect(unitAt(s, 'A', 'avant', 0)!.currentMor).toBe(2);
    s = act(s, { type: 'play', handUid: give(s, 'A', 'hymne_ligne', { levelFree: true }) }).state;
    expect(unitAt(s, 'A', 'avant', 1)!.currentEnd).toBe(15);
    expect(unitAt(s, 'A', 'avant', 1)!.currentMor).toBe(3);
  });

  it('Intendante des sources : le soin du porteur se propage à ses voisins de ligne, sans rebond', () => {
    const s = game();
    const carrier = place(s, 'A', 'avant', 1, 'recrue_imp', { leader: 'intendante_sources', leaderOwner: 'A', currentEnd: 5 });
    const left = place(s, 'A', 'avant', 0, 'recrue_imp', { currentEnd: 5 });
    const right = place(s, 'A', 'avant', 2, 'recrue_imp', { currentEnd: 5, leader: 'intendante_sources', leaderOwner: 'A' });
    new Ctx(s).heal(carrier, 10, 0, 'test');
    expect(left.currentEnd).toBe(15);
    expect(right.currentEnd).toBe(15); // propagé une fois, sans repartir vers le porteur
    expect(carrier.currentEnd).toBe(15);
  });

  it('Conscrits du Pacte et Chapelain : le Démon invoqué garde la Formation et devient Empire', () => {
    let s = game();
    place(s, 'A', 'avant', 0, 'recrue_imp');
    place(s, 'A', 'avant', 1, 'conscrits_pacte', { leader: 'chapelain_banniere', leaderOwner: 'A' });
    s = act(s, { type: 'play', handUid: give(s, 'A', 'basilic_charniers', { levelFree: true }), target: slot('A', 'avant', 1) }).state;
    const u = unitAt(s, 'A', 'avant', 1)!;
    expect(u.cardId).toBe('basilic_charniers');
    expect(u.baseAtk).toBe(20 + 5);
    expect(u.types).toContain('Empire');
  });

  it('Chapelain : la lassitude venue d’une carte rend 1 Moral aux porteurs', () => {
    const s = game();
    const c = place(s, 'A', 'avant', 0, 'recrue_imp', { leader: 'chapelain_banniere', leaderOwner: 'A', currentMor: 2 });
    new Ctx(s).gainLassitude('A', 1, 'pacte_succession');
    expect(c.currentMor).toBe(3);
  });

  it('Serment de sang : +2 lassitude, le Leader passe et le nouveau porteur gagne Effrayant 1', () => {
    let s = game();
    place(s, 'A', 'avant', 0, 'recrue_imp', lead);
    place(s, 'A', 'avant', 1, 'recrue_imp');
    const before = s.players.A.points;
    s = act(s, { type: 'play', handUid: give(s, 'A', 'serment_sang', { levelFree: true }), target: slot('A', 'avant', 0), target2: slot('A', 'avant', 1) }).state;
    expect(unitAt(s, 'A', 'avant', 0)!.leader).toBeNull();
    expect(unitAt(s, 'A', 'avant', 1)!.leader).toBe('capitaine_garde');
    expect(unitAt(s, 'A', 'avant', 1)!.keywords).toContain('Effrayant 1');
    expect(s.players.A.points).toBe(before + 2);
  });

  it('Sergent des oasis : usure de 1 si un Leader est en place', () => {
    let s = game();
    place(s, 'A', 'avant', 0, 'recrue_imp', lead);
    const deck = s.players.B.deck.length;
    s = act(s, { type: 'play', handUid: give(s, 'A', 'sergent_oasis', { levelFree: true }), target: slot('A', 'avant', 1) }).state;
    expect(s.players.B.deck.length).toBe(deck - 1);
  });

  it('Ordre de réquisition : une carte par porteur de Leader, 3 au plus', () => {
    let s = game();
    for (let i = 0; i < 4; i++) place(s, 'A', 'avant', i, 'recrue_imp', lead);
    const deck = s.players.B.deck.length;
    s = act(s, { type: 'play', handUid: give(s, 'A', 'ordre_requisition', { levelFree: true }) }).state;
    expect(s.players.B.deck.length).toBe(deck - 3);
  });

  it('Pousse de l’Abîme : +1 niveau par tour, Minions au lieu du niveau 6', () => {
    let s = game();
    place(s, 'A', 'avant', 0, 'pousse_abime', { niveau: 4 });
    s = act(act(s, { type: 'endTurn' }).state, { type: 'endTurn' }).state;
    const u = unitAt(s, 'A', 'avant', 0)!;
    expect(u.niveau).toBe(5);
    expect(u.keywords).not.toContain('Minions');
    s = act(act(s, { type: 'endTurn' }).state, { type: 'endTurn' }).state;
    expect(unitAt(s, 'A', 'avant', 0)!.niveau).toBe(5);
    expect(unitAt(s, 'A', 'avant', 0)!.keywords).toContain('Minions');
  });

  it('Offrande au désert et Arbre des pendus : usure du niveau sacrifié, soins par Élémental', () => {
    let s = game();
    place(s, 'A', 'arriere', 0, 'arbre_pendus');
    place(s, 'A', 'avant', 0, 'pousse_abime', { niveau: 3 });
    const hurt = place(s, 'A', 'avant', 2, 'recrue_imp', { currentEnd: 1 });
    const deck = s.players.B.deck.length;
    s = act(s, { type: 'play', handUid: give(s, 'A', 'offrande_desert', { levelFree: true }), target: slot('A', 'avant', 0) }).state;
    expect(s.players.B.deck.length).toBe(deck - 3);
    expect(unitAt(s, 'A', 'avant', 0)).toBeNull();
    // Un seul Élémental restant (l'Arbre) : un soin de 10 END sur le plus blessé.
    expect(unitAt(s, 'A', 'avant', 2)!.currentEnd).toBe(hurt.currentEnd + 10);
  });

  it('Oracle des épines : la réduction s’empile par gain de lassitude ; au-delà du coût, 1 carte piochée', () => {
    let s = game();
    place(s, 'A', 'arriere', 0, 'oracle_epines');
    const ctx = new Ctx(s);
    ctx.gainLassitude('A', 1, 'pacte_succession');
    ctx.gainLassitude('A', 1, 'pacte_succession');
    expect(s.players.A.oracle?.n).toBe(2);
    const res = s.players.A.resource, hand = s.players.A.hand.length;
    s = act(s, { type: 'play', handUid: give(s, 'A', 'hymne_ligne', { levelFree: true }) }).state;
    expect(s.players.A.resource).toBe(res); // coût 1 - 2 → 0
    expect(s.players.A.hand.length).toBe(hand + 1); // une seule carte piochée
    expect(s.players.A.oracle).toBeUndefined();
  });

  it('Rabatteur des oasis : Proie au Moral le plus bas, puis usure de 1', () => {
    let s = game();
    place(s, 'B', 'avant', 0, 'recrue_imp');
    place(s, 'B', 'avant', 1, 'recrue_imp', { currentMor: 1 });
    const deck = s.players.B.deck.length;
    s = act(s, { type: 'play', handUid: give(s, 'A', 'rabatteur_oasis', { levelFree: true }), target: slot('A', 'avant', 0) }).state;
    expect(unitAt(s, 'B', 'avant', 1)!.prey).toBe('A');
    expect(s.players.B.deck.length).toBe(deck - 1);
  });

  it('Pisteuse des dunes : la Proie détruite fait rejouer les arrivées, sans relance en chaîne', () => {
    const s = game();
    place(s, 'A', 'arriere', 0, 'pisteuse_dunes');
    place(s, 'A', 'avant', 0, 'rabatteur_oasis');
    const prey = place(s, 'B', 'avant', 0, 'recrue_imp', { prey: 'A' });
    const other = place(s, 'B', 'avant', 1, 'recrue_imp');
    const deck = s.players.B.deck.length;
    const ctx = new Ctx(s);
    ctx.destroy(prey, 'effect');
    processArrivalReplays(ctx);
    expect(other.prey).toBe('A');
    expect(s.players.B.deck.length).toBe(deck - 1);
    expect(ctx.arrivalReplays.length).toBe(0);
  });

  it('Présage des sables : choisir la carte défaussée, ou les 3 si 2e Tactique du tour', () => {
    let s = game();
    s.players.B.deck = ['recrue_imp', 'capitaine_garde', 'recrue_imp', ...s.players.B.deck.slice(3)];
    s = act(s, { type: 'play', handUid: give(s, 'A', 'presage_sables', { levelFree: true }) }).state;
    expect(s.pending[0]?.kind).toBe('presage');
    s = act(s, { type: 'choose', option: 1 }).state;
    expect(s.players.B.discard).toContain('capitaine_garde');
    expect(s.players.B.deck.slice(0, 2)).toEqual(['recrue_imp', 'recrue_imp']);
    const deck = s.players.B.deck.length;
    s = act(s, { type: 'play', handUid: give(s, 'A', 'presage_sables', { levelFree: true }) }).state;
    expect(s.players.B.deck.length).toBe(deck - 3);
  });

  it('Djinn des pactes : chaque gain de lassitude venu d’une carte use la pioche adverse', () => {
    const s = game();
    place(s, 'A', 'isole', 0, 'djinn_pactes');
    const deck = s.players.B.deck.length;
    const ctx = new Ctx(s);
    ctx.gainLassitude('A', 1, 'pacte_succession');
    ctx.gainLassitude('A', 2, 'serment_sang');
    expect(s.players.B.deck.length).toBe(deck - 2);
  });

  it('Basilic des charniers : rejoue l’arrivée du régiment sacrifié', () => {
    let s = game();
    place(s, 'A', 'avant', 0, 'rabatteur_oasis');
    place(s, 'B', 'avant', 2, 'recrue_imp', { currentMor: 1 });
    const deck = s.players.B.deck.length;
    s = act(s, { type: 'play', handUid: give(s, 'A', 'basilic_charniers', { levelFree: true }), target: slot('A', 'avant', 0) }).state;
    expect(unitAt(s, 'A', 'avant', 0)!.cardId).toBe('basilic_charniers');
    expect(unitAt(s, 'B', 'avant', 2)!.prey).toBe('A');
    expect(s.players.B.deck.length).toBe(deck - 1);
  });
});
