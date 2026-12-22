import { filterOps, filterTime, nativeField, presenceOp } from './rules';
import { type FilterField, type FilterItem, type FilterRule } from './types';

export function ruleText(field: FilterField, r: FilterRule): string {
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
  if (field.type === 'flag')
    return r.value ? label : field.key === 'organized' ? 'Unorganized' : 'Not a favorite';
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

export function ruleSummary(fields: FilterField[], rules: FilterRule[]) {
  return rules.map((r) => ruleText(fields.find((f) => f.key === r.field) || nativeField, r)).join(', ');
}

export function titleConditions(fields: FilterField[], rules: FilterRule[]) {
  return rules
    .map((rule) => {
      const f = fields.find((x) => x.key === rule.field)!;
      const value = ruleText(f, rule);
      if (f.type === 'choice') return f.label.toLowerCase() + ' is ' + value.toLowerCase();
      if (f.type === 'flag') return f.label.toLowerCase() + (rule.value ? ' is set' : ' is unset');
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
