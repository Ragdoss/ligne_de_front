// Roguelite, 06/12/2026 (Claude, retouchés par Nathan) : le Geôlier et le Percepteur (acte 2), la Famine (acte 3).
import { describe, expect, it } from 'vitest';
import { chooseAction } from '../src/ai/heuristic';
import { CARDS } from '../src/data/cards';
import { registerTitanCards } from '../src/data/titans';
import { resolveCombat } from '../src/engine/combat';
import { Ctx } from '../src/engine/ctx';
import { applyAction, createGame } from '../src/engine/game';
import { startTurn } from '../src/engine/turn';
import type { GameState, ScenarioRuntime } from '../src/engine/types';
import { ACT2_DECKS } from '../src/roguelite/act2decks';
import { ACT3_DECKS } from '../src/roguelite/act3decks';
import { afterFight, fight, miniBossFor, newRun, registerRun, variantId, type NodeOption, type RunState } from '../src/roguelite/run';
import { blankGame, place } from './helpers';

registerTitanCards();
const rules = (extra: Partial<ScenarioRuntime>): ScenarioRuntime => ({ events: [], fired: [], convoyHold: 0, ...extra });
const GEOLIER = { geolier: { victim: 'A' as const, pid: 'B' as const, token: 'captif_geolier' } };
const game = () => blankGame({ moralCheck: false, noRegimentDefeatFromTurn: { A: 999, B: 999 } });

describe('Mini-boss : le Geôlier', () => {
  it('un régiment détruit devient un captif : son END, Moral = niveau, jeton, pas dans la défausse', () => {
    const s = game();
    s.scenario = rules(GEOLIER);
    const u = place(s, 'A', 'avant', 2, 'lancier_emp');
    new Ctx(s).destroy(u, 'end');
    const c = s.players.B.board.avant[2]!;
    expect(c.cardId).toBe('captif_geolier');
    expect(c.captiveOf).toBe('lancier_emp');
    expect(c.captive).toBe('A');
    expect(c.maxEnd).toBe(CARDS.lancier_emp!.end);
    expect(c.currentMor).toBe(CARDS.lancier_emp!.niveau);
    expect(c.isToken).toBe(true);
    expect(s.players.A.discard).not.toContain('lancier_emp');
  });

  it('les Minions sont capturés ; ni les jetons, ni les sacrifiés ; sans case libre, la carte part en défausse', () => {
    const s = game();
    s.scenario = rules(GEOLIER);
    const ctx = new Ctx(s);
    ctx.destroy(place(s, 'A', 'avant', 0, 'recrue_imp', { keywords: ['Minions'] }), 'end');
    expect(s.players.B.board.avant[0]?.captiveOf).toBe('recrue_imp');
    ctx.destroy(place(s, 'A', 'avant', 1, 'recrue_imp', { isToken: true }), 'end');
    expect(s.players.B.board.avant[1]).toBeNull();
    const sac = place(s, 'A', 'avant', 3, 'recrue_imp');
    ctx.emit({ type: 'sacrificed', player: 'A', uid: sac.uid, cardId: sac.cardId, forCard: 'test' });
    ctx.destroy(sac, 'effect');
    expect(s.players.B.board.avant[3]).toBeNull();
    for (const zone of ['avant', 'arriere'] as const) s.players.B.board[zone].forEach((x, i) => { if (!x) place(s, 'B', zone, i, 'recrue_imp'); });
    ctx.destroy(place(s, 'A', 'avant', 4, 'lancier_emp'), 'end');
    expect(s.players.A.discard).toContain('lancier_emp');
  });

  it('un captif détruit revient dans la main, sans lassitude pour le Geôlier', () => {
    const s = game();
    s.scenario = rules(GEOLIER);
    const ctx = new Ctx(s);
    ctx.destroy(place(s, 'A', 'avant', 1, 'lancier_emp'), 'end');
    const c = s.players.B.board.avant[1]!;
    const lass = s.players.B.points;
    ctx.destroy(c, 'end');
    expect(s.players.A.hand.map(h => h.cardId)).toContain('lancier_emp');
    expect(s.players.B.points).toBe(lass);
    expect(s.players.B.discard).not.toContain('captif_geolier');
  });

  it('un captif n’attaque pas et ne compte ni dans le Moral total ni comme régiment', () => {
    const s = blankGame({ moralCheck: true, noRegimentDefeatFromTurn: { A: 999, B: 1 } });
    s.scenario = rules(GEOLIER);
    const ctx = new Ctx(s);
    ctx.destroy(place(s, 'A', 'avant', 1, 'recrue_imp'), 'end');
    const foe = place(s, 'A', 'avant', 1, 'recrue_imp');
    const before = foe.currentEnd;
    resolveCombat(ctx, 'B');
    expect(foe.currentEnd).toBe(before);
    // B n'a plus que son captif : fin de son tour → défaite « plus de régiments ».
    s.active = 'B';
    const r = applyAction(s, { type: 'endTurn' });
    expect(r.ok && r.state.over?.winner).toBe('A');
  });

  it('après la victoire, les régiments encore captifs quittent le deck de la run', () => {
    const base = newRun('geo');
    const run: RunState = { ...base, act: 2, node: 4, current: { kind: 'miniboss', boss: 'geolier', deck: `a2:${ACT2_DECKS[0]!.key}` } };
    registerRun(run);
    const victim = run.deck[0]!;
    const g = createGame(fight(run, run.current!, 1).setup);
    const u = place(g, 'A', 'avant', 0, variantId(victim));
    for (const zone of ['avant', 'arriere'] as const) g.players.B.board[zone] = g.players.B.board[zone].map(() => null);
    new Ctx(g).destroy(u, 'end');
    expect(g.players.B.board.avant[0]?.captiveOf).toBe(variantId(victim));
    g.over = { winner: 'A', reason: 'test' };
    const next = afterFight(run, g);
    expect(next.deck.some(c => c.uid === victim.uid)).toBe(false);
    expect(next.deck.length).toBe(run.deck.length - 1);
  });
});

describe('Mini-boss : le Percepteur', () => {
  const PERC = { percepteur: { victim: 'A' as const, pid: 'B' as const, wagon: 'chariot_tribut', tax: 1 }, convoy: { cardId: 'chariot_tribut', pid: 'B' as const, firstTurn: 2, every: 2 } };
  it('tant que le chariot roule, tu perds 1 ressource au début de ton tour', () => {
    const s = game();
    s.scenario = rules(PERC);
    place(s, 'B', 'arriere', 0, 'chariot_tribut');
    s.players.A.resource = 0;
    startTurn(new Ctx(s), 'A');
    expect(s.players.A.resource).toBe(s.players.A.level - 1);
  });

  it('le chariot qui sort ne termine pas la partie ; le tribut est marqué', () => {
    const s = game();
    s.scenario = rules(PERC);
    const last = s.players.B.board.arriere.length - 1;
    place(s, 'B', 'arriere', last, 'chariot_tribut');
    s.turn = 2;
    startTurn(new Ctx(s), 'B');
    expect(s.over).toBeNull();
    expect((s.scenario as ScenarioRuntime).tributeEscaped).toBe(true);
    expect(s.players.B.board.arriere.some(u => u?.cardId === 'chariot_tribut')).toBe(false);
  });

  it('tribut parti : tous les Leaders et les 3 cartes les plus chères coûtent 1 de plus pour la run', () => {
    const run: RunState = { ...newRun('perc'), act: 2, node: 4, current: { kind: 'miniboss', boss: 'percepteur', deck: `a2:${ACT2_DECKS[0]!.key}` } };
    registerRun(run);
    const g = createGame(fight(run, run.current!, 1).setup);
    expect(g.players.B.board.arriere[0]?.cardId).toBe('chariot_tribut');
    (g.scenario as ScenarioRuntime).tributeEscaped = true;
    g.over = { winner: 'A', reason: 'test' };
    const next = afterFight(run, g);
    const cursed = next.deck.filter(c => c.curse?.cout === 1);
    const leaders = run.deck.filter(c => CARDS[c.id]!.cardType === 'Leader').length;
    expect(cursed.length).toBe(leaders + 3);
    expect(cursed.filter(c => CARDS[c.id]!.cardType !== 'Leader')).toHaveLength(3);
  });
});

describe('Mini-boss : la Famine', () => {
  it('au début de son tour : 2 cartes défaussées, les régiments la nourrissent et restent affaiblis', () => {
    const s = game();
    s.scenario = rules({ famine: { victim: 'A', pid: 'B', titan: 'titan_famine', mill: 2 } });
    const t = place(s, 'B', 'arriere', 1, 'titan_famine');
    s.players.A.deck = ['recrue_imp', 'capitaine_garde', ...s.players.A.deck.slice(2)];
    const deck = s.players.A.deck.length;
    startTurn(new Ctx(s), 'B');
    expect(s.players.A.deck.length).toBe(deck - 2);
    expect(t.baseAtk).toBe(10 + 5);
    expect(t.maxEnd).toBe(60 + 10);
    expect(s.runMods?.recrue_imp).toEqual({ end: -5, mor: -1 });
    expect(s.runMods?.capitaine_garde).toBeUndefined();
  });
});

describe('Tirage et parties des nouveaux mini-boss', () => {
  it('acte 2 : Convergence, Geôlier ou Percepteur ; acte 3 : Reflet ou Famine', () => {
    const seen2 = new Set(Array.from({ length: 30 }, (_, k) => (miniBossFor({ ...newRun(`m${k}`), act: 2 }) as { boss: string }).boss));
    expect([...seen2].sort()).toEqual(['convergence', 'geolier', 'percepteur']);
    const seen3 = new Set(Array.from({ length: 30 }, (_, k) => (miniBossFor({ ...newRun(`m${k}`), act: 3 }) as { boss: string }).boss));
    expect([...seen3].sort()).toEqual(['famine', 'reflet']);
  });

  it('l’ordinateur joue les trois combats jusqu’au bout sans erreur', () => {
    const fights: [number, NodeOption][] = [
      [2, { kind: 'miniboss', boss: 'geolier', deck: `a2:${ACT2_DECKS[0]!.key}` }],
      [2, { kind: 'miniboss', boss: 'percepteur', deck: `a2:${ACT2_DECKS[1]!.key}` }],
      [3, { kind: 'miniboss', boss: 'famine', deck: `a3:${ACT3_DECKS[0]!.key}` }],
    ];
    for (const [actN, o] of fights) {
      const run = { ...newRun('sim'), act: actN, lassitude: actN === 2 ? 8 : 16 };
      registerRun(run);
      let s: GameState = createGame(fight(run, o, 7).setup);
      for (let k = 0; k < 4000 && !s.over && s.turn <= 40; k++) {
        const r = applyAction(s, chooseAction(s));
        expect(r.ok).toBe(true);
        if (!r.ok) break;
        s = r.state;
      }
      expect(s.turn).toBeGreaterThan(2);
    }
  }, 120000);
});
