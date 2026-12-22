import { listNoun } from '../browser/labels';
import { PATH, createElement, pluginId, useEffect, useRef } from '../stash';
import { FilterDialog } from './FilterDialog';

// React Router v5 asks synchronously. Block first, then replay the destination after
// the async decision. Writes and intra-view draft changes can navigate explicitly.
export function useViewGuard(history: any, dirty: boolean, prompt: (resume: () => void) => void) {
  const allowing = useRef(false);
  function proceed(run: () => void) {
    allowing.current = true;
    try {
      run();
    } finally {
      allowing.current = false;
    }
  }
  useEffect(() => {
    if (!history?.block || !dirty) return;
    return history.block((dest: any, action: string) => {
      if (allowing.current) return;
      if (pluginId === 'stash-completionist' && action === 'POP' && dest.pathname === PATH) return;
      // Tier Maker keeps the same draft mounted when entering or leaving a
      // tier. The filter and edit source live in the hash, not the query.
      if (
        (action === 'REPLACE' || pluginId === 'stash-tier-maker') &&
        dest.pathname === history.location.pathname &&
        dest.hash === history.location.hash
      )
        return;
      prompt(() => proceed(() => history[action === 'PUSH' ? 'push' : 'replace'](dest)));
      return false;
    });
  }, [history, dirty]);
  return proceed;
}

export function LeaveDialog({
  resume,
  close,
  save,
  busy,
  error,
}: {
  resume: (saved: boolean) => void;
  close: () => void;
  save: () => Promise<boolean>;
  busy: boolean;
  error: string;
}) {
  const leave = (saved: boolean) => {
    close();
    resume(saved);
  };
  return (
    <FilterDialog title="Unsaved changes" close={close} busy={busy} error={error} compact>
      <div className="vf-body">{'Save your changes to this ' + listNoun + ' before leaving?'}</div>
      <div className="vf-footer">
        <button type="button" disabled={busy} className="vf-btn vf-quiet" onClick={close}>
          Keep editing
        </button>
        <button type="button" disabled={busy} className="vf-btn" onClick={() => leave(false)}>
          Discard changes
        </button>
        <button
          type="button"
          disabled={busy}
          className="vf-btn vf-primary"
          onClick={async () => {
            if (await save()) leave(true);
          }}
        >
          Save and leave
        </button>
      </div>
    </FilterDialog>
  );
}
