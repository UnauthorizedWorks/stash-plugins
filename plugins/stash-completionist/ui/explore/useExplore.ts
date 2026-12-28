import { useState, useRef, useEffect, useLayoutEffect } from '@shared/stash';
import { useLocalCards } from '../scenes/useLocalCards';
import { rpc } from '../api';
import type { Collection } from '../useCollection';

export type Subject = { id: string; name: string; kind: 'performer' | 'studio'; cache: string };
type Source = { id: string; name: string; endpoint: string };
type Location = {
  feed: string;
  source: string;
  page: number;
  size: number;
  subject?: Subject;
  appearances?: { id: string; name: string };
  genders?: string[];
  genderDefault?: string;
  search?: string;
  descendants: boolean;
  statuses: string[];
  top: number;
};
const sourceKey = 'stash-completionist.source';
function initial(feed: string): Location {
  const saved = window.history?.state?.completionist;
  if (saved?.feed === feed) return saved;
  let source = '';
  try {
    source = window.localStorage.getItem(sourceKey) || '';
  } catch {}
  return {
    feed,
    source,
    page: 1,
    size: 20,
    descendants: false,
    statuses: ['available', 'unreviewed', 'wishlisted'],
    top: 0,
  };
}

export function useExplore(collection: Collection, main: React.RefObject<HTMLElement>, feedVisit: number) {
  const { state, trackerId, setError } = collection;
  const [sources, setSources] = useState<Source[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [location, setLocation] = useState(() => initial(trackerId));
  const [details, setDetails] = useState(null);
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setPageError] = useState('');
  const [reload, setReload] = useState(0);
  const { locals, loadLocalCards } = useLocalCards(state?.library_synced, setNotice);
  const force = useRef(false);
  const scroll = useRef(location.top);
  const lastVisit = useRef(feedVisit);
  const saves = useRef(Promise.resolve());
  const { subject, statuses, size, page, descendants } = location;
  const source = sources.find((s) => s.id === location.source) || sources[0];
  const mode = subject?.kind || trackerId.slice(1);
  const query = JSON.stringify({ source: source?.id, mode, page, size, id: subject?.id, descendants });
  const data = result?.query === query ? result : null;
  const person = data?.people?.find((p: any) => p.id === location.appearances?.id);
  const scenes = location.appearances
    ? data?.scenes.filter((s: any) => person?.scenes.includes(s.id)) || []
    : data?.scenes || [];
  useEffect(() => {
    const controller = new AbortController();
    rpc('sources', {}, controller.signal)
      .then((current: Source[]) => {
        if (controller.signal.aborted) return;
        setSources(current);
        if ((location.subject || location.appearances) && !current.some((s) => s.id === location.source)) {
          setLocation({
            ...location,
            subject: undefined,
            appearances: undefined,
            page: 1,
            descendants: false,
          });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setSources(state.sources);
          setNotice('Using previously configured sources.');
        }
      })
      .finally(() => setLoaded(true));
    return () => controller.abort();
  }, []);
  useEffect(() => {
    function back(event: PopStateEvent) {
      if (event.state?.completionist?.feed === trackerId) {
        setDetails(null);
        scroll.current = event.state.completionist.top;
        setLocation(event.state.completionist);
      }
    }
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, [trackerId]);
  useLayoutEffect(() => {
    if (data && scroll.current !== null && main.current) {
      main.current.scrollTop = scroll.current;
      scroll.current = null;
    }
  }, [data, location]);
  function change(partial: Partial<Location>, push = false) {
    const current = { ...location, source: source.id, top: main.current?.scrollTop || 0 };
    const next = { ...current, ...partial };
    if (push) {
      window.history.replaceState({ ...window.history.state, completionist: current }, '');
      window.history.pushState({ ...window.history.state, completionist: next }, '');
    } else window.history.replaceState({ ...window.history.state, completionist: next }, '');
    scroll.current = next.top;
    setLocation(next);
    setDetails(null);
    setNotice('');
  }
  // Selecting the active sidebar entry returns from a nested catalog or sample.
  useEffect(() => {
    if (lastVisit.current === feedVisit || !source) return;
    lastVisit.current = feedVisit;
    if (location.subject || location.appearances || page !== 1)
      change({ subject: undefined, appearances: undefined, descendants: false, page: 1, top: 0 }, true);
    else if (main.current) main.current.scrollTop = 0;
  }, [feedVisit, source]);

  useEffect(() => {
    if (!source || state.quiesced) return;
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setPageError('');
    const params = { ...JSON.parse(query), force: force.current };
    force.current = false;
    rpc('explore', params, signal)
      .then((response) => {
        if (!signal.aborted) setResult({ ...response, query });
      })
      .catch((e) => {
        if (!signal.aborted) setPageError(e.message);
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [query, reload, state.library_synced, state.quiesced]);
  useEffect(() => {
    if (!data || (data.people && !location.appearances)) return;
    const controller = new AbortController();
    loadLocalCards(scenes, false, controller.signal);
    return () => controller.abort();
  }, [data?.query, data?.fetched, location.appearances?.id, state.library_synced]);
  function review(preference: string, ids: string[]) {
    const cache = data.cache;
    saves.current = saves.current.then(async () => {
      try {
        const saved = await rpc('review_explore', { cache, preference, ids });
        if (saved.warning) setNotice(saved.warning);
        if (!saved.changed) {
          setReload((n) => n + 1);
          return;
        }
        setResult((old: any) =>
          old?.cache !== cache
            ? old
            : {
                ...old,
                scenes: old.scenes.map((s: any) =>
                  ids.includes(s.id) ? { ...s, status: preference, preference } : s,
                ),
              },
        );
      } catch (e: any) {
        setError(e.message);
      }
    });
  }
  function openCatalog(kind: Subject['kind'], entity: any) {
    change(
      {
        subject: { kind, id: entity.id, name: entity.name, cache: data.cache },
        appearances: undefined,
        page: 1,
        descendants: false,
        top: 0,
      },
      true,
    );
  }
  function switchSource(id: string) {
    try {
      window.localStorage.setItem(sourceKey, id);
    } catch {}
    change(
      {
        source: id,
        subject: undefined,
        appearances: undefined,
        search: '',
        descendants: false,
        page: 1,
        top: 0,
      },
      true,
    );
  }
  return {
    location,
    // Keep an explicit filter when returning from a filmography, unless the
    // user has since changed the default in Settings.
    selectedGenders:
      location.genders && location.genderDefault === collection.trendingGenders
        ? location.genders
        : collection.trendingGenders.split(',').filter(Boolean),
    filterGenders: (genders: string[]) =>
      change({ genders, genderDefault: collection.trendingGenders, top: 0 }),
    change,
    sources,
    source,
    loaded,
    loading,
    data,
    person,
    scenes,
    locals,
    error,
    notice,
    setNotice,
    details,
    setDetails,
    openCatalog,
    switchSource,
    review,
    refresh: () => {
      force.current = true;
      setReload((n) => n + 1);
    },
    toggleStatus: (s: string) =>
      change({ statuses: statuses.includes(s) ? statuses.filter((t) => t !== s) : [...statuses, s] }),
  };
}
