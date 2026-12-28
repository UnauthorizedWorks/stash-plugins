import { createElement, useEffect, useState } from '@shared/stash';
import { artCache, artKey, requestArt } from '@shared/browser/artwork';
import { remoteUrl } from '../scenes/metadata';
import { trackerArt, type TrackerProfile } from './trackerArt';

type Props = {
  tracker: TrackerProfile;
  source?: { name: string; endpoint: string };
};

export function TrackerLinks({ tracker, source }: Props) {
  const { kind, local_id, remote_id } = tracker;
  const remote = remoteUrl(source?.endpoint, kind, remote_id);
  const subject = trackerArt(tracker, source?.endpoint);
  const [, update] = useState(0);
  useEffect(() => {
    if (!subject?.endpoint) return;
    return requestArt([subject], () => update((n) => n + 1));
  }, [kind, local_id, remote_id, source?.endpoint]);
  const local = local_id || (subject && artCache.get(artKey(subject))?.record?.id);
  if (!remote && !local) return null;
  return (
    <div className="sc-tracker-links">
      {remote && source && (
        <div className="detail-item stash_ids">
          <span className="detail-item-title stash-ids">Stash IDs:</span>
          <span className="detail-item-value stash-ids">
            <ul className="pl-0">
              <li className="row no-gutters">
                <span className="stash-id-pill" data-endpoint={source.name}>
                  <span>{source.name}</span>
                  <a target="_blank" rel="noopener noreferrer" href={remote}>
                    {remote_id}
                  </a>
                </span>
              </li>
            </ul>
          </span>
        </div>
      )}
      {local && <a href={`/${kind}s/${encodeURIComponent(local)}`}>Open in Stash</a>}
    </div>
  );
}
