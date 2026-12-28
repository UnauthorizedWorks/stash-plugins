import type { Kind, TierLabel } from '../model';

export type Layout = {
  style: 'stacked' | 'flag' | 'split';
  position: 'tl' | 'tr' | 'bl' | 'br';
  tier: boolean;
  rating: boolean;
  rank: boolean;
  spacing: number;
  size: number;
  text: number;
  angle: number;
  tilt: number;
  opacity: number;
};

export const defaults: Layout = {
  style: 'stacked',
  position: 'tl',
  tier: true,
  rating: true,
  rank: false,
  spacing: 0,
  size: 100,
  text: 100,
  angle: 35,
  tilt: 0,
  opacity: 100,
};

export type Settings = {
  version: number;
  defaults: Partial<Layout>;
  overrides: Partial<Record<Kind, Partial<Layout>>>;
  labels: Record<Kind, Record<string, string>>;
};
export type Scope = Kind | 'defaults';
export type CardTier = TierLabel & { short?: string; rank?: number; appearance?: Layout };
export type Sample = { record: any; tier: string; rank: number };

export function layout(settings: Settings, scope: Scope): Layout {
  return { ...defaults, ...settings.defaults, ...(scope !== 'defaults' && settings.overrides[scope]) };
}

export function change(settings: Settings, scope: Scope, key?: keyof Layout, value?: Layout[keyof Layout]) {
  const values = scope === 'defaults' ? settings.defaults : settings.overrides[scope];
  const next = key ? { ...values, [key]: value } : {};
  if (key && value === undefined) delete next[key];
  return scope === 'defaults'
    ? { ...settings, defaults: next }
    : { ...settings, overrides: { ...settings.overrides, [scope]: next } };
}
