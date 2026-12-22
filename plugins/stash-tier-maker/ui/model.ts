export const kinds = ['scenes', 'performers', 'studios'] as const;
export type Kind = (typeof kinds)[number];
export const isKind = (value: string): value is Kind => kinds.some((kind) => kind === value);
const labels = { scenes: 'Scene', performers: 'Performer', studios: 'Studio' };
export type Tier = { id: string; name: string; color: string; low: number };
export type TierLabel = Pick<Tier, 'name' | 'color'>;
export type Move = { item: string; tier: string | null; anchor?: string; after?: boolean };
export type Rows = Record<string, string[]>;
export const label = (kind: Kind) => labels[kind];

export const uid = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(4)))
    .map((n) => n.toString(16))
    .join('');
export const errorText = (e: any) => e?.message || 'Operation failed';
export const score = (n: number) => (n / 10).toFixed(1);

export const titleOf = (r: any, id: string) =>
  r?.missing ? 'Removed from Stash' : r?.title || r?.name || '#' + id;
export function imageOf(r: any) {
  if (r?.paths?.screenshot) return r.paths.screenshot;
  // Stash returns the same generic logo for every studio without artwork.
  if (r?.image_path && /\/studio\/\d+\/image\?.*\bdefault=true\b/.test(r.image_path)) return;
  return r?.image_path;
}
