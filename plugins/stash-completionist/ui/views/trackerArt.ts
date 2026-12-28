import { artEndpoint, type ArtSubject } from '@shared/browser';

export type TrackerProfile = {
  kind: 'performer' | 'studio';
  name: string;
  local_id?: string;
  remote_id: string;
};

// Existing remote trackers may predate automatic linking. Use the same
// batched local Stash lookup as saved-view covers until the next sync.
export function trackerArt(profile: TrackerProfile, source?: string): ArtSubject | undefined {
  const { kind, name, local_id, remote_id } = profile;
  if (local_id) return { kind, name, id: String(local_id) };
  const endpoint = source && artEndpoint(source);
  if (endpoint && remote_id) return { kind, name, id: remote_id, endpoint };
}
