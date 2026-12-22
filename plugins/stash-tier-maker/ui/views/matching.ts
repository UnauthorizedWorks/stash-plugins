import { filterEntityKeys } from '@shared/filters';
import { label, type Kind } from '../model';
import { graphValue } from './boardFilters';
import { gql } from '@shared/requests';

export function criteria(f: any, kind?: Kind) {
  const quick: any = {};
  if (f.rating) quick.rating100 = { modifier: f.rating === 'yes' ? 'NOT_NULL' : 'IS_NULL', value: 0 };
  for (const [key, field] of [
    ['played', 'play_count'],
    ['o', 'o_counter'],
  ]) {
    if (f[key]) quick[field] = { modifier: f[key] === 'yes' ? 'GREATER_THAN' : 'EQUALS', value: 0 };
  }
  for (const rule of f.rules || []) quick[rule.field] = graphValue(rule);
  for (const field of filterEntityKeys) {
    const key = field + 's',
      value = (f[key] || []).map((x: any) => x.id);
    const excludes = (f[field + '_exclude'] || []).map((x: any) => x.id);
    if (!value.length && !excludes.length) continue;
    const all = field !== 'studio' && f[field + '_mode'] === 'all';
    quick[kind === 'studios' && field === 'studio' ? 'parents' : key] = value.length
      ? { modifier: all ? 'INCLUDES_ALL' : 'INCLUDES', value, ...(excludes.length ? { excludes } : {}) }
      : { modifier: 'EXCLUDES', value: excludes };
  }
  return f.base && Object.keys(f.base).length ? { ...quick, AND: f.base } : quick;
}

export function matchFilters(kind: Kind, f: any) {
  const where = criteria(f, kind);
  if (kind !== 'performers' || !f.genders?.length) return [where];
  const values = f.genders.filter((g: string) => g !== 'UNSET');
  const filters = [];
  if (values.length) filters.push({ ...where, gender: { modifier: 'INCLUDES', value_list: values } });
  // Null is not a GenderEnum. A separate, disjoint query keeps imported AND/OR groups intact.
  if (f.genders.includes('UNSET')) filters.push({ ...where, gender: { modifier: 'IS_NULL' } });
  return filters;
}

export function candidateOrders(kind: Kind) {
  if (kind === 'studios')
    return [
      ['', 'Random'],
      ['name', 'Name'],
      ['scenes_count', 'Scene count'],
      ['performer_count', 'Performer count'],
      ['child_count', 'Sub-studio count'],
      ['o_counter', 'O-count'],
      ['rating', 'Stash rating'],
      ['created_at', 'Date added'],
    ];
  return [
    ['', 'Random'],
    ['o_counter', 'O-count'],
    ['play_count', 'Play count'],
    ['play_duration', 'Play time'],
    ...(kind === 'performers'
      ? [
          ['scenes_count', 'Scene count'],
          ['name', 'Name'],
        ]
      : [
          ['title', 'Title'],
          ['date', 'Release date'],
          ['last_played_at', 'Last played'],
        ]),
    ['rating', 'Stash rating'],
    ['created_at', 'Date added'],
  ];
}

export async function matching(kind: Kind, f: any, signal?: AbortSignal, order = '') {
  const ids = new Set<string>(),
    type = label(kind);
  const sort = order.replace(/^-/, '');
  if (!candidateOrders(kind).some(([key]) => key === sort)) throw Error('Unknown candidate order.');
  const direction = order.startsWith('-') ? 'DESC' : 'ASC';
  const branches = matchFilters(kind, f);
  // Stash 0.32 sorts scenes by play_duration, but has no corresponding performer
  // sort. Request just the durations with each performer and rank across all pages.
  const playTimes = kind === 'performers' && sort === 'play_duration' ? new Map<string, number>() : null;
  // A pair of independently sorted queries would put every unset performer last.
  // In that case stream one sorted ID list and check the extra gender field locally.
  const genders = order && !playTimes && branches.length > 1 ? new Set(f.genders) : null;
  const fields = playTimes ? 'id scenes{play_duration}' : genders ? 'id gender' : 'id';
  // Bound the response size even on large libraries. Only play time expands linked scenes.
  const per_page = playTimes ? 1000 : fields === 'id' ? 20000 : 10000;
  const query = `query($f:FindFilterType!,$where:${type}FilterType!){
    find${type}s(filter:$f,${type.toLowerCase()}_filter:$where){count ${kind}{${fields}}}}`;
  for (const where of genders ? [criteria(f)] : branches) {
    for (let page = 1, read = 0; ; page++) {
      const response = await gql(
        query,
        { f: { q: f.q || '', sort: playTimes ? 'id' : sort || 'id', direction, page, per_page }, where },
        signal,
      );
      const result = response['find' + type + 's'];
      for (const entry of result[kind]) {
        if (genders && !genders.has(entry.gender || 'UNSET')) continue;
        if (playTimes) {
          let seconds = 0;
          for (const scene of entry.scenes) seconds += scene.play_duration ?? 0;
          playTimes.set(entry.id, seconds);
        } else ids.add(entry.id);
      }
      read += result[kind].length;
      if (!result[kind].length || read >= result.count) break;
    }
  }
  if (playTimes) {
    const sign = direction === 'DESC' ? -1 : 1;
    const ranked = [...playTimes.keys()].sort((a, b) => sign * (playTimes.get(a)! - playTimes.get(b)!));
    for (const id of ranked) ids.add(id);
  }
  return { ids, playTimes };
}
