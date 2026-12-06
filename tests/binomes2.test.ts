// Binômes, décembre 2026 (Nathan) : Chasseresse damnée revue ; nouveaux binômes à venir.
import { describe, expect, it } from 'vitest';
import { Ctx } from '../src/engine/ctx';
import { blankGame, place } from './helpers';

describe('Chasseresse damnée (06/12/2026)', () => {
  it('chaque Proie détruite recule ta défaite par lassitude de 2 points, sans toucher ta lassitude', () => {
    const s = blankGame({ moralCheck: false, noRegimentDefeatFromTurn: { A: 999, B: 999 } });
    place(s, 'A', 'arriere', 0, 'chasseresse_damnee');
    const prey = place(s, 'B', 'avant', 1, 'recrue_imp');
    prey.prey = 'A';
    s.players.A.points = 10;
    const limit = s.config.defeatLassitude.A;
    const ctx = new Ctx(s);
    ctx.destroy(prey, 'combat');
    expect(s.config.defeatLassitude.A).toBe(limit + 2);
    expect(s.players.A.points).toBe(10);
  });
});
