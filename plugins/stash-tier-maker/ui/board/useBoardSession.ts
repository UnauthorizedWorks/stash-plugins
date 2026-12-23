import { useEffect, useMemo, useRef, useState } from '@shared/stash';
import { rpc } from '../api';
import { errorText, type Move } from '../model';
import { filterKey } from '../views/filterKey';
import { matching } from '../views/matching';
import { rankPath, viewPath, type Selection } from '../views/navigation';
import { moveRows } from './moves';

// A history traversal can happen while a drag is being saved. Let it finish before
// opening the next board, keeping each board's optimistic state local to its route.
let pendingWrites = Promise.resolve();
export function orderedRequest<T>(task: () => Promise<T>) {
  const result = pendingWrites.then(task);
  pendingWrites = result.then(
    () => {},
    () => {},
  );
  return result;
}

export type SessionOptions = {
  selection: Selection;
  home: boolean;
  history: any;
  library: any;
  setLibrary: (library: any) => void;
};

export function useBoardSession({ selection, home, history, library, setLibrary }: SessionOptions) {
  const { kind, view, filters, target } = selection;
  const [board, setBoard] = useState(null),
    [matches, setMatches] = useState({ ids: new Set<string>(), playTimes: null });
  const eligible = matches.ids;
  const [dialog, setDialog] = useState(''),
    [error, setError] = useState(''),
    [opening, setOpening] = useState(true),
    [busy, setBusy] = useState(false);
  const [write, setWrite] = useState<'idle' | 'placing' | 'advancing' | 'saved'>('idle');
  const saving = write === 'placing' || write === 'advancing';
  const [attempt, retry] = useState(0);
  const confirmed = useRef(null),
    sequence = useRef(0),
    epoch = useRef(0);
  const locked = opening || busy || saving;
  // A failed library check must keep the provisional board read-only even
  // when a drag that was already saving subsequently succeeds.
  const readOnly = busy || !confirmed.current || (!opening && board?.remaining == null);
  const saved = library?.views.find((v: any) => v.kind === kind && v.id === view);
  const editing = saved || library?.views.find((v: any) => v.kind === kind && v.id === selection.edited);
  const activeFilters = saved?.filters || filters;
  const signature = useMemo(() => filterKey(activeFilters), [activeFilters]);
  const close = () => setDialog('');
  const report = (e: any) => setError(errorText(e));
  function stopWrites(e: any) {
    epoch.current++;
    setBoard(confirmed.current);
    confirmed.current = null;
    setWrite('idle');
    setBusy(false);
    close();
    report(e);
  }
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const run = epoch.current;
    setOpening(true);
    setWrite('idle');
    setError('');
    setBoard(null);
    confirmed.current = null;
    (async () => {
      await pendingWrites;
      if (signal.aborted) return;
      const { snapshot, ...lib } = await rpc({ op: 'library', kind, view, snapshot: view === 'all' }, signal);
      if (signal.aborted) return;
      setLibrary(lib);
      if (home) return;
      const found = lib.views.find((v: any) => v.kind === kind && v.id === view);
      if (view !== 'all' && view !== 'draft' && !found) {
        history.replace(target ? rankPath(kind, 'all', target) : viewPath(kind));
        return;
      }

      const query = found?.filters || filters;
      const orderFrom = view === 'draft' && history.location.state?.orderFrom;
      const order = lib.orders?.[orderFrom || view] || '';
      if (snapshot) {
        const ids = new Set<string>(snapshot.hand);
        for (const tier of snapshot.tiers) for (const id of snapshot.rows[tier.id]) ids.add(id);
        setMatches({ ids, playTimes: null });
        if (snapshot.generation != null) confirmed.current = snapshot;
        setBoard(snapshot);
      }
      const pool = await matching(kind, query, signal, order);
      if (signal.aborted) return;
      if (target && found && !pool.ids.has(target)) {
        history.replace(rankPath(kind, 'all', target));
        return;
      }
      // Only the final reconciliation shares the write queue. Drags can save
      // against the server snapshot while Stash is still finding matches.
      await orderedRequest(async () => {
        if (signal.aborted || run !== epoch.current) return;
        const base = confirmed.current,
          ticket = sequence.current;
        const data = await rpc({
          op: 'open',
          kind,
          view,
          order,
          ids: [...pool.ids],
          signature: filterKey(query),
          ...(target && found && { fromRank: true }),
          ...(orderFrom && { orderFrom }),
          ...(base && { resume: true, rev: base.rev, generation: base.generation, include_rows: false }),
        }).catch(stopWrites);
        if (!data) return;
        if (data.staleView) {
          if (signal.aborted) return;
          // Recheck the latest filters once, then use the global board if the list keeps changing.
          if (!attempt) retry(1);
          else history.replace(rankPath(kind, 'all', target));
          return;
        }
        if (orderFrom && !signal.aborted) {
          const { orderFrom: _, ...state } = history.location.state;
          history.replace({ ...history.location, state });
        }
        confirmed.current = { ...base, ...data };
        if (signal.aborted) return;
        setMatches(pool);
        // A newer drag already updated the displayed rows and will save next.
        if (ticket === sequence.current) setBoard(confirmed.current);
      });
    })()
      .catch((e) => {
        if (!signal.aborted && run === epoch.current) report(e);
      })
      .finally(() => {
        if (!signal.aborted) setOpening(false);
      });
    return () => controller.abort();
  }, [attempt]);
  useEffect(() => {
    if (write !== 'saved') return;
    const timer = setTimeout(() => setWrite((current) => (current === 'saved' ? 'idle' : current)), 2200);
    return () => clearTimeout(timer);
  }, [write]);
  function optimistic(b: any, m: Move) {
    const hand = b.hand.filter((id: string) => id !== m.item);
    if (!m.tier) hand.unshift(m.item);
    return { ...b, hand, rows: moveRows(b.rows, m) };
  }
  function commit(op: string, args: any, onSaved?: (op: string, move: Move) => void) {
    const advance = op === 'next' && board.upcoming?.length;
    if (readOnly || !confirmed.current || (op !== 'move' && (opening || (saving && !advance)))) return;
    const ticket = ++sequence.current,
      run = epoch.current;
    setError('');
    if (advance) {
      // Show the prefetched hand now, keeping any queued placement pending
      // until the draw finishes its revision check.
      setWrite((current) => (current === 'placing' ? current : 'advancing'));
      setBoard((b: any) => ({
        ...b,
        hand: b.upcoming,
        upcoming: [],
        remaining: b.remaining - b.upcoming.length,
        skipped: b.skipped + b.hand.length,
        back: b.hand.length ? 'batch' : b.back,
      }));
    } else if (op === 'move') {
      setWrite('placing');
      setBoard((b: any) => optimistic(b, args));
    } else {
      setWrite('idle');
      setBusy(true);
    }
    pendingWrites = pendingWrites
      .then(async () => {
        if (run !== epoch.current) return;
        const base = confirmed.current;
        const request: any = { ...args, kind, view, op, rev: base.rev, generation: base.generation };
        if (args.guided) {
          // Confirmation belongs to the version the user compared, even if
          // another queued operation finished while the dialog was open.
          request.rev = args.rev;
          request.generation = args.generation;
          request.signature = signature;
        }
        let pool;
        if (op === 'next' || op === 'sort' || op === 'unskip') {
          request.order = op === 'sort' ? args.order : base.order || '';
          pool = await matching(kind, activeFilters, undefined, request.order);
          request.signature = signature;
          request.include_rows = false;
          request.ids = [...pool.ids];
        }
        if (op === 'undo') request.visible = eligible.has(base.undo.item);
        const data = await rpc(request);
        // A resumed hand already excludes items placed in another view.
        // The stored session catches up when the full matches arrive.
        if (data.move && base.remaining == null) {
          const moved = optimistic(base, data.move);
          data.rows = moved.rows;
          data.hand = moved.hand;
        } else if (data.move) data.rows = moveRows(base.rows, data.move);
        const result = { ...base, ...data };
        confirmed.current = result;
        if (data.move) onSaved?.(op, data.move);
        if (pool) setMatches(pool);
        if (ticket === sequence.current) {
          // A drag queued on the provisional snapshot may have raced a change
          // to the active placements. Use the move replayed on the fresh rows.
          setBoard((current: any) =>
            op === 'move' && current.remaining != null ? { ...result, rows: current.rows } : result,
          );
          setDialog('');
          setBusy(false);
          setWrite((current) => (data.move || (advance && current === 'placing') ? 'saved' : 'idle'));
        }
      })
      .catch(stopWrites);
  }
  return {
    board,
    attempt,
    eligible,
    playTimes: matches.playTimes,
    commit,
    reload: () => retry(attempt + 1),
    dialog,
    setDialog,
    close,
    error,
    setError,
    report,
    busy,
    setBusy,
    locked,
    readOnly,
    opening,
    saving,
    placementStatus: write === 'advancing' ? 'idle' : write,
    saved,
    editing,
    activeFilters,
    signature,
  };
}
