/** Illustrations des menus du roguelite : src/ui/assets/rl/<kind>/<id>.webp (repli sur l'affichage texte si absente). */
const ART = import.meta.glob('./assets/rl/*/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
export type RlKind = 'champions' | 'upgrades' | 'etendards';
export const rlArt = (kind: RlKind, id: string): string | undefined => ART[`./assets/rl/${kind}/${id}.webp`];
export function RlImg({ kind, id, className }: { kind: RlKind; id: string; className?: string }) {
  const src = rlArt(kind, id);
  return src ? <img className={`rl-art ${className ?? ''}`} src={src} alt="" loading="lazy" /> : null;
}
