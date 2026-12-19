import { errorText, type Kind } from './model';
import { sceneFields } from '@shared/cards';
import { gql, operation } from '@shared/requests';

export async function rpc(args: any, signal?: AbortSignal) {
  const result = await operation(args, signal);
  if (!result) throw new Error('No response from Tier Maker.');
  return result;
}

export const sceneCard = sceneFields + ' created_at last_played_at';
export const performerCard = `id name disambiguation image_path gender birthdate death_date favorite country rating100 created_at
  scene_count image_count gallery_count group_count o_counter tags{id name} urls stash_ids{endpoint stash_id}`;
export async function records(
  kind: Kind | 'studios' | 'tags',
  ids: string[],
  fields: string,
  signal?: AbortSignal,
  retryNamed = true,
): Promise<any[]> {
  if (!ids.length) return [];
  const key = 'find' + kind[0].toUpperCase() + kind.slice(1);
  const query = 'query($ids:[ID!]!){' + key + '(ids:$ids){' + kind + '{' + fields + '}}}';
  try {
    return (await gql(query, { ids }, signal))[key][kind].filter(Boolean);
  } catch (e) {
    if (signal?.aborted || !/not found|no rows|missing|does not exist/i.test(errorText(e))) throw e;
    if (ids.length === 1) return [];
    const missing = /^(scene|performer|studio|tag) with id (\d+) not found$/i.exec(errorText(e));
    if (retryNamed && missing && missing[1].toLowerCase() + 's' === kind && ids.includes(missing[2]))
      return records(
        kind,
        ids.filter((id) => id !== missing[2]),
        fields,
        signal,
        false,
      );
    const half = Math.floor(ids.length / 2);
    return [
      ...(await records(kind, ids.slice(0, half), fields, signal)),
      ...(await records(kind, ids.slice(half), fields, signal)),
    ];
  }
}

// Stash's performer play-count sort counts distinct play timestamps, including
// when two scenes share a timestamp. Cache only the resulting count.
