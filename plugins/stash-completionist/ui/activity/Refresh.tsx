import { createElement, useState, useRef, useEffect } from '@shared/stash';
import { libraryIcon } from '@shared/browser';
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
      <div className="btn-group">
        <button
          type="button"
          className="btn btn-secondary"
          title={
            page
              ? 'Refresh this page'
              : tracker
                ? 'Check for new and updated scenes'
                : 'Check all trackers for new and updated scenes'
          }
          aria-label="Refresh"
          disabled={
            state.quiesced ||
            busy ||
            loading ||
            (!page && (tracker ? !tracker.complete : !state.trackers.length))
          }
          onClick={() => {
            close();
            if (page) page();
            else if (tracker) startJob('new');
            else act(() => rpc('check_updates'));
          }}
        >
          {icon('sync')}
          <span>Refresh</span>
        </button>
        <button
          type="button"
          ref={button}
          className="btn btn-secondary sc-more-refresh"
          aria-label="Refresh options"
          title="Refresh options"
          aria-expanded={open}
          disabled={state.quiesced}
          onClick={() => setOpen(!open)}
        >
          {libraryIcon('right', 14)}
        </button>
      </div>
      {open && (
        <div className="sc-refresh-panel">
          {tracker && action('Update popularity and trending', () => startJob('rankings'), !tracker.complete)}
          {tracker && action('Rebuild full catalog', () => startJob('full'))}
          {action('Automatic checks…', () => collection.setSettings('catalog'))}
          {action('Library activity…', () => collection.setSettings('activity'))}
        </div>
      )}
    </div>
  );
}
