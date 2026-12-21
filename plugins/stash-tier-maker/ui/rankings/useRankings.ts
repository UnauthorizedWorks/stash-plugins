import { useEffect, useRef, useState } from '@shared/stash';
import { rpc } from '../api';
import type { Kind } from '../model';
import { readRank, savedRanks, type Placement, type Rank, type Rankings } from './ranks';

export function useRankings(kind: Kind, item: string) {
  const [position, setPosition] = useState<{ overall: number; placement?: Placement }>({ overall: 0 });
  const [rows, setRows] = useState<Rank[]>([]);
  const [progress, setProgress] = useState('');
  const [failure, setFailure] = useState('');
  const [attempt, setAttempt] = useState(0);
  const partial = useRef<Rankings>();

  function refresh(placement?: Placement) {
    partial.current = undefined;
    if (placement) {
      setPosition({ overall: 0, placement });
      setRows([]);
    }
    setAttempt((n) => n + 1);
  }

  useEffect(() => {
    const visible = () => {
      if (!document.hidden) refresh();
    };
    document.addEventListener('visibilitychange', visible);
    return () => document.removeEventListener('visibilitychange', visible);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const subject = { kind, item };
    const report = (done: number, total: number) => {
      if (!signal.aborted) setProgress('Checked ' + done + ' of ' + total + ' lists');
    };

    async function load(previous?: Rankings, repeat = true) {
      let context = previous?.context;
      if (!context) {
        const next = await readRank(subject, signal);
        signal.throwIfAborted();
        const { rev, tier, tiers } = next.context;
        setPosition({ overall: next.overall, placement: tiers?.length ? { rev, tier, tiers } : undefined });
        if (!next.overall) {
          setRows([]);
          partial.current = undefined;
          return;
        }
        context = next.context;
      }
      const result = await savedRanks(subject, context, signal, report, previous);
      signal.throwIfAborted();
      // A move in another tab can race a slow fallback search.
      if (result.searched) {
        const { rev } = await rpc({ op: 'revision', kind }, signal);
        signal.throwIfAborted();
        if (rev !== context.rev) {
          if (repeat) return load(undefined, false);
          throw Error('Board changed while checking rankings.');
        }
      }
      setRows(result.rows);
      partial.current = result.failed.length ? result : undefined;
      setFailure(result.failed.length ? 'Some lists could not be checked.' : '');
      setProgress('');
    }
    setFailure('');
    setProgress(partial.current ? 'Retrying…' : '');
    load(partial.current).catch((error) => {
      if (signal.aborted) return;
      console.warn('[Tier Maker] Rank unavailable', error);
      partial.current = undefined;
      setFailure('Could not refresh rankings.');
      setProgress('');
    });
    return () => controller.abort();
  }, [kind, item, attempt]);

  return { ...position, rows, progress, failure, refresh, retry: () => setAttempt((n) => n + 1) };
}
