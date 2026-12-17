function Modal({ title, close, children, locked, wide }: any) {
  useEffect(() => {
    const key = (e: any) => {
      if (e.key === 'Escape' && !locked) close();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [locked, close]);
  return h(
    'div',
    {
      className: 'tm-shade',
      onMouseDown: (e: any) => {
        if (e.target === e.currentTarget && !locked) close();
      },
    },
    h(
      'section',
      {
        role: 'dialog',
        'aria-modal': true,
        'aria-label': title,
        className: 'tm-modal' + (wide ? ' tm-wide' : ''),
      },
      h('header', null, h('h3', null, title), btn('Close', close, 'Times', '', locked, true)),
      children,
    ),
  );
}
const input = (value: string, change: (v: string) => void, props: any = {}) =>
  h('input', { className: 'form-control', value, onChange: (e: any) => change(e.target.value), ...props });
function select(value: string, options: any[], change: (v: string) => void, props: any = {}) {
  return h(
    'select',
    { className: 'form-control', value, onChange: (e: any) => change(e.target.value), ...props },
    ...options.map(([id, text]) => h('option', { key: id, value: id }, text)),
  );
}
const footer = (...children: any[]) => h('footer', null, ...children);
function Picker({ entity, values, onChange }: any) {
  const [q, setQ] = useState(''),
    [results, setResults] = useState([]),
    [error, setError] = useState('');
  useEffect(() => {
    if (!q.trim()) {
      setResults([]);
      return;
    }
    const c = new AbortController();
    const timer = setTimeout(async () => {
      const key = 'find' + entity + 's';
      try {
        const data = await gql(
          'query($q:String!){' + key + '(filter:{q:$q,per_page:12}){' + entity.toLowerCase() + 's{id name}}}',
          { q },
          c.signal,
        );
        setError('');
        setResults(data[key][entity.toLowerCase() + 's']);
      } catch (e) {
        if (!c.signal.aborted) setError(errorText(e));
      }
    }, 170);
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [q]);
  return h(
    'div',
    { className: 'tm-picker' },
    h(
      'label',
      null,
      entity + 's',
      input(q, setQ, { placeholder: 'Search ' + entity.toLowerCase() + 's…', type: 'search' }),
    ),
    error && h('p', null, error),
    q &&
      results.length > 0 &&
      h(
        'div',
        { className: 'tm-options' },
        ...results.map((r: any) =>
          btn(
            r.name,
            () => {
              onChange([...values.filter((v: any) => v.id !== r.id), r]);
              setQ('');
            },
            'Plus',
            '',
            false,
            false,
            { key: r.id },
          ),
        ),
      ),
    ...values.map((v: any) =>
      btn(
        v.name,
        () => onChange(values.filter((x: any) => x.id !== v.id)),
        'Times',
        'tm-chip',
        false,
        false,
        { key: v.id },
      ),
    ),
  );
}
function GenderFilter({ filters, onChange }: any) {
  const editable = editableGenderFilters(filters);
  const selected: string[] = editable.genders || [];
  return h(
    'div',
    { role: 'group', 'aria-label': 'Gender' },
    h('div', { className: 'tm-gender-label' }, 'Gender'),
    h(
      'div',
      { className: 'tm-genders' },
      ...Object.entries({ '': 'Any', ...genderLabels }).map(([value, name]) => {
        const active = value ? selected.includes(value) : !selected.length;
        return btn(
          name,
          () => onChange(toggleGender(editable, value)),
          '',
          active ? 'tm-active' : '',
          false,
          false,
          { key: value, 'aria-pressed': active },
        );
      }),
    ),
  );
}
const titleEntities = ['performers', 'studios', 'tags'] as const;
// Stash imports carry IDs. Resolve only the names used in the title, leaving the query intact.
function useImportedNames(base: any) {
  const [names, setNames] = useState({});
  useEffect(() => {
    if (!base || base.OR || base.NOT) return;
    const controller = new AbortController();
    for (const key of titleEntities) {
      const filter = base[key];
      if (!['INCLUDES', 'INCLUDES_ALL'].includes(filter?.modifier) || !Array.isArray(filter.value)) continue;
      const ids = filter.value.slice(0, 20).map(String);
      records(key, ids, 'id name', controller.signal)
        .then(rows => {
          if (!controller.signal.aborted && rows.length === ids.length)
            setNames((prev: any) => ({ ...prev, [key]: rows.map(r => r.name) }));
        })
        .catch(() => {}); // A missing label must not block editing or saving the search.
    }
    return () => controller.abort();
  }, [base]);
  return names;
}
function suggestedTitle(kind: Kind, filters: any, imported: any = {}) {
  const f = kind === 'performers' ? editableGenderFilters(filters) : filters;
  const alternatives = (names: string[]) =>
    new Intl.ListFormat('en', { type: 'disjunction' }).format(names);
  const adjectives = [];
  if (f.rating) adjectives.push(f.rating === 'yes' ? 'rated' : 'unrated');
  if (kind === 'scenes' && f.played) adjectives.push(f.played === 'yes' ? 'played' : 'unplayed');
  const genders = kind === 'performers' ? f.genders || [] : [];
  const listed = alternatives(genders.filter((g: string) => g !== 'UNSET')
    .map((g: string) => genderLabels[g].toLowerCase()));
  const missing = genders.includes('UNSET');
  const parts = ['All', adjectives.join(', '), !missing && listed, kind];
  if (missing) parts.push((listed ? 'listed as ' + listed + ' or ' : '') + 'with no recorded gender');
  const base = { ...f.base };
  const phrases = { performers: kind === 'scenes' ? 'with' : 'appearing with', studios: 'from', tags: 'tagged' };
  for (const key of titleEntities) {
    const names = [];
    if (f[key]?.length) names.push(alternatives(f[key].map((r: any) => r.name)));
    if (base[key] && imported[key]?.length) {
      const all = base[key].modifier === 'INCLUDES_ALL';
      names.push(all ? new Intl.ListFormat('en').format(imported[key]) : alternatives(imported[key]));
      if (!base[key].excludes?.length) delete base[key];
    }
    if (names.length) parts.push(phrases[key] + ' ' + names.join(' and '));
  }
  if (kind === 'performers' && f.played)
    parts.push(f.played === 'yes' ? 'with recorded plays' : 'without recorded plays');
  if (f.o) parts.push(f.o === 'yes' ? 'with an O-count of at least 1' : 'with an O-count of 0');
  if (Object.keys(base).length) parts.push('in the Stash search');
  if (f.q?.trim()) parts.push('matching “' + f.q.trim() + '”');
  const title = parts.filter(Boolean).join(' ').replace(/\s+/g, ' ');
  const chars = Array.from(title);
  return chars.length <= 120 ? title : chars.slice(0, 119).join('').trimEnd() + '…';
}
function ViewEditor({ kind, view, draft, folders, filters, save, close, manage, apply, locked }: any) {
  const [name, setName] = useState(draft?.name ?? view?.name ?? ''),
    [folder, setFolder] = useState(draft?.folder ?? view?.folder ?? ''),
    [f, set] = useState(filters);
  const suggestion = suggestedTitle(kind, f, useImportedNames(f.base));
  const custom = name.trim();
  const values = { name: custom || suggestion, folder, filters: f };
  const field = (k: string) => (v: any) => set({ ...f, [k]: v });
  return h(
    Modal,
    { title: (view ? 'Edit ' : 'New ') + label(kind).toLowerCase() + ' view', close, locked, wide: true },
    h(
      'div',
      { className: 'tm-view-fields' },
      h(
        'label',
        null,
        'Name',
        input(name, setName, {
          maxLength: 120,
          placeholder: suggestion,
          title: suggestion,
          'aria-describedby': 'tm-name-hint',
          onKeyDown: (e: any) => {
            if (!custom && e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
              e.preventDefault();
              setName(suggestion);
            }
          },
        }),
      ),
      h(
        'label',
        null,
        'Folder',
        select(
          folder,
          [['', 'No folder'], ...folders.filter((row: any) => row.kind === kind).map((row: any) => [row.id, row.name])],
          setFolder,
        ),
      ),
    ),
    h(
      'div',
      { className: 'tm-name-hint', id: 'tm-name-hint' },
      !custom && 'Leave blank to use the suggested name. Press Tab in the name field to edit it.',
      custom === suggestion && 'Clear the name to follow the filters again.',
      custom !== suggestion && (custom || suggestion.length > 60) &&
        h('button', { type: 'button', onClick: () => setName(suggestion) },
          icon('Pen'), ' Use ', suggestion),
    ),
    h('div', { className: 'tm-filter-head' }, h('strong', null, 'Filters'),
      btn('Clear filters', () => set({}), 'Eraser', '', locked)),
    h(
      'label',
      null,
      'Search',
      input(f.q || '', field('q'), { autoFocus: true, type: 'search', placeholder: 'Search ' + kind }),
    ),
    f.base &&
      Object.keys(f.base).length > 0 &&
      h(
        'div',
        { className: 'tm-base' },
        'Stash criteria · ' + Object.keys(f.base).join(', '),
        btn('Remove Stash criteria', () => set({ ...f, base: {} }), 'Times', '', false, true),
      ),
    h(
      'div',
      { className: 'tm-trio' },
      ...[
        ['played', 'Plays', 'Played', 'Unplayed'],
        ['rating', 'Rating', 'Rated', 'Unrated'],
        ['o', 'O-count', 'At least 1', 'Zero'],
      ].map(([k, title, yes, no]) =>
        h(
          'label',
          { key: k },
          title,
          select(
            f[k] || '',
            [
              ['', 'Any'],
              ['yes', yes],
              ['no', no],
            ],
            field(k),
          ),
        ),
      ),
    ),
    kind === 'performers' && h(GenderFilter, { filters: f, onChange: set }),
    h(
      'div',
      { className: 'tm-trio' },
      ...['Studio', 'Performer', 'Tag'].map((entity) => {
        const key = entity.toLowerCase() + 's';
        return h(Picker, { entity, key, values: f[key] || [], onChange: field(key) });
      }),
    ),
    footer(
      view && btn('Delete view', () => manage('deleteView', view), 'Trash', 'tm-danger', locked),
      h('span', { className: 'tm-space' }),
      btn('Show results', () => apply(f, { name, folder }), 'Filter', '', locked),
      view && btn('Save as copy', () => save(values), 'Copy', '', locked),
      btn('Save', () => save({ ...values, id: view?.id }), 'Check', 'tm-primary', locked),
    ),
  );
}
function addTier(tiers: Tier[], i: number) {
  const high = i ? tiers[i - 1].low - 1 : 100;
  const cur = tiers[i],
    low = Math.floor((high + cur.low + 1) / 2);
  return [
    ...tiers.slice(0, i),
    { name: cur.name + '+', color: cur.color, low, id: uid() },
    ...tiers.slice(i),
  ];
}
function Editor({ board, save, close }: any) {
  const [tiers, set] = useState(board.tiers),
    [dest, setDest] = useState({});
  const change = (i: number, fields: any) =>
    set(tiers.map((r: Tier, j: number) => (i === j ? { ...r, ...fields } : r)));
  const swap = (i: number, j: number) =>
    set(tiers.map((t: Tier, k: number) => ({ ...tiers[k === i ? j : k === j ? i : k], low: t.low })));
  const missing = board.tiers.filter(
    (t: Tier) => board.rows[t.id].length && !tiers.some((v: Tier) => t.id === v.id),
  );
  const valid =
    tiers.every(
      (t: Tier, i: number) =>
        t.name.trim() && Number.isInteger(t.low) && t.low >= 1 && t.low < (i ? tiers[i - 1].low : 101),
    ) && missing.every((t: Tier) => tiers.some((v: Tier) => v.id === dest[t.id]));
  function remove(i: number) {
    const copy = tiers.filter((_: Tier, k: number) => k !== i);
    if (i === tiers.length - 1) copy[i - 1] = { ...copy[i - 1], low: 1 };
    set(copy);
  }
  return h(
    Modal,
    { title: 'Edit tiers', close, wide: true },
    h(
      'p',
      null,
      'Add a tier above any row to split its range. Reordering keeps each card in its named tier. Saving clears move history.',
    ),
    ...tiers.map((t: Tier, i: number) => {
      const high = i ? tiers[i - 1].low - 1 : 100;
      return h(
        'div',
        { className: 'tm-edit-tier', key: t.id },
        input(t.color, (v) => change(i, { color: v }), { type: 'color', 'aria-label': 'Color ' + t.name }),
        input(t.name, (v) => change(i, { name: v }), {
          'aria-label': 'Tier name ' + (i + 1),
          maxLength: 120,
        }),
        input(String(t.low / 10), (v) => change(i, { low: Math.round(Number(v) * 10) }), {
          type: 'number',
          step: 0.1,
          min: 0.1,
          max: 10,
          disabled: i === tiers.length - 1,
          'aria-label': 'Minimum ' + t.name,
        }),
        h('span', null, '– ' + score(high)),
        btn('Add above ' + t.name, () => set(addTier(tiers, i)), 'Plus', '', high <= t.low, true),
        btn('Move ' + t.name + ' up', () => swap(i, i - 1), 'ChevronUp', '', !i, true),
        btn(
          'Move ' + t.name + ' down',
          () => swap(i, i + 1),
          'ChevronDown',
          '',
          i === tiers.length - 1,
          true,
        ),
        btn('Remove ' + t.name, () => remove(i), 'Trash', 'tm-danger', tiers.length === 1, true),
      );
    }),
    ...missing.map((t: Tier) =>
      h(
        'label',
        { key: t.id },
        'Move ' + board.rows[t.id].length + ' cards from ' + t.name + ' to',
        select(dest[t.id] || '', [['', 'Choose a tier'], ...tiers.map((v: Tier) => [v.id, v.name])], (v) =>
          setDest({ ...dest, [t.id]: v }),
        ),
      ),
    ),
    !valid && h('p', { role: 'alert' }, 'Check tier names, descending cutoffs and destinations.'),
    footer(
      btn('Cancel', close),
      btn('Save tiers', () => save({ tiers, destinations: dest }), 'Check', 'tm-primary', !valid),
    ),
  );
}

function proposals(board: any, eligible: Set<string>, scope: string) {
  const out: any[] = [];
  eachRating(board, (id, tier, value) => {
    if (scope === 'all' || eligible.has(id)) out.push({ id, tier: tier.name, value });
  });
  return out;
}
async function preview(kind: Kind, proposed: any[], signal: AbortSignal) {
  const changes = [];
  let missing = 0;
  for (let i = 0; i < proposed.length; i += 200) {
    const chunk = proposed.slice(i, i + 200);
    const data = await records(
      kind,
      chunk.map((p) => p.id),
      'id rating100 ' + (kind === 'scenes' ? 'title' : 'name'),
      signal,
    );
    const map = new Map(data.map((r) => [r.id, r]));
    for (const entry of chunk) {
      const r = map.get(entry.id);
      if (!r) {
        missing++;
        continue;
      }
      if (r.rating100 !== entry.value) changes.push({ ...entry, old: r.rating100, title: titleOf(r, r.id) });
    }
  }
  return { changes, missing };
}
type RatingChange = { id: string; old: number | null; value: number; title: string };
const WRITE_BATCH = 20;

async function ratingSnapshot(kind: Kind, entries: RatingChange[]) {
  const rows = await records(kind, entries.map((entry) => entry.id), 'id rating100');
  return new Map<string, number | null>(rows.map((row) => [row.id, row.rating100]));
}

async function submitRatings(kind: Kind, entries: RatingChange[]) {
  if (kind === 'scenes') {
    const input = entries.map(({ id, value }) => ({ id, rating100: value }));
    await gql('mutation($input:[SceneUpdateInput!]!){scenesUpdate(input:$input){id}}', { input });
    return;
  }
  // Stash accepts one score per bulk performer update. Group ties and send
  // distinct scores as separate fields in the same mutation.
  const groups = new Map<number, string[]>();
  for (const { id, value } of entries) {
    if (!groups.has(value)) groups.set(value, []);
    groups.get(value)!.push(id);
  }
  const variables: Record<string, any> = {};
  const declarations: string[] = [], fields: string[] = [];
  for (const [rating100, ids] of groups) {
    const key = 'g' + fields.length;
    variables[key] = { ids, rating100 };
    declarations.push('$' + key + ':BulkPerformerUpdateInput!');
    fields.push(key + ':bulkPerformerUpdate(input:$' + key + '){id}');
  }
  await gql('mutation(' + declarations.join(',') + '){' + fields.join(' ') + '}', variables);
}

async function writeRatings(kind: Kind, board: any, changes: RatingChange[], progress: any, cancel: any) {
  const counts = { saved: 0, conflicts: 0, failed: 0, unchanged: 0, stopped: 0 };
  const problems: string[] = [];
  for (let i = 0; i < changes.length; i += WRITE_BATCH) {
    if (cancel.current) break;
    const group = changes.slice(i, i + WRITE_BATCH);
    let before;
    try {
      if ((await rpc({ op: 'revision', kind })).rev !== board.rev) {
        problems.push('The board changed. Reload it before applying more ratings.');
        break;
      }
      if (cancel.current) break;
      before = await ratingSnapshot(kind, group);
    } catch (e) {
      problems.push('Stopped before writing the next batch. ' + errorText(e));
      break;
    }
    if (cancel.current) break;
    const pending: RatingChange[] = [];
    for (const entry of group) {
      const current = before.get(entry.id);
      if (current === entry.value) counts.unchanged++;
      else if (current === undefined || current !== entry.old) {
        counts.conflicts++;
        problems.push(entry.title + (current === undefined ? ' (missing)' : ' (changed)'));
      } else pending.push(entry);
    }
    if (pending.length) {
      // A transport failure can mean that some or all writes committed. Never
      // replay a mutation. Verify every ID from Stash, including on success.
      let error = '';
      try {
        await submitRatings(kind, pending);
      } catch (e) {
        error = errorText(e);
      }
      let after;
      try {
        after = await ratingSnapshot(kind, pending);
      } catch (e) {
        error = errorText(e);
      }
      for (const entry of pending) {
        if (after?.get(entry.id) === entry.value) counts.saved++;
        else {
          counts.failed++;
          problems.push(entry.title + ' (unconfirmed)');
        }
      }
      if (counts.failed) {
        if (error) problems.unshift(error);
        problems.unshift('Stopped because some ratings could not be verified. Reopen the review to check them.');
        break;
      }
    }
    progress({ ...counts });
  }
  counts.stopped = changes.length - counts.saved - counts.conflicts - counts.failed - counts.unchanged;
  return { ...counts, problems };
}
function Ratings({ kind, board, eligible, close }: any) {
  const [scope, setScope] = useState('view'),
    [overwrite, setOverwrite] = useState(true);
  const [data, setData] = useState(null),
    [page, setPage] = useState(0);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [summary, setSummary] = useState(null);
  const cancel = useRef(false);
  const [stopping, setStopping] = useState(false);
  useEffect(() => () => { cancel.current = true; }, []);
  useEffect(() => {
    const c = new AbortController();
    setData(null);
    setPage(0);
    setError('');
    preview(kind, proposals(board, eligible, scope), c.signal)
      .then((result) => {
        if (!c.signal.aborted) setData(result);
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(errorText(e));
      });
    return () => c.abort();
  }, [scope]);
  useEffect(() => {
    const guard = (e: any) => {
      e.preventDefault();
      e.returnValue = '';
    };
    if (busy) window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [busy]);
  const changes = (data?.changes || []).filter((c: any) => overwrite || c.old === null);
  const overwrites = changes.filter((r: any) => r.old !== null).length;
  const apply = async () => {
    cancel.current = false;
    setBusy(true);
    setSummary({ saved: 0, failed: 0, conflicts: 0, stopped: 0, unchanged: 0 });
    try {
      setSummary(await writeRatings(kind, board, changes, setSummary, cancel));
    } catch (e) {
      setError(errorText(e) + ' Reopen the preview to verify remaining changes.');
    } finally {
      setBusy(false);
    }
  };
  return h(
    Modal,
    { title: 'Review ratings', close, locked: busy, wide: true },
    error && h('p', { role: 'alert' }, error),
    summary
      ? h(
          React.Fragment,
          null,
          h('h4', null, busy ? 'Saving to Stash…' : 'Rating results'),
          busy && h('progress', {
            className: 'tm-write-progress', 'aria-label': 'Ratings processed',
            max: changes.length, value: summary.saved + summary.unchanged + summary.conflicts + summary.failed,
          }),
          h(
            'p',
            null,
            summary.saved +
              ' saved · ' +
              summary.unchanged +
              ' already current · ' +
              summary.conflicts +
              (summary.conflicts === 1 ? ' conflict · ' : ' conflicts · ') +
              summary.failed +
              ' unconfirmed · ' +
              summary.stopped +
              ' stopped',
          ),
          summary.problems?.length > 0 && h('p', null, summary.problems.slice(0, 30).join(', ')),
          footer(
            busy
              ? btn(stopping ? 'Stopping…' : 'Stop after this batch', () => {
                  cancel.current = true;
                  setStopping(true);
                }, '', '', stopping)
              : btn('Done', close, 'Check', 'tm-primary'),
          ),
        )
      : h(
          React.Fragment,
          null,
          select(
            scope,
            [
              ['view', 'Current filtered view'],
              ['all', 'All ranked ' + kind],
            ],
            setScope,
            { 'aria-label': 'Apply scope' },
          ),
          h(
            'label',
            { className: 'tm-check' },
            h('input', {
              type: 'checkbox',
              checked: overwrite,
              onChange: () => {
                setOverwrite(!overwrite);
                setPage(0);
              },
            }),
            'Include changes to existing ratings',
          ),
          !data && !error && h('p', null, 'Checking current ratings…'),
          data &&
            h(
              'p',
              null,
              changes.length +
                (changes.length === 1 ? ' change · ' : ' changes · ') +
                overwrites +
                (overwrites === 1 ? ' overwrite · ' : ' overwrites · ') +
                data.missing +
                ' unavailable. Scores use global tier positions.',
            ),
          changes.length > 0 &&
            h(
              'table',
              null,
              h(
                'thead',
                null,
                h(
                  'tr',
                  null,
                  ...[label(kind), 'Tier', 'Current', 'Proposed'].map((v) => h('th', { key: v }, v)),
                ),
              ),
              h(
                'tbody',
                null,
                ...changes
                  .slice(page * 40, page * 40 + 40)
                  .map((r: any) =>
                    h(
                      'tr',
                      { key: r.id },
                      h('td', null, r.title),
                      h('td', null, r.tier),
                      h('td', null, r.old === null ? '—' : score(r.old)),
                      h('td', null, score(r.value)),
                    ),
                  ),
              ),
            ),
          changes.length > 0 && h('p', { className: 'tm-write-warning' },
            'Applying writes up to ' + WRITE_BATCH + ' ratings at a time to Stash. Tier Maker’s Undo cannot restore previous ratings.'),
          footer(
            changes.length > 40 && btn('Previous', () => setPage(page - 1), 'ChevronLeft', '', !page),
            changes.length > 40 &&
              btn('Next', () => setPage(page + 1), 'ChevronRight', '', (page + 1) * 40 >= changes.length),
            h('span', { className: 'tm-space' }),
            btn('Cancel', close),
            btn('Apply ' + changes.length + (changes.length === 1 ? ' rating' : ' ratings'),
              apply, 'Check', 'tm-write', !changes.length),
          ),
        ),
  );
}
