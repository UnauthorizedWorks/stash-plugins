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
type FilterField = {
  key: string;
  label: string;
  type: FilterType;
  options?: Record<string, string>;
  nullable?: boolean;
  noExclude?: boolean;
  max?: number;
  min?: number;
};
type FilterItem = { id: string; name: string };
type FilterRule = {
  field: string;
  op: string;
  value?: any;
  value2?: number | string;
  exclude?: FilterItem[];
};
type FilterSource = {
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
const filterOps: Record<string, string> = {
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
const filterEntityKeys = ['performer', 'studio', 'tag'];
function filterEntities(paired = false): FilterField[] {
  return [
    { key: 'performer', label: paired ? 'Appears with' : 'Performers', type: 'entity', noExclude: paired },
    { key: 'studio', label: 'Studios', type: 'entity' },
    { key: 'tag', label: 'Tags', type: 'entity' },
  ];
}
const releaseField: FilterField = { key: 'date', label: 'Release date', type: 'date', nullable: true };
const titleField: FilterField = { key: 'title', label: 'Title', type: 'text', nullable: true };
const durationField: FilterField = { key: 'duration', label: 'Duration', type: 'duration', nullable: true };
const nativeField: FilterField = { key: 'native', label: 'Stash criteria', type: 'locked' };
function fieldOps(field: FilterField): string[] {
  const values = {
    locked: ['locked'],
    search: ['INCLUDES'],
    flag: ['EQUALS'],
    choice: ['choose'],
    entity: field.key === 'studio' ? ['any'] : ['any', 'all'],
    text: ['INCLUDES', 'EXCLUDES', 'EQUALS', 'NOT_EQUALS'],
  }[field.type] || ['EQUALS', 'NOT_EQUALS', 'GREATER_THAN', 'LESS_THAN', 'BETWEEN'];
  return field.nullable ? [...values, 'IS_NULL', 'NOT_NULL'] : values;
}
function opLabel(field: FilterField, op: string) {
  if (field.type === 'date' && op === 'GREATER_THAN') return 'is after';
  if (field.type === 'date' && op === 'LESS_THAN') return 'is before';
  return filterOps[op];
}
function emptyRule(field: FilterField): FilterRule {
  const op = fieldOps(field)[0];
  const value = field.type === 'flag' ? true : ['entity', 'choice'].includes(field.type) ? [] : '';
  return { field: field.key, op, value };
}
const presenceOp = (op: string) => op === 'IS_NULL' || op === 'NOT_NULL';
function filterTime(seconds: number) {
  const unit = (n: number) => String(n).padStart(2, '0');
  return (
    (seconds >= 3600
      ? Math.floor(seconds / 3600) + ':' + unit(Math.floor(seconds / 60) % 60)
      : String(Math.floor(seconds / 60))) +
    ':' +
    unit(seconds % 60)
  );
}
function filterSeconds(input: string) {
  if (!/^\d+(:[0-5]\d){0,2}$/.test(input)) return NaN;
  return input.split(':').reduce((n, x) => 60 * n + Number(x), 0);
}
// Leave partially typed inputs alone while editing. Only complete rules may reach a query.
function cleanRule(field: FilterField, r: FilterRule): FilterRule | null {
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
function ruleText(field: FilterField, r: FilterRule): string {
  const label = field.label;
  if (presenceOp(r.op)) return label + ' ' + filterOps[r.op];
  if (field.type === 'locked') {
    const keys = (group: any): string[] =>
      Object.keys(group).map((k) => {
        if (['AND', 'OR', 'NOT'].includes(k) && group[k] && typeof group[k] === 'object')
          return k + ' (' + keys(group[k]).join(', ') + ')';
        return k.replaceAll('_', ' ');
      });
    return 'Stash search (' + keys(r.value).join(', ') + ')';
  }
  if (field.type === 'choice') return r.value.map((x: string) => field.options![x]).join(' or ');
  if (field.type === 'flag') return r.value ? label : 'Not a favorite';
  if (field.type === 'entity') {
    const included = r.value.map((x: FilterItem) => x.name).join(r.op === 'all' ? ' and ' : ' or ');
    const excluded = (r.exclude || []).map((x) => x.name).join(' or ');
    if (!included) return 'Without ' + excluded;
    const prefix = field.noExclude ? 'Appears with ' : '';
    return prefix + included + (excluded ? ', excluding ' + excluded : '');
  }
  if (field.type === 'search') return 'Matching “' + r.value + '”';
  const format = (v: any) => (field.type === 'duration' ? filterTime(v) : v);
  if (r.op === 'BETWEEN') return label + ' ' + format(r.value) + ' – ' + format(r.value2);
  const symbol = {
    EQUALS: '=',
    NOT_EQUALS: '≠',
    GREATER_THAN: '>',
    LESS_THAN: '<',
    INCLUDES: 'contains',
    EXCLUDES: 'excludes',
  }[r.op];
  return label + ' ' + symbol + ' ' + format(r.value);
}
function ruleSummary(fields: FilterField[], rules: FilterRule[]) {
  return rules.map((r) => ruleText(fields.find((f) => f.key === r.field) || nativeField, r)).join(', ');
}
function titleConditions(fields: FilterField[], rules: FilterRule[]) {
  return rules
    .map((rule) => {
      const f = fields.find((x) => x.key === rule.field)!;
      const value = ruleText(f, rule);
      if (f.type === 'choice') return f.label.toLowerCase() + ' is ' + value.toLowerCase();
      if (f.type === 'flag') return rule.value ? 'favorite is set' : 'favorite is unset';
      if (rule.op === 'BETWEEN')
        return (
          f.label.toLowerCase() +
          ' is between ' +
          [rule.value, rule.value2]
            .map((n) => (f.type === 'duration' ? filterTime(Number(n)) : n))
            .join(' and ')
        );
      return value.replace(/^([A-Z])(?=[a-z])/, (c) => c.toLowerCase());
    })
    .join(' and ');
}
function filterIdentity(rules: FilterRule[]) {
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
function shortViewName(s: string) {
  return s.length > 120
    ? s
        .slice(0, 119)
        .replace(/[\uD800-\uDBFF]$/, '')
        .trimEnd() + '…'
    : s;
}
function changeSelection(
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
