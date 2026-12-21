export type Kind = 'scenes' | 'performers';
export type Tier = { id: string; name: string; color: string; low: number };
export type TierLabel = Pick<Tier, 'name' | 'color'>;
export type Move = { item: string; tier: string | null; anchor?: string; after?: boolean };
export type Rows = Record<string, string[]>;
export const label = (kind: Kind) => (kind === 'scenes' ? 'Scene' : 'Performer');

export const uid = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(4)))
    .map((n) => n.toString(16))
    .join('');
export const errorText = (e: any) => e?.message || 'Operation failed';
export const score = (n: number) => (n / 10).toFixed(1);

export const titleOf = (r: any, id: string) =>
  r?.missing ? 'Removed from Stash' : r?.title || r?.name || '#' + id;
export const imageOf = (r: any) => r?.paths?.screenshot || r?.image_path;
