import { useEffect, useMemo } from '@shared/stash';
import { type Move, type Tier } from '../model';
import { tierFocus } from './scoreRows';
import type { SessionOptions, useBoardSession } from './useBoardSession';

export function startVisit(tier: string) {
  const touched = new Set([tier]);
  let depth = 0;
  return {
    touched,
    canUndo: () => depth > 0,
    saved(op: string, move: Move) {
      if (op === 'move') {
        depth++;
        touched.add(move.tier);
      } else if (op === 'undo') depth--;
    },
  };
}

export function useTierFocus(
  { selection, history }: SessionOptions,
  session: ReturnType<typeof useBoardSession>,
) {
  const { board, commit } = session;
  const id = selection.tier;
  const tier: Tier = board?.tiers.find((t: Tier) => t.id === id);
  const focus = useMemo(() => tier && tierFocus(board, tier), [tier, board?.rows]);
  // Each queued write captures its own visit. A late acknowledgement after Back
  // cannot extend the next visit's Undo history. The server also caps its stack.
  const visit = useMemo(() => id && startVisit(id), [id, session.attempt]);
  const location = history.location;
  function changeTier(next?: string) {
    const params = new URLSearchParams(location.search);
    if (next) params.set('tier', next);
    else params.delete('tier');
    const state = { ...location.state, fromBoard: !!next };
    const route = { pathname: location.pathname, hash: location.hash, search: params.toString(), state };
    if (next) history.push(route);
    else history.replace(route);
  }
  useEffect(() => {
    if (id && board && !tier) changeTier();
  }, [id, !!board, tier]);
  const leave = () => (location.state?.fromBoard ? history.goBack() : changeTier());
  const act = focus ? (op: string, args: object) => commit(op, args, visit.saved) : commit;
  const review = focus && board.tiers.filter((t: Tier) => visit.touched.has(t.id));
  return {
    focus,
    leave,
    act,
    review,
    enter: selection.view === 'all' && !focus ? changeTier : undefined,
    canUndo: !!board?.undo && (!focus || visit.canUndo()),
  };
}
