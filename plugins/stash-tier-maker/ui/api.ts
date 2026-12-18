type Kind = 'scenes' | 'performers';
type Tier = { id: string; name: string; color: string; low: number };
type Move = { item: string; tier: string | null; anchor?: string; after?: boolean };
type Rows = Record<string, string[]>;
const label = (kind: Kind) => (kind === 'scenes' ? 'Scene' : 'Performer');
const icon = (name: string, className?: string) => {
  const fa = api.libraries.FontAwesomeSolid?.['fa' + name];
  return fa ? h(api.libraries.ReactFontAwesome.FontAwesomeIcon, { icon: fa, className, 'aria-hidden': true }) : null;
};
function btn(
  title: string,
  onClick: () => void,
  glyph = '',
  style = '',
  disabled = false,
  compact: boolean | 'adaptive' = false,
  extra = {},
) {
  return h(
    'button',
    {
      type: 'button',
      onClick,
      disabled,
      title,
      'aria-label': title,
      className: 'tm-btn ' + style + (compact === true ? ' tm-icon' : ''),
      ...extra,
    },
    glyph && icon(glyph),
    compact === 'adaptive' ? h('span', { className: 'tm-btn-label' }, title) : !compact && title,
  );
}
const uid = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(4)))
    .map((n) => n.toString(16))
    .join('');
const errorText = (e: any) => e?.message || 'Operation failed';
const score = (n: number) => (n / 10).toFixed(1);
// GraphQL maps may arrive in a different key order after saving a view.
const filterKey = (f: any) =>
  JSON.stringify(f, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((key) => [key, v[key]]),
        )
      : v,
  );
function rating(high: number, low: number, index: number, count: number) {
  return count === 1
    ? Math.round((high + low) / 2)
    : Math.round((high * (count - 1) - index * (high - low)) / (count - 1));
}
const tierHigh = (tiers: Tier[], i: number) => i ? tiers[i - 1].low - 1 : 100;
function moveRows(source: Rows, m: Move) {
  const rows = { ...source };
  for (const tier in rows) {
    const index = rows[tier].indexOf(m.item);
    if (index < 0) continue;
    rows[tier] = rows[tier].slice();
    rows[tier].splice(index, 1);
    break;
  }
  if (m.tier) {
    const ids = rows[m.tier] === source[m.tier] ? rows[m.tier].slice() : rows[m.tier];
    const i = m.anchor ? ids.indexOf(m.anchor) : -1;
    ids.splice(i < 0 ? ids.length : i + Number(!!m.after), 0, m.item);
    rows[m.tier] = ids;
  }
  return rows;
}
async function rpc(args: any, signal?: AbortSignal) {
  const result = await operation(args, signal);
  if (!result) throw new Error('No response from Tier Maker.');
  return result;
}
const genderLabels: Record<string, string> = {
  FEMALE: 'Female',
  MALE: 'Male',
  NON_BINARY: 'Non-binary',
  INTERSEX: 'Intersex',
  TRANSGENDER_FEMALE: 'Transgender female',
  TRANSGENDER_MALE: 'Transgender male',
  UNSET: 'Not set',
};
// Expose simple imported Stash gender filters for editing. Leave compound searches intact.
function editableGenderFilters(filters: any) {
  const native = filters.base?.gender;
  if (!native || filters.genders || filters.base.OR || filters.base.NOT) return filters;
  let values: string[];
  if (native.modifier === 'IS_NULL') values = ['UNSET'];
  else if (['INCLUDES', 'EQUALS'].includes(native.modifier))
    values = native.value_list?.length ? native.value_list : [native.value];
  else return filters;
  if (!Array.isArray(values) || !values.length || !values.every((v: string) => typeof v === 'string' && Object.hasOwn(genderLabels, v))) return filters;
  const { gender, ...base } = filters.base;
  return { ...filters, base, genders: values };
}
function toggleGender(filters: any, value: string) {
  const { genders = [], ...rest } = filters;
  if (!value) return rest;
  // Keep the saved query signature independent of the order the buttons were clicked.
  const next = new Set(genders);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next.size ? { ...rest, genders: Object.keys(genderLabels).filter((g) => next.has(g)) } : rest;
}
function criteria(f: any) {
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
    const key=field+'s', value=(f[key]||[]).map((x:any)=>x.id);
    const excludes=(f[field+'_exclude']||[]).map((x:any)=>x.id);
    if (!value.length && !excludes.length) continue;
    const all=field!=='studio' && f[field+'_mode']==='all';
    quick[key] = value.length ? { modifier: all?'INCLUDES_ALL':'INCLUDES', value,
      ...(excludes.length?{excludes}:{}) } : { modifier:'EXCLUDES', value:excludes };
  }
  return f.base && Object.keys(f.base).length ? { ...quick, AND: f.base } : quick;
}
function matchFilters(kind: Kind, f: any) {
  const where = criteria(f);
  if (kind !== 'performers' || !f.genders?.length) return [where];
  const values = f.genders.filter((g: string) => g !== 'UNSET');
  const filters = [];
  if (values.length) filters.push({ ...where, gender: { modifier: 'INCLUDES', value_list: values } });
  // Null is not a GenderEnum. A separate, disjoint query keeps imported AND/OR groups intact.
  if (f.genders.includes('UNSET')) filters.push({ ...where, gender: { modifier: 'IS_NULL' } });
  return filters;
}
function candidateOrders(kind: Kind) {
  return [
    ['', 'Random'],
    ['o_counter', 'O-count'],
    ['play_count', 'Play count'],
    ['play_duration', 'Play time'],
    ...(kind === 'performers' ? [['scenes_count', 'Scene count'], ['name', 'Name']]
      : [['title', 'Title'], ['date', 'Release date'], ['last_played_at', 'Last played']]),
    ['rating', 'Stash rating'],
    ['created_at', 'Date added'],
  ];
}
async function matching(kind: Kind, f: any, signal?: AbortSignal, order = '') {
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
const sceneCard = sceneFields + ' created_at last_played_at';
const performerCard = `id name disambiguation image_path gender birthdate death_date favorite country rating100 created_at
  scene_count image_count gallery_count group_count o_counter tags{id name} urls stash_ids{endpoint stash_id}`;
async function records(kind: Kind | 'studios' | 'tags', ids: string[], fields: string, signal?: AbortSignal): Promise<any[]> {
  if (!ids.length) return [];
  const key = 'find' + kind[0].toUpperCase() + kind.slice(1);
  const query = 'query($ids:[ID!]!){' + key + '(ids:$ids){' + kind + '{' + fields + '}}}';
  try {
    return (await gql(query, { ids }, signal))[key][kind].filter(Boolean);
  } catch (e) {
    if (signal?.aborted || !/not found|no rows|missing|does not exist/i.test(errorText(e))) throw e;
    if (ids.length === 1) return [];
    const half = Math.floor(ids.length / 2);
    return [
      ...(await records(kind, ids.slice(0, half), fields, signal)),
      ...(await records(kind, ids.slice(half), fields, signal)),
    ];
  }
}
// Stash's performer play-count sort counts distinct play timestamps, including
// when two scenes share a timestamp. Cache only the resulting count.
function withPerformerPlays({ scenes, ...card }: any) {
  const plays = new Set<string>();
  for (const scene of scenes)
    for (const date of scene.play_history) plays.add(date);
  return { ...card, play_count: plays.size };
}
function useItems(kind: Kind, ids: string[], full: boolean, sortField = '', upcoming: string[] = []) {
  // Only request linked scenes for the displayed performers when their play counts are needed.
  const withPlays = kind === 'performers' && sortField === 'play_count';
  const map = useMemo(() => new Map<string, any>(), [kind, full, withPlays]),
    [version, rerender] = useState(0),
    [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  const [failedPreload, setFailedPreload] = useState('');
  const needed = ids.filter(id => !map.has(id));
  const preload = !needed.length;
  const batch = preload ? upcoming.filter(id => !map.has(id)) : needed.slice(0, 100);
  const key = batch.join(',');
  // Keep the request running if the same IDs become visible mid-preload.
  // After a failure only a foreground read of these IDs should retry.
  const blocked = preload && key === failedPreload;
  useEffect(() => {
    setError('');
    if (!key || blocked) return;
    const controller = new AbortController(), { signal } = controller;
    const fields = kind === 'scenes'
      ? full ? sceneCard : 'id title paths{screenshot}'
      : full ? performerCard + (withPlays ? ' scenes{play_history}' : '') : 'id name image_path';
    records(kind, batch, fields, signal).then(rows => {
      if (signal.aborted) return;
      for (const id of batch) map.set(id, { id, missing: true });
      for (const row of rows) {
        map.set(row.id, withPlays ? withPerformerPlays(row) : row);
        if (preload && imageOf(row)) {
          const image = new Image();
          image.fetchPriority = 'low';
          image.src = imageOf(row);
        }
      }
      const limit = Math.max(ids.length * 2, ids.length + upcoming.length, full ? 80 : 600);
      if (map.size > limit) {
        const wanted = new Set([...ids, ...upcoming]);
        for (const id of map.keys()) {
          if (!wanted.has(id)) map.delete(id);
          if (map.size <= limit) break;
        }
      }
      rerender((x: number) => x + 1);
    }).catch(e => {
      if (signal.aborted) return;
      if (preload) setFailedPreload(key);
      else setError(errorText(e));
    });
    return () => controller.abort();
  }, [key, blocked, failedPreload, attempt, map]);
  return { map, error, retry: () => retry(attempt + 1), version };
}
const titleOf = (r: any, id: string) => (r?.missing ? 'Removed from Stash' : r?.title || r?.name || '#' + id);
const imageOf = (r: any) => r?.paths?.screenshot || r?.image_path;
