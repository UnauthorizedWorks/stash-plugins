import type { studioTree } from './studios';

// Shared view model. IDs are opaque and always resolved by the owning plugin.
type FilterType =
  | 'number'
  | 'duration'
  | 'date'
  | 'text'
  | 'search'
  | 'entity'
  | 'choice'
  | 'flag'
  | 'locked';
export type FilterField = {
  key: string;
  label: string;
  type: FilterType;
  options?: Record<string, string>;
  nullable?: boolean;
  noExclude?: boolean;
  max?: number;
  min?: number;
};
export type FilterItem = { id: string; name: string };
export type FilterRule = {
  field: string;
  op: string;
  value?: any;
  value2?: number | string;
  exclude?: FilterItem[];
};
export type FilterSource = {
  fields: FilterField[];
  noun: string;
  scope?: { kind: string; name: string; descendants?: boolean };
  suggest: (rules: FilterRule[]) => string;
  expandStudio?: (rule: FilterRule, tree: ReturnType<typeof studioTree>) => FilterRule;
  genders: string[];
  preview: (rules: FilterRule[], signal: AbortSignal) => Promise<number>;
  lookup: (
    key: string,
    q: string,
    hidden: string[],
    page: number,
    signal: AbortSignal,
    cache: Map<string, any>,
  ) => Promise<{ items: any[]; more: boolean; tree?: ReturnType<typeof studioTree> }>;
  limit?: number;
  revision?: string;
};
