import { sceneFields } from '@shared/cards';
import { operation } from '@shared/requests';

export async function rpc(op: string, args: any = {}, signal?: AbortSignal) {
  const result = await operation({ op, ...args }, signal);
  if (
    result == null ||
    (op === 'dashboard' &&
      !['sources', 'trackers', 'views', 'jobs'].every((key) => Array.isArray(result[key]))) ||
    (op === 'browse' &&
      (!Array.isArray(result.scenes) || !result.counters || !Number.isInteger(result.total))) ||
    (['jobs', 'sources', 'facets'].includes(op) && !Array.isArray(result))
  ) {
    throw new Error(`Stash returned an incomplete ${op} response.`);
  }
  return result;
}

// Only replay reads. A timed-out save or job submission may already have succeeded.
export function loadCollection(
  op: 'dashboard' | 'browse',
  args: any,
  loaded: (data: any) => void,
  failed: (message: string) => void,
) {
  let cancelled = false,
    retryTimer: ReturnType<typeof setTimeout>;
  let controller: AbortController;
  const attempt = async (retries: number) => {
    controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      op === 'dashboard' && args.include_counts === false ? 10000 : 60000,
    );
    let data;
    try {
      data = await rpc(op, args, controller.signal);
    } catch (e: any) {
      if (cancelled) return;
      const transient = !e.status || e.status >= 500 || e.status === 408 || e.status === 429;
      if (transient && retries < 2) {
        retryTimer = setTimeout(() => attempt(retries + 1), 400 * (retries + 1));
      } else {
        failed(controller.signal.aborted ? 'Stash took too long to respond.' : e.message);
      }
      return;
    } finally {
      clearTimeout(timeout);
    }
    if (!cancelled) loaded(data);
  };
  attempt(0);
  return () => {
    cancelled = true;
    clearTimeout(retryTimer);
    controller.abort();
  };
}

export const LOCAL_SCENES = `query($ids:[Int!],$perPage:Int!){findScenes(scene_ids:$ids,filter:{per_page:$perPage}){scenes{${sceneFields}}}}`;
