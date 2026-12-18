function boardFields(kind: Kind): FilterField[] {
  const fields: FilterField[] = [
    { key: 'q', label: 'Search', type: 'search' },
    ...filterEntities(kind === 'performers'),
    { key: 'rating100', label: 'Rating', type: 'number', min: 1, max: 100, nullable: true },
    { key: 'play_count', label: 'Play count', type: 'number' },
    { key: 'o_counter', label: 'O count', type: 'number' },
  ];
  if (kind === 'scenes')
    fields.push(
      titleField,
      releaseField,
      durationField,
      {
        key: 'orientation',
        label: 'Orientation',
        type: 'choice',
        options: { LANDSCAPE: 'Landscape', PORTRAIT: 'Portrait', SQUARE: 'Square' },
      },
      { key: 'play_duration', label: 'Play duration', type: 'duration' },
      { key: 'performer_count', label: 'Performer count', type: 'number' },
    );
  else
    fields.push(
      { key: 'name', label: 'Name', type: 'text' },
      { key: 'gender', label: 'Gender', type: 'choice', options: genderLabels },
      { key: 'filter_favorites', label: 'Favorite', type: 'flag' },
      { key: 'age', label: 'Age', type: 'number', nullable: true },
      { key: 'scene_count', label: 'Scene count', type: 'number' },
    );
  return fields;
}
function graphValue(r: FilterRule) {
  if (r.field === 'filter_favorites') return r.value;
  if (r.field === 'orientation') return { value: r.value };
  // Stash requires a value even for presence checks.
  const blank = ['title', 'name', 'date'].includes(r.field) ? '' : 0;
  return {
    modifier: r.op,
    value: presenceOp(r.op) ? blank : r.value,
    ...(r.op === 'BETWEEN' ? { value2: r.value2 } : {}),
  };
}

function nativeRule(field: FilterField, raw: any, names: Map<string, string>): FilterRule | null {
  const key = field.key;
  if (field.type === 'flag') return typeof raw === 'boolean' ? { field: key, op: 'EQUALS', value: raw } : null;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const op = raw.modifier;
  if (field.type === 'entity') {
    if (
      !['INCLUDES', 'INCLUDES_ALL', 'EXCLUDES'].includes(op) ||
      raw.depth ||
      (key === 'studio' && op === 'INCLUDES_ALL') ||
      !Array.isArray(raw.value) ||
      (raw.excludes != null && !Array.isArray(raw.excludes)) ||
      (op === 'EXCLUDES' && raw.excludes?.length)
    )
      return null;
    const items = (ids: any[]) => ids.map((id) => ({ id: String(id), name: names.get(key + ':' + id) || '#' + id }));
    const value = op === 'EXCLUDES' ? [] : raw.value,
      exclude = op === 'EXCLUDES' ? raw.value : raw.excludes || [];
    if ([...value, ...exclude].some((id) => !/^\d+$/.test(id)) || value.some((id) => exclude.includes(id)))
      return null;
    return cleanRule(field, {
      field: key,
      op: op === 'INCLUDES_ALL' ? 'all' : 'any',
      value: items(value),
      exclude: items(exclude),
    });
  }
  if (key === 'gender') {
    const f = editableGenderFilters({ base: { gender: raw } });
    return f.genders ? cleanRule(field, { field: key, op: 'choose', value: f.genders }) : null;
  }
  if (key === 'orientation') return cleanRule(field, { field: key, op: 'choose', value: raw.value });
  return cleanRule(field, { field: key, op, value: raw.value, value2: raw.value2 });
}
// Only lift simple conjunctive criteria. A nested group must remain a single predicate.
function boardRules(kind: Kind, filters: any, names = new Map<string, string>()): FilterRule[] {
  const rules: FilterRule[] = [...(filters.rules || [])];
  if (filters.q) rules.push({ field: 'q', op: 'INCLUDES', value: filters.q });
  if (filters.rating) rules.push({ field: 'rating100', op: filters.rating === 'yes' ? 'NOT_NULL' : 'IS_NULL' });
  if (filters.played)
    rules.push({ field: 'play_count', op: filters.played === 'yes' ? 'GREATER_THAN' : 'EQUALS', value: 0 });
  if (filters.o) rules.push({ field: 'o_counter', op: filters.o === 'yes' ? 'GREATER_THAN' : 'EQUALS', value: 0 });
  if (kind === 'performers' && filters.genders?.length)
    rules.push({ field: 'gender', op: 'choose', value: filters.genders });
  for (const field of filterEntityKeys) {
    const value = filters[field + 's'] || [],
      exclude = filters[field + '_exclude'] || [];
    if (value.length || exclude.length) rules.push({ field, op: filters[field + '_mode'] || 'any', value, exclude });
  }
  const base = { ...filters.base };
  if (!base.AND && !base.OR && !base.NOT)
    for (const field of boardFields(kind)) {
      const key = field.type === 'entity' ? field.key + 's' : field.key;
      if (key === 'q' || !Object.hasOwn(base, key) || rules.some((r) => r.field === field.key)) continue;
      const converted = nativeRule(field, base[key], names);
      if (converted) {
        rules.push(converted);
        delete base[key];
      }
    }
  if (Object.keys(base).length) rules.push({ field: 'native', op: 'locked', value: base });
  return rules;
}
function boardFilters(rules: FilterRule[]) {
  const f: any = {};
  for (const r of rules) {
    if (r.field === 'native') f.base = r.value;
    else if (r.field === 'q') f.q = r.value;
    else if (r.field === 'gender') f.genders = Object.keys(genderLabels).filter((g) => r.value.includes(g));
    else if (filterEntityKeys.includes(r.field)) {
      if (r.value.length) f[r.field + 's'] = r.value;
      if (r.exclude?.length) f[r.field + '_exclude'] = r.exclude;
      if (r.op === 'all') f[r.field + '_mode'] = 'all';
    } else (f.rules ??= []).push(r);
  }
  return f;
}
function validBoardRules(kind: Kind, f: any) {
  if (f.rules !== undefined && !Array.isArray(f.rules)) return false;
  const fields = boardFields(kind);
  const seen = new Set([f.o && 'o_counter', f.played && 'play_count', f.rating && 'rating100']);
  for (const r of f.rules || []) {
    const spec = fields.find((x) => x.key === r?.field);
    if (
      !spec ||
      seen.has(r.field) ||
      ['q', 'gender'].includes(r.field) ||
      spec.type === 'entity' ||
      !cleanRule(spec, r) ||
      (['number', 'duration'].includes(spec.type) &&
        !presenceOp(r.op) &&
        (!Number.isInteger(r.value) || (r.op === 'BETWEEN' && !Number.isInteger(r.value2))))
    )
      return false;
    seen.add(r.field);
  }
  return filterEntityKeys.every((k) => {
    const exclude = f[k + '_exclude'];
    if (exclude === undefined) return true;
    if (!Array.isArray(exclude) || (kind === 'performers' && k === 'performer' && exclude.length)) return false;
    const positive = new Set((f[k + 's'] || []).map((v: any) => String(v.id)));
    return exclude.every(
      (x) => x && typeof x.name === 'string' && /^\d+$/.test(x.id) && !positive.has(String(x.id)),
    );
  });
}

async function boardCount(kind: Kind, f: any, signal: AbortSignal) {
  const type = label(kind);
  const query =
    'query($f:FindFilterType!,$where:' +
    type +
    'FilterType!){find' +
    type +
    's(filter:$f,' +
    type.toLowerCase() +
    '_filter:$where){count}}';
  const counts = await Promise.all(
    matchFilters(kind, f).map(
      async (where) =>
        (await gql(query, { f: { q: f.q || '', per_page: 1 }, where }, signal))['find' + type + 's'].count,
    ),
  );
  return counts.reduce((sum, n) => sum + n, 0);
}

function boardSource(kind: Kind): FilterSource {
  return {
    fields: boardFields(kind),
    noun: kind.slice(0, -1),
    genders: pickerGenders,
    suggest: (rules) => suggestedTitle(kind, boardFilters(rules)),
    preview: (rules, signal) => boardCount(kind, boardFilters(rules), signal),
    async lookup(key, q, hidden, page, signal, cache) {
      if (key !== 'studio') {
        const data = await pickerPage(key, kind, q, hidden, page, signal);
        return { items: data.items, more: page * pickerPageSize < data.count };
      }
      const result = cache.get('studios') || (await loadStudios([], signal));
      cache.set('studios', result);
      const { tree, totals } = result;
      const matches = searchStudios(tree.rows, q),
        end = page * pickerPageSize;
      const items = matches.slice(end - pickerPageSize, end);
      const ids = items.map((x) => x.id).filter((id) => !totals.has(id));
      if (ids.length)
        try {
          const rows = await records(
            'studios',
            ids,
            'id total:' + (kind === 'scenes' ? 'scene_count' : 'performer_count'),
            signal,
          );
          for (const row of rows) totals.set(row.id, row.total);
        } catch (e) {
          if (signal.aborted) throw e;
        }
      return { tree, items: items.map((x) => ({ ...x, total: totals.get(x.id) })), more: end < matches.length };
    },
  };
}

function useNativeLabels(base: any) {
  const [names, setNames] = useState(new Map());
  useEffect(() => {
    if (!base || base.AND || base.OR || base.NOT) return;
    const controller = new AbortController();
    for (const field of filterEntityKeys) {
      const key = field + 's',
        raw = base[key];
      if (!Array.isArray(raw?.value)) continue;
      const ids = [...raw.value, ...(Array.isArray(raw.excludes) ? raw.excludes : [])].map(String);
      if (!ids.length) continue;
      records(key as any, ids, 'id name', controller.signal)
        .then((rows) => {
          if (!controller.signal.aborted)
            setNames((prev: Map<string, string>) => {
              const next = new Map(prev);
              for (const row of rows) next.set(field + ':' + row.id, row.name);
              return next;
            });
        })
        .catch(() => {}); // Deleted entities stay removable by ID.
    }
    return () => controller.abort();
  }, [base]);
  return names;
}
