// Roguelite, 06/12/2026 (Nathan) : Maskin-Pa, l'Élue des démons — 4e champion, ses améliorations et ses étendards.
import { describe, expect, it } from 'vitest';
import { chooseAction } from '../src/ai/heuristic';
import { CARDS } from '../src/data/cards';
import { DEMON_SCENARIOS } from '../src/campaign/demons';
import { Ctx } from '../src/engine/ctx';
import { applyAction, createGame } from '../src/engine/game';
import { OFFRANDE_CARDS } from '../src/engine/play';
import type { GameState, PlayerId } from '../src/engine/types';
import {
  afterFight, championOf, CHAMPIONS, DEMON_UNLOCK, etendardChoices, fight, keptLassitude, newMeta, newRun, registerRun, upgradesFor,
  variantDef, type NodeOption, type RunState,
} from '../src/roguelite/run';
import { act, blankGame, give, place, unitAt } from './helpers';

const COMBAT: NodeOption = { kind: 'combat', reward: 'or', deck: 'cd4' };
const slot = (player: PlayerId, zone: 'avant' | 'arriere' | 'isole', idx: number) => ({ player, zone, idx });
const game = (): GameState => {
  const s = blankGame({ moralCheck: false, noRegimentDefeatFromTurn: { A: 999, B: 999 } });
  s.players.A.resource = 10;
  return s;
};
/** Démon qui demande un sacrifice (pour Démonologie et les sacrifices des tests). */
const SAC_DEMON = Object.keys(CARDS).find(id => CARDS[id]!.types?.includes('Démon') && CARDS[id]!.sacrificeMinLevel === 1 && CARDS[id]!.cardType === 'Regiment' && (CARDS[id]!.atk ?? 0) >= 10)!;

describe('Maskin-Pa : le champion', () => {
  it('Démons, deck de départ de la campagne Démons, débloquée par la ville assiégée', () => {
    const c = championOf('maskinpa');
    expect(CHAMPIONS.map(x => x.id)).toContain('maskinpa');
    expect(c.faction).toBe('demons');
    expect(c.unlock).toBe(DEMON_UNLOCK);
    expect(c.deck()).toEqual(DEMON_SCENARIOS.d1!.A.deckList);
    const run = newRun('mk', newMeta(), 'maskinpa');
    expect(run.deck.map(x => x.id).sort()).toEqual([...DEMON_SCENARIOS.d1!.A.deckList!].sort());
  });

  it('ses 4 améliorations et ses 3 étendards lui sont propres', () => {
    const mine = upgradesFor('maskinpa').map(u => u.id);
    expect(mine).toEqual(expect.arrayContaining(['demonologie', 'expiation', 'soif_pacte', 'moisson_ames']));
    expect(upgradesFor('sultan').map(u => u.id)).not.toContain('demonologie');
    const run = newRun('mk2', newMeta(), 'maskinpa');
    const all = etendardChoices({ ...run, etendards: [] }, 99);
    expect(all).toEqual(expect.arrayContaining(['pacte_origines', 'autel', 'fureur']));
    expect(etendardChoices({ ...newRun('au'), etendards: [] }, 99)).not.toContain('autel');
  });
});

describe('Maskin-Pa : améliorations', () => {
  it('Démonologie ancestrale : +10 % ATK et END par niveau aux Démons à sacrifice, pas aux autres', () => {
    const b = CARDS[SAC_DEMON]!;
    const d = variantDef({ uid: 1, id: SAC_DEMON, mods: {} }, { demonologie: 3 });
    expect(d.atk).toBe((b.atk ?? 0) + Math.round((b.atk ?? 0) * 0.3));
    expect(d.end).toBe((b.end ?? 0) + Math.round((b.end ?? 0) * 0.3));
    expect(variantDef({ uid: 2, id: 'cultiste', mods: {} }, { demonologie: 3 }).atk).toBe(CARDS.cultiste!.atk);
  });

  it('Expiation : chaque sacrifice retire min(niveau, niveau d’Expiation) à la lassitude de fin, avant les 75 %', () => {
    const run: RunState = { ...newRun('exp', newMeta(), 'maskinpa'), lassitude: 0, upg: { expiation: 2 } };
    run.current = COMBAT;
    registerRun(run);
    const g = createGame(fight(run, run.current!, 1).setup);
    g.players.A.points = 40;
    g.players.A.sacLog = [1, 2, 4]; // 1 + 2 + 2 = 5
    g.over = { winner: 'A', reason: 'test' };
    const next = afterFight(run, g);
    expect(next.lassitude).toBe(keptLassitude(0, 35));
    const sans = afterFight({ ...run, upg: {} }, g);
    expect(sans.lassitude).toBe(keptLassitude(0, 40));
  });

  it('Soif du pacte : tous les N points de lassitude venus des cartes, pioche 1 et +1 ressource', () => {
    const s = game();
    s.players.A.cardLassDraw = 4;
    const hand = s.players.A.hand.length, res = s.players.A.resource;
    const ctx = new Ctx(s);
    ctx.gainLassitude('A', 3, 'pacte_sang');
    expect(s.players.A.hand.length).toBe(hand);
    ctx.gainLassitude('A', 2, 'pacte_sang'); // 5 ≥ 4 : une fois, reste 1
    expect(s.players.A.hand.length).toBe(hand + 1);
    expect(s.players.A.resource).toBe(res + 1);
    ctx.gainLassitude('A', 5, 'destroyed'); // la lassitude des pertes ne compte pas
    expect(s.players.A.hand.length).toBe(hand + 1);
  });

  it('Moisson des âmes : tous les N niveaux sacrifiés, +1 ressource et un régiment adverse perd 2 Moral', () => {
    let s = game();
    s.players.A.sacHarvest = 2;
    place(s, 'A', 'avant', 0, 'pousse_abime', { niveau: 2 });
    const foe = place(s, 'B', 'avant', 0, 'lancier_emp');
    const mor = foe.currentMor;
    s = act(s, { type: 'play', handUid: give(s, 'A', 'offrande_desert', { levelFree: true }), target: slot('A', 'avant', 0) }).state;
    expect(unitAt(s, 'B', 'avant', 0)!.currentMor).toBe(mor - 2);
    expect(s.players.A.resource).toBe(10 - 1 + 1);
    expect(s.players.A.sacLog).toEqual([2]);
  });
});

describe('Maskin-Pa : étendards', () => {
  it('Pacte des origines : un Pacte de sang de plus en main de départ, le deck ne change pas', () => {
    const run: RunState = { ...newRun('po', newMeta(), 'maskinpa'), etendards: ['pacte_origines'] };
    run.current = COMBAT;
    registerRun(run);
    const setup = fight(run, run.current!, 3).setup;
    expect(setup.scenario?.startHand?.A).toContain('pacte_sang');
    const g = createGame(setup);
    expect(g.players.A.hand.filter(h => h.cardId === 'pacte_sang' && h.generated).length).toBe(1);
  });

  it('Autel des offrandes : chaque sacrifice crée une carte à Offrande en main', () => {
    let s = game();
    s.players.A.sacOffrande = true;
    place(s, 'A', 'avant', 0, 'recrue_imp');
    const before = s.players.A.hand.length;
    s = act(s, { type: 'play', handUid: give(s, 'A', SAC_DEMON, { levelFree: true }), target: slot('A', 'avant', 0) }).state;
    expect(unitAt(s, 'A', 'avant', 0)!.cardId).toBe(SAC_DEMON);
    expect(s.players.A.hand.length).toBe(before + 1); // le Démon joué est sorti, l'Offrande est entrée
    expect(OFFRANDE_CARDS).toContain(s.players.A.hand.at(-1)!.cardId);
  });

  it('Bannière de la fureur : +10 ATK par perte de Moral, cumulable, jusqu’à la fin du tour', () => {
    const s = game();
    s.players.A.moralLossAtk = 10;
    const u = place(s, 'A', 'avant', 0, 'lancier_emp', { currentMor: 6 });
    const ctx = new Ctx(s);
    ctx.loseMoral(u, 1);
    ctx.loseMoral(u, 2);
    expect(u.tempAtk).toBe(20);
    const foe = place(s, 'B', 'avant', 0, 'lancier_emp', { currentMor: 6 });
    ctx.loseMoral(foe, 1);
    expect(foe.tempAtk).toBe(0);
  });
});

describe('Maskin-Pa : partie complète', () => {
  it('l’ordinateur joue un combat de l’acte 1 avec tout débloqué, sans erreur', () => {
    const run: RunState = { ...newRun('mk-sim', newMeta(), 'maskinpa'), etendards: ['pacte_origines', 'autel', 'fureur'],
      upg: { demonologie: 5, expiation: 3, soif_pacte: 3, moisson_ames: 3 } };
    run.current = COMBAT;
    registerRun(run);
    let turns = 0;
    for (const seed of [5, 6, 7, 8]) {
      let s: GameState = createGame(fight(run, run.current!, seed).setup);
      for (let k = 0; k < 4000 && !s.over && s.turn <= 40; k++) {
        const r = applyAction(s, chooseAction(s));
        expect(r.ok).toBe(true);
        if (!r.ok) break;
        s = r.state;
      }
      turns += s.turn;
      if (s.over) afterFight(run, s);
    }
    expect(turns).toBeGreaterThan(8);
  }, 60000);
});
