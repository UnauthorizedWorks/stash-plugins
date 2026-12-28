import { createElement, useState, useRef, useEffect } from '@shared/stash';
import { icon } from '../icons';
import { rpc } from '../api';
import type { Collection } from '../useCollection';

export function Refresh({
  collection,
  page,
  loading,
}: {
  collection: Collection;
  page?: () => void;
  loading?: boolean;
}) {
  const { state, act, tracker, busy, startJob } = collection;
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    function outside(e: Event) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  function close() {
    setOpen(false);
    button.current?.focus();
  }
  function action(label: string, run: () => void, disabled = false) {
    return (
      <button
        type="button"
        disabled={busy || disabled}
        onClick={() => {
          close();
          run();
        }}
      >
        {label}
      </button>
    );
  }
  return (
    <div
      ref={ref}
      className="sc-refresh"
      onKeyDown={(e) => {
        if (e.key === 'Escape') close();
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        className="btn btn-secondary"
        aria-expanded={open}
        aria-label="Refresh"
        disabled={state.quiesced}
        onClick={() => setOpen(!open)}
      >
        {icon('sync')}
        <span>Refresh</span>
      </button>
      {open && (
        <div className="sc-refresh-panel">
          {page
            ? action('Refresh this page', page, loading)
            : tracker
              ? action('Check for new scenes', () => startJob('new'), !tracker.complete)
              : action('Check all trackers', () => act(() => rpc('check_updates')), !state.trackers.length)}
          {tracker && action('Refresh rankings', () => startJob('rankings'), !tracker.complete)}
          {tracker && action('Refresh catalog', () => startJob('full'))}
          <label>
            Check trackers
            <select
              className="form-control"
              disabled={busy}
              value={state.refresh_hours ?? 6}
              onChange={(e) => {
                const refresh_hours = Number(e.target.value);
                act(() => rpc('settings', { refresh_hours }));
              }}
            >
              {[0, 1, 3, 6, 12, 24].map((h) => (
                <option key={h} value={h}>
                  {h === 0 ? 'Off' : h === 1 ? 'Hourly' : 'Every ' + h + ' hours'}
                </option>
              ))}
            </select>
          </label>
          {state.refresh_hours > 0 && state.refresh_mode === 'visits' && (
            <small>Checks run on visits only. Background access to Stash is unavailable.</small>
          )}
        </div>
      )}
    </div>
  );
}
