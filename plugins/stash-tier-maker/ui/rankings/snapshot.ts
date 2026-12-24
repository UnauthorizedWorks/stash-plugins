import type { Kind } from '../model';
import { matchFilters } from '../views/matching';

// Columns supplied by rank_snapshot.py have the same ordering as context.ids.
// Each predicate only handles semantics that are exact for the supplied data.
export type Facts = Record<string, (number | string | null)[]>;
type Test = (index: number) => boolean;

function predicate(field: string, rule: any, column: Facts[string]): Test | undefined {
  const { modifier, value } = rule;
  if (field === 'gender') {
    if (modifier === 'IS_NULL') return (i) => column[i] === null;
    if (modifier === 'INCLUDES') return (i) => rule.value_list.includes(column[i]);
  }
  if (['filter_favorites', 'favorite', 'organized'].includes(field)) return (i) => !!column[i] === rule;
  if (field === 'scene_count' || field === 'child_count') {
    if (modifier === 'EQUALS') return (i) => column[i] === value;
    if (modifier === 'NOT_EQUALS') return (i) => column[i] !== value;
    if (modifier === 'LESS_THAN') return (i) => column[i] < value;
    if (modifier === 'GREATER_THAN') return (i) => column[i] > value;
    if (modifier === 'BETWEEN') return (i) => column[i] >= value && column[i] <= rule.value2;
  }
  if (field === 'rating100') {
    if (modifier === 'IS_NULL') return (i) => column[i] === null;
    if (modifier === 'NOT_NULL') return (i) => column[i] !== null;
  }
  if ((field === 'play_count' || field === 'o_counter') && value === 0) {
    if (modifier === 'GREATER_THAN') return (i) => !!column[i];
    if (modifier === 'EQUALS') return (i) => !column[i];
  }
  if (['studios', 'parents', 'tags', 'performers'].includes(field)) {
    const wanted = new Set<string>(value.map(String));
    const excluded = new Set<string>((rule.excludes || []).map(String));
    return (i) => {
      const ids = column[i] == null ? [] : String(column[i]).split(',');
      if (ids.some((id) => excluded.has(id))) return false;
      if (modifier === 'INCLUDES_ALL') return [...wanted].every((id) => ids.includes(id));
      const any = ids.some((id) => wanted.has(id));
      return modifier === 'EXCLUDES' ? !any : any;
    };
  }
}

// null means a definite non-member. undefined delegates to the existing Stash
// matcher, including full-text, native compound filters and numeric ranges.
export function snapshotRank(
  kind: Kind,
  filters: any,
  facts: Facts,
  target: number,
  size: number,
  positions?: number[],
) {
  const branches: Test[][] = [];
  let complete = !filters.q;
  for (const where of matchFilters(kind, filters)) {
    const tests: Test[] = [];
    for (const [field, rule] of Object.entries(where)) {
      const column = facts[field];
      const test = column && predicate(field, rule, column);
      if (test) tests.push(test);
      else complete = false;
    }
    branches.push(tests);
  }
  // Eliminate irrelevant lists before scanning any other placement.
  const member = (i: number) => branches.some((tests) => tests.every((test) => test(i)));
  if (!member(target)) return null;
  if (!complete) return undefined;
  let rank = 1,
    population = 0;
  for (let i = 0; i < size; i++) {
    if (!member(i)) continue;
    population++;
    if (i < target) rank++;
    if (i !== target) positions?.push(i);
  }
  return { rank, population };
}
