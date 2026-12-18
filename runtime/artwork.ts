// IDs without an endpoint belong to local Stash. A StashBox endpoint is
// metadata for matching local records, never a network destination.
type ArtSubject = { kind: 'performer' | 'studio' | 'tag'; id: string; endpoint?: string; name?: string };
type ArtRecord = { id: string; name: string; image_path?: string };
function artEndpoint(url: string) {
  try {
    const u = new URL(url);
    return u.origin + u.pathname.replace(/\/+$/, '');
  } catch { return ''; }
}
function artKey(x: ArtSubject) { return [x.kind, x.endpoint || '', x.id].join('|'); }
function uniqueSubjects(items: ArtSubject[]) {
  const seen = new Set<string>();
  return items.filter(x => {
    const key = artKey(x);
    if (!x.id || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
function artUrl(value?: string) {
  if (!value) return '';
  try {
    const u = new URL(value, window.location.href);
    return u.origin === window.location.origin && u.searchParams.get('default') !== 'true' ? u.href : '';
  } catch { return ''; }
}

async function lookupArt(group: ArtSubject[]): Promise<Map<string, ArtRecord>> {
  const { kind, endpoint } = group[0];
  const type = kind[0].toUpperCase() + kind.slice(1);
  const ids = [...new Set(group.map(x => x.id))];
  const result = new Map<string, ArtRecord>();
  const wanted = new Set(group.map(artKey));
  // Allow for source URL casing and trailing slashes. Verify the pair on
  // every candidate, and never pick a random match if local IDs disagree.
  const ambiguous = new Set<string>();
  const query = endpoint
    ? `query($ids:[String!]!,$page:Int!){ matches:find${type}s(filter:{page:$page,per_page:100},
        ${kind}_filter:{stash_ids_endpoint:{modifier:EQUALS,stash_ids:$ids}}){
        count rows:${kind}s{id name image_path stash_ids{endpoint stash_id}}}}`
    : `query($ids:[ID!]!){ matches:find${type}s(ids:$ids){rows:${kind}s{id name image_path}}}`;
  for (let page = 1; ; page++) {
    let matches;
    try {
      ({ matches } = await gql(query, endpoint ? { ids, page } : { ids }));
    } catch (e: any) {
      // A stale local ID can cause the entire GraphQL field to fail.
      if (!endpoint && group.length > 1 && /not found|no rows|missing|does not exist/i.test(e.message)) {
        const half = Math.floor(group.length / 2);
        // Isolate a missing record without losing the rest of the batch.
        const recover = (part: ArtSubject[]) => lookupArt(part).catch(() => new Map<string,ArtRecord>());
        return new Map([...await recover(group.slice(0, half)), ...await recover(group.slice(half))]);
      }
      throw e;
    }
    for (const row of matches.rows.filter(Boolean)) {
      if (!endpoint) {
        result.set(artKey({ kind, id: row.id }), row);
        continue;
      }
      for (const sid of row.stash_ids || []) {
        const key = artKey({ kind, id: sid.stash_id, endpoint: artEndpoint(sid.endpoint) });
        if (!wanted.has(key)) continue;
        if (result.has(key) && result.get(key)?.id !== row.id) ambiguous.add(key);
        result.set(key, row);
      }
    }
    if (!endpoint || !matches.rows.length || page * 100 >= matches.count) break;
  }
  for (const key of ambiguous) result.delete(key);
  return result;
}

// Both panes share pending lookups. Keep a bounded, short-lived URL cache,
// not a second copy of the user's images.
const artCache = new Map<string, { record?: ArtRecord; until: number }>();
const artWaiting = new Map<string, { item: ArtSubject; listeners: Set<() => void>; started: boolean }>();
let artJobs = 0, artScheduled = false;
function pumpArt() {
  artScheduled = false;
  const jobs = new Map<string, ArtSubject[]>();
  for (const value of artWaiting.values()) {
    if (value.started) continue;
    const x = value.item, type = x.kind + (x.endpoint ? ':catalog' : '');
    if (!jobs.has(type)) {
      if (jobs.size + artJobs >= 3) continue;
      jobs.set(type, []);
    }
    const group = jobs.get(type)!;
    if (group.length === 60) continue;
    group.push(x);
    value.started = true;
  }
  for (const group of jobs.values()) {
    artJobs++;
    lookupArt(group).catch(() => null).then(result => {
      const notify = new Set<() => void>();
      for (const item of group) {
        const key = artKey(item);
        artCache.set(key, { record: result?.get(key), until: Date.now() + (result ? 300000 : 10000) });
        artWaiting.get(key)?.listeners.forEach(f => notify.add(f));
        artWaiting.delete(key);
      }
      while (artCache.size > 4000) artCache.delete(artCache.keys().next().value!);
      artJobs--;
      notify.forEach(f => f());
      if (artWaiting.size) pumpArt();
    });
  }
}
function requestArt(subjects: ArtSubject[], notify: () => void) {
  const pending: string[] = [];
  for (const item of subjects) {
    const key = artKey(item);
    if ((artCache.get(key)?.until || 0) > Date.now()) continue;
    if (!artWaiting.has(key)) artWaiting.set(key, { item, listeners: new Set(), started: false });
    artWaiting.get(key)!.listeners.add(notify);
    pending.push(key);
  }
  if (pending.length && !artScheduled) {
    artScheduled = true;
    queueMicrotask(pumpArt);
  }
  return () => {
    for (const key of pending) {
      const job = artWaiting.get(key);
      job?.listeners.delete(notify);
      if (job && !job.started && !job.listeners.size) artWaiting.delete(key);
    }
  };
}
function mosaicPieces(subjects: ArtSubject[], limit: number, failed: Set<string>) {
  const seen = new Set<string>(), pieces = [];
  for (const x of subjects) {
    const record = artCache.get(artKey(x))?.record;
    const url = artUrl(record?.image_path);
    const src = failed.has(url) ? '' : url;
    if (x.kind === 'tag' && !src) continue;
    const key = record ? x.kind + ':' + record.id : artKey(x);
    if (seen.has(key)) continue;
    seen.add(key);
    pieces.push({ key, kind: x.kind, src, name: record?.name || x.name || '' });
    if (pieces.length === limit) break;
  }
  return pieces;
}
// Observe all visible rows together so both panes can share a single batch.
let artObserver: IntersectionObserver | undefined;
const observedArt = new WeakMap<Element, () => void>();
function observeArt(node: Element, load: () => void) {
  if (typeof IntersectionObserver === 'undefined') { load(); return; }
  artObserver ??= new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      artObserver!.unobserve(entry.target);
      observedArt.get(entry.target)?.();
      observedArt.delete(entry.target);
    }
  }, {rootMargin:'240px'});
  observedArt.set(node, load);
  artObserver.observe(node);
  return () => { artObserver!.unobserve(node); observedArt.delete(node); };
}

// A single studio branch may contain hundreds of IDs. Only fetch the first
// few subjects, continuing past missing tags and aliases as results arrive.
function artworkBatch(subjects: ArtSubject[], limit: number, failed: Set<string>) {
  const batch: ArtSubject[] = [], seen = new Set<string>();
  for (const x of subjects) {
    const key = artKey(x), cached = artCache.get(key);
    const record = cached?.record, url = artUrl(record?.image_path);
    if (!cached || cached.until <= Date.now()) batch.push(x);
    if (x.kind !== 'tag' || (url && !failed.has(url))) {
      seen.add(record ? x.kind + ':' + record.id : key);
    }
    if (seen.size >= limit || batch.length >= limit) break;
  }
  return batch;
}
const LibraryArt = React.memo(function LibraryArt({ subjects = [], small, glyph }: any) {
  const ref = useRef(null), failed = useRef(new Set<string>());
  const [visible, setVisible] = useState(false), [revision, update] = useState(0);
  const limit = small ? 2 : 4;
  useEffect(() => observeArt(ref.current, () => setVisible(true)), []);
  useEffect(() => {
    if (!visible) return;
    const batch = artworkBatch(subjects, limit, failed.current);
    if (batch.length) return requestArt(batch, () => update((n: number) => n + 1));
  }, [visible, subjects, limit, revision]);
  const pieces = mosaicPieces(subjects, limit, failed.current);
  return h('span', { ref, className: 'lb-art' + (small ? ' lb-mini' : ''), 'data-count': pieces.length, 'aria-hidden': true },
    ...(pieces.length ? pieces.map(({ key, kind, src, name }) => h('span', { key, className: 'lb-piece lb-' + kind },
      src ? h('img', { src, alt: '', loading: 'lazy', decoding: 'async', draggable: false,
        onError: () => { failed.current.add(src); update((n: number) => n + 1); } })
        : name ? name.trim().split(/\s+/).slice(0, 2).map((w: string) => Array.from(w)[0]).join('').toUpperCase()
          : libraryIcon(kind))) : [h('span', { key: 'default', className: 'lb-piece' }, libraryIcon(glyph))]));
});
