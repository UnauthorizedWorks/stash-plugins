import { type FilterField, type FilterItem, type FilterRule } from './types';

export const filterOps: Record<string, string> = {
  EQUALS: 'is',
  NOT_EQUALS: 'is not',
  GREATER_THAN: 'is greater than',
  LESS_THAN: 'is less than',
  BETWEEN: 'is between',
  INCLUDES: 'includes',
  EXCLUDES: 'excludes',
  IS_NULL: 'is empty',
  NOT_NULL: 'is set',
  any: 'any of',
  all: 'all of',
  choose: 'is one of',
  locked: 'from Stash',
};
export const filterEntityKeys = ['performer', 'studio', 'tag'];
export function filterEntities(paired = false): FilterField[] {
  return [
    { key: 'performer', label: paired ? 'Appears with' : 'Performers', type: 'entity', noExclude: paired },
    { key: 'studio', label: 'Studios', type: 'entity' },
    { key: 'tag', label: 'Tags', type: 'entity' },
  ];
}

export const releaseField: FilterField = { key: 'date', label: 'Release date', type: 'date', nullable: true };
export const titleField: FilterField = { key: 'title', label: 'Title', type: 'text', nullable: true };
export const durationField: FilterField = {
  key: 'duration',
  label: 'Duration',
  type: 'duration',
  nullable: true,
};
export const nativeField: FilterField = { key: 'native', label: 'Stash criteria', type: 'locked' };
export function fieldOps(field: FilterField): string[] {
  const ops: Partial<Record<FilterField['type'], string[]>> = {
    locked: ['locked'],
    search: ['INCLUDES'],
    flag: ['EQUALS'],
    choice: ['choose'],
    entity: field.key === 'studio' ? ['any'] : ['any', 'all'],
    text: ['INCLUDES', 'EXCLUDES', 'EQUALS', 'NOT_EQUALS'],
  };
  const values = ops[field.type] || ['EQUALS', 'NOT_EQUALS', 'GREATER_THAN', 'LESS_THAN', 'BETWEEN'];
  return field.nullable ? [...values, 'IS_NULL', 'NOT_NULL'] : values;
}

export function opLabel(field: FilterField, op: string) {
  if (field.type === 'date' && op === 'GREATER_THAN') return 'is after';
  if (field.type === 'date' && op === 'LESS_THAN') return 'is before';
  return filterOps[op];
}

export function emptyRule(field: FilterField): FilterRule {
  const op = fieldOps(field)[0];
  const value: boolean | string | FilterItem[] =
    field.type === 'flag' ? true : ['entity', 'choice'].includes(field.type) ? [] : '';
  return { field: field.key, op, value };
}

export const presenceOp = (op: string) => op === 'IS_NULL' || op === 'NOT_NULL';
export function filterTime(seconds: number) {
  const unit = (n: number) => String(n).padStart(2, '0');
  return (
    (seconds >= 3600
      ? Math.floor(seconds / 3600) + ':' + unit(Math.floor(seconds / 60) % 60)
      : String(Math.floor(seconds / 60))) +
    ':' +
    unit(seconds % 60)
  );
}

export function filterSeconds(input: string) {
  if (!/^\d+(:[0-5]\d){0,2}$/.test(input)) return NaN;
  return input.split(':').reduce((n, x) => 60 * n + Number(x), 0);
}

// Leave partially typed inputs alone while editing. Only complete rules may reach a query.
export function cleanRule(field: FilterField, r: FilterRule): FilterRule | null {
  if (!fieldOps(field).includes(r.op)) return null;
  if (presenceOp(r.op)) return { field: r.field, op: r.op };
  if (field.type === 'entity') {
    const exclude = r.exclude || [];
    return (r.value.length || exclude.length) && (!field.noExclude || !exclude.length) ? r : null;
  }
  if (field.type === 'choice')
    return Array.isArray(r.value) && r.value.length && r.value.every((v) => Object.hasOwn(field.options!, v))
      ? r
      : null;
  if (field.type === 'flag') return typeof r.value === 'boolean' ? r : null;
  if (field.type === 'locked') return r;
  const row: FilterRule = { field: r.field, op: r.op };
  for (const k of (r.op === 'BETWEEN' ? ['value', 'value2'] : ['value']) as ('value' | 'value2')[]) {
    let v = r[k];
    if (field.type === 'duration' && typeof v === 'string') v = filterSeconds(v);
    if (field.type === 'number' && typeof v === 'string' && /^\d+$/.test(v)) v = Number(v);
    if (field.type === 'number' || field.type === 'duration') {
      if (!Number.isInteger(v) || v < (field.min ?? 0) || v > (field.max ?? 2147483647)) return null;
    } else {
      if (typeof v !== 'string' || !v.trim() || v.length > 300) return null;
      if (
        field.type === 'date' &&
        (!/^\d{4}-\d\d-\d\d$/.test(v) ||
          !Number.isFinite(Date.parse(v)) ||
          new Date(v).toISOString().slice(0, 10) !== v)
      )
        return null;
    }
    row[k] = v;
  }
  return row.value2 !== undefined && row.value > row.value2 ? null : row;
}

export function filterIdentity(rules: FilterRule[]) {
  return JSON.stringify(
    rules
      .map((r) => {
        const ids = (list: FilterItem[] = []) => list.map((x) => String(x.id)).sort();
        if (filterEntityKeys.includes(r.field))
          return [r.field, r.value.length > 1 ? r.op : 'any', ids(r.value), ids(r.exclude)];
        return [r.field, r.op, Array.isArray(r.value) ? [...r.value].sort() : r.value, r.value2];
      })
      .sort((a, b) => a[0].localeCompare(b[0])),
  );
}

export function shortViewName(s: string) {
  return s.length > 120
    ? s
        .slice(0, 119)
        .replace(/[\uD800-\uDBFF]$/, '')
        .trimEnd() + '…'
    : s;
}

export function changeSelection(
  rule: FilterRule,
  entries: FilterItem[],
  side: 'value' | 'exclude' | 'remove',
): FilterRule {
  const ids = new Set(entries.map((row) => row.id));
  const next = { ...rule };
  for (const key of ['value', 'exclude'] as const) {
    const list = (rule[key] || []).filter((x: any) => !ids.has(x.id));
    if (side === key) list.push(...entries.map(({ id, name }) => ({ id, name })));
    next[key] = list;
  }
  return next;
}
