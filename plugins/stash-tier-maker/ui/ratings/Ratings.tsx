import { ActionButton } from '../controls';
import { Modal } from '../Modal';
import { errorText, label, score, type Tier } from '../model';
import { WRITE_BATCH, preview, proposals, writeRatings } from './changes';
import { useUnloadWarning } from '@shared/hooks';
import { createElement, Fragment, useEffect, useMemo, useRef, useState } from '@shared/stash';

export function Ratings({ kind, board, eligible, review, filtered, close }: any) {
  const [scope, setScope] = useState('view'),
    [overwrite, setOverwrite] = useState(true);
  const [data, setData] = useState(null),
    [page, setPage] = useState(0);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [summary, setSummary] = useState(null);
  const cancel = useRef(false);
  const [stopping, setStopping] = useState(false);
  useEffect(
    () => () => {
      cancel.current = true;
    },
    [],
  );
  useEffect(() => {
    const c = new AbortController();
    setData(null);
    setPage(0);
    setError('');
    preview(kind, proposals(board, eligible, scope, review), c.signal)
      .then((result) => {
        if (!c.signal.aborted) setData(result);
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(errorText(e));
      });
    return () => c.abort();
  }, [scope]);
  useUnloadWarning(busy);
  const changes = useMemo(() => {
    const all = data?.changes || [];
    return overwrite ? all : all.filter((r: any) => r.old === null);
  }, [data, overwrite]);
  const overwrites = useMemo(() => changes.filter((r: any) => r.old !== null).length, [changes]);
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
  return (
    <Modal title="Review ratings" close={close} locked={busy} wide>
      {error && <p role="alert">{error}</p>}
      {summary ? (
        <>
          <h4>{busy ? 'Saving to Stash…' : 'Rating results'}</h4>
          {busy && (
            <progress
              className="tm-write-progress"
              aria-label="Ratings processed"
              max={changes.length}
              value={summary.saved + summary.unchanged + summary.conflicts + summary.failed}
            />
          )}
          <p>
            {summary.saved +
              ' saved, ' +
              summary.unchanged +
              ' already current, ' +
              summary.conflicts +
              (summary.conflicts === 1 ? ' conflict, ' : ' conflicts, ') +
              summary.failed +
              ' unconfirmed, ' +
              summary.stopped +
              ' stopped'}
          </p>
          {summary.problems?.length > 0 && <p>{summary.problems.slice(0, 30).join(', ')}</p>}
          <footer>
            {busy ? (
              <ActionButton
                title={stopping ? 'Stopping…' : 'Stop after this batch'}
                disabled={stopping}
                onClick={() => {
                  cancel.current = true;
                  setStopping(true);
                }}
              />
            ) : (
              <ActionButton title="Done" glyph="Check" className="tm-primary" onClick={close} />
            )}
          </footer>
        </>
      ) : (
        <>
          <select
            className="form-control"
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            aria-label="Apply scope"
          >
            {[
              [
                'view',
                review
                  ? (filtered ? 'Matching items in ' : review.length === 1 ? 'Tier ' : 'Tiers ') +
                    review.map((t: Tier) => t.name).join(', ')
                  : 'Current tier list',
              ],
              ['all', 'All ranked ' + kind],
            ].map(([id, text]) => (
              <option key={id} value={id}>
                {text}
              </option>
            ))}
          </select>
          <label className="tm-check">
            <input
              type="checkbox"
              checked={overwrite}
              onChange={() => {
                setOverwrite(!overwrite);
                setPage(0);
              }}
            />
            Include changes to existing ratings
          </label>
          {!data && !error && <p>Checking current ratings…</p>}
          {data && (
            <p>
              {changes.length +
                (changes.length === 1 ? ' change, ' : ' changes, ') +
                overwrites +
                (overwrites === 1 ? ' overwrite, ' : ' overwrites, ') +
                data.missing +
                ' unavailable. Scores use global tier positions.'}
            </p>
          )}
          {changes.length > 0 && (
            <table>
              <thead>
                <tr>
                  {[label(kind), 'Tier', 'Current', 'Proposed'].map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {changes.slice(page * 40, page * 40 + 40).map((r: any) => (
                  <tr key={r.id}>
                    <td>{r.title}</td>
                    <td>{r.tier}</td>
                    <td>{r.old === null ? '—' : score(r.old)}</td>
                    <td>{score(r.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {changes.length > 0 && (
            <p className="tm-write-warning">
              {'Applying writes up to ' +
                WRITE_BATCH +
                ' ratings at a time to Stash. Tier Maker’s Undo cannot restore previous ratings.'}
            </p>
          )}
          <footer>
            {changes.length > 40 && (
              <ActionButton
                title="Previous"
                glyph="ChevronLeft"
                disabled={!page}
                onClick={() => setPage(page - 1)}
              />
            )}
            {changes.length > 40 && (
              <ActionButton
                title="Next"
                glyph="ChevronRight"
                disabled={(page + 1) * 40 >= changes.length}
                onClick={() => setPage(page + 1)}
              />
            )}
            <span className="tm-space" />
            <ActionButton title="Cancel" onClick={close} />
            <ActionButton
              title={'Apply ' + changes.length + (changes.length === 1 ? ' rating' : ' ratings')}
              glyph="Check"
              className="tm-write"
              disabled={!changes.length}
              onClick={apply}
            />
          </footer>
        </>
      )}
    </Modal>
  );
}
