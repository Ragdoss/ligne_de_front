// Filtre de faction de la collection et des ateliers de deck (06/12/2026, Nathan) : un binôme apparaît sous ses deux factions,
// après les cartes propres à la faction choisie.
import { describe, expect, it } from 'vitest';
import { CARDS } from '../src/data/cards';
import { filterCards, NO_FILTER } from '../src/ui/Collection';

const all = () => 3;
const bi = (id: string) => ((CARDS[id]!.factions as string[] | undefined) ?? []).length > 1;

describe('Filtre de faction : les binômes sous leurs deux factions', () => {
  it('Fauconnier de la Marche (Empire et Elfes) est visible sous Empire et sous Elfes, pas sous Démons', () => {
    expect(filterCards({ ...NO_FILTER, faction: 'empire' }, all)).toContain('fauconnier_marche');
    expect(filterCards({ ...NO_FILTER, faction: 'elfe' }, all)).toContain('fauconnier_marche');
    expect(filterCards({ ...NO_FILTER, faction: 'demons' }, all)).not.toContain('fauconnier_marche');
  });

  it('les cartes de la faction passent avant ses binômes', () => {
    for (const fa of ['empire', 'elfe', 'demons', 'nomades']) {
      const ids = filterCards({ ...NO_FILTER, faction: fa }, all);
      const firstBi = ids.findIndex(bi);
      expect(firstBi).toBeGreaterThan(0);
      expect(ids.slice(firstBi).every(bi)).toBe(true);
    }
  });
});
