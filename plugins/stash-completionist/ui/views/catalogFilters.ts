import {
  durationField,
  filterEntities,
  filterEntityKeys,
  filterIdentity,
  releaseField,
  searchStudios,
  shortViewName,
  studioTree,
  titleConditions,
  titleField,
  type FilterField,
  type FilterItem,
  type FilterRule,
  type FilterSource,
} from '@shared/filters';
import { rpc } from '../api';
import { completionCount, countClass } from '../scenes/CompletionBar';
import { emptyFilters, selectedStatuses } from './filters';

const optionalCatalogFields: FilterField[] = [
  durationField,
  { key: 'code', label: 'Code', type: 'text', nullable: true },
  { key: 'details', label: 'Details', type: 'text', nullable: true },
];
export const catalogFields = [titleField, ...filterEntities(), releaseField, ...optionalCatalogFields];
export function catalogRules(f: any, names: Map<string, string>): FilterRule[] {
  const rules: FilterRule[] = [];
  for (const field of filterEntityKeys) {
    const entries = (key: string) => {
      const ids: string[] = f[key] || [];
      return ids.map((id) => ({ id, name: names.get(field + ':' + id) || id }));
    };
    const value = entries(field),
      exclude = entries(field + '_exclude');
    if (value.length || exclude.length)
      rules.push({ field, op: f[field + '_mode'] || 'any', value, exclude });
  }
  if (f.search) rules.push({ field: 'title', op: 'INCLUDES', value: f.search });
  return [...rules, ...(f.rules || [])];
}

export function catalogFilters(rules: FilterRule[], previous: any, original: FilterRule[]) {
  // Start fresh so removing the last rule also clears any legacy search or exclusion.
  const next: any = { ...emptyFilters(), statuses: selectedStatuses(previous), rules: [] };
  for (const r of rules) {
    if (filterEntityKeys.includes(r.field)) {
      next[r.field] = r.value.map((x: FilterItem) => x.id);
      if (r.exclude?.length) next[r.field + '_exclude'] = r.exclude.map((x) => x.id);
      if (r.field === 'studio') {
        // Preserve the implicit subtree on an untouched legacy studio rule.
        const old = original.find((x) => x.field === 'studio');
        if (old && filterIdentity([old]) === filterIdentity([r])) {
          next.studio = previous.studio;
          next.studio_exclude = previous.studio_exclude;
          next.studio_descendants = previous.studio_descendants !== false;
        } else next.studio_descendants = false;
      } else next[r.field + '_mode'] = r.op;
    } else if (r.field === 'title' && r.op === 'INCLUDES') next.search = r.value;
    else next.rules.push(r);
  }
  return next;
}

export function filterSignature(f: any) {
  const subtree = f.studio?.length || f.studio_exclude?.length ? f.studio_descendants !== false : false;
  return JSON.stringify([
    filterIdentity(catalogRules(f, new Map())),
    subtree,
    [...selectedStatuses(f)].sort(),
    ...(f.releases ? [f.releases] : []),
  ]);
}

function catalogTitle(tracker: any, rules: FilterRule[]) {
  const parts = ['All', tracker.name, 'scenes'];
  for (const [field, phrase] of [
    ['performer', 'with'],
    ['studio', 'from'],
    ['tag', 'tagged'],
  ]) {
    const rule = rules.find((r) => r.field === field);
    if (!rule) continue;
    if (rule.value.length) {
      parts.push(phrase);
      if (rule.value.length > 1 && rule.op === 'any') parts.push('any of');
      parts.push(rule.value.map((x: FilterItem) => x.name).join(', '));
    }
    if (rule.exclude?.length) parts.push('except', rule.exclude.map((x) => x.name).join(' or '));
  }
  const other = rules.filter((r) => !filterEntityKeys.includes(r.field));
  const title = other.find((r) => r.field === 'title' && r.op === 'INCLUDES');
  if (title) parts.push('matching “' + title.value + '”');
  const conditions = other.filter((r) => r !== title);
  if (conditions.length) parts.push('where', titleConditions(catalogFields, conditions));
  return shortViewName(parts.join(' '));
}

// Share one read per tracker and picker across searches, pages and dialogs.
// Discard the whole map on a catalog/review revision. An older response can
// only populate its own obsolete map, never the refreshed one.
function pickerRows(cache: Map<string, Promise<any[]>>, tracker: string, kind: string) {
  const key = tracker + ':' + kind;
  let request = cache.get(key);
  if (!request) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    request = rpc('facets', { tracker, kind }, controller.signal)
      .catch((err) => {
        cache.delete(key);
        if (controller.signal.aborted) throw new Error('The picker timed out.');
        throw err;
      })
      .finally(() => clearTimeout(timeout));
    cache.set(key, request);
  }
  return request;
}

export function catalogSource(
  tracker: any,
  fields: string[],
  cache: Map<string, Promise<any[]>>,
  genders: string[],
  filters: any,
  original: FilterRule[],
  revision: string,
): FilterSource {
  const metadata = optionalCatalogFields.filter(
    (f) => fields.includes(f.key) || original.some((r) => r.field === f.key),
  );
  return {
    fields: [titleField, ...filterEntities(), releaseField, ...metadata],
    noun: 'scene',
    scope: tracker && { kind: tracker.kind, name: tracker.name, descendants: !!tracker.descendants },
    suggest: (rules) => catalogTitle(tracker, rules),
    limit: 100,
    revision: tracker?.id + '/' + revision,
    genders,
    expandStudio(rule, tree) {
      const current = original.find((r) => r.field === 'studio');
      if (
        !current ||
        filters.studio_descendants === false ||
        filterIdentity([current]) !== filterIdentity([rule])
      )
        return rule;
      const expand = (items: FilterItem[] = []) => {
        const expanded = new Map<string, FilterItem>();
        for (const item of items)
          for (const id of tree.branch(item.id)) {
            expanded.set(id, { id, name: tree.byId.get(id)?.name || item.name });
          }
        return [...expanded.values()];
      };
      return { ...rule, value: expand(rule.value), exclude: expand(rule.exclude) };
    },
    async preview(rules, signal) {
      const response = await rpc(
        'match_count',
        { tracker: tracker.id, filters: catalogFilters(rules, filters, original) },
        signal,
      );
      return response.count;
    },
    async lookup(kind, q, hidden, page, signal) {
      const rows = await pickerRows(cache, tracker.id, kind);
      if (signal?.aborted) throw signal.reason;
      const tree = kind === 'studio' ? studioTree(rows) : undefined;
      const term = q.toLocaleLowerCase();
      const matches = tree
        ? searchStudios(tree.rows, q)
        : rows.filter(
            (row) =>
              (kind !== 'performer' ||
                (!(tracker.kind === 'performer' && row.id === tracker.remote_id) &&
                  !hidden.includes(row.gender || 'UNKNOWN'))) &&
              row.name.toLocaleLowerCase().includes(term),
          );
      const end = page * 80;
      return {
        tree,
        more: end < matches.length,
        items: matches.slice(end - 80, end).map((row) => ({
          ...row,
          total: row.total ?? row.n,
          detail: completionCount(row),
          detailClass: countClass(row),
        })),
      };
    },
  };
}
