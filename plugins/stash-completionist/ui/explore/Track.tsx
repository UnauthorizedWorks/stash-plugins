import { createElement, useState } from '@shared/stash';
import { rpc } from '../api';
import { Modal } from '../Modal';
import type { Collection } from '../useCollection';
import type { Subject } from './useExplore';

export function Track({
  collection,
  source,
  subject,
  descendants,
  notify,
}: {
  collection: Collection;
  source: string;
  subject: Subject;
  descendants: boolean;
  notify: (message: string) => void;
}) {
  const { state, busy, act, selectTracker } = collection;
  const tracker = state.trackers.find(
    (t: any) =>
      t.source === source &&
      t.kind === subject.kind &&
      t.remote_id === subject.id &&
      (t.kind === 'performer' || !!t.descendants === descendants),
  );
  const [open, setOpen] = useState(false);
  const [create, setCreate] = useState(false);
  function confirm() {
    setOpen(false);
    act(async () => {
      const result = await rpc('track_remote', {
        kind: subject.kind,
        id: subject.id,
        cache: subject.cache,
        descendants,
        create: !!tracker || create,
      });
      notify(result.warning || (tracker ? 'Stash profile linked.' : 'Tracking ' + subject.name + '.'));
    });
  }
  return (
    <div className="sc-track">
      {tracker && (
        <button type="button" className="btn btn-secondary" onClick={() => selectTracker(tracker.id)}>
          Open tracker
        </button>
      )}
      {!tracker?.local_id && (
        <button
          className="btn btn-primary"
          type="button"
          disabled={busy || state.quiesced}
          onClick={() => {
            setCreate(false);
            setOpen(true);
          }}
        >
          {tracker ? 'Create in Stash…' : 'Track…'}
        </button>
      )}
      {open && (
        <Modal
          title={(tracker ? 'Create in Stash · ' : 'Track ') + subject.name}
          close={() => setOpen(false)}
          iconClose
        >
          {!tracker && (
            <label className="sc-create-local">
              <input type="checkbox" checked={create} onChange={(e) => setCreate(e.target.checked)} />
              Also create in Stash
            </label>
          )}
          {(create || tracker) && (
            <p>Import the available profile and artwork. Existing records will stay unchanged.</p>
          )}
          <div className="sc-toolbar">
            <button type="button" className="btn btn-primary" onClick={confirm}>
              {tracker ? 'Create in Stash' : 'Track'}
            </button>
            <button type="button" className="btn" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
