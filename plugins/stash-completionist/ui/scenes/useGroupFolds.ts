import { useMemo, useState } from '@shared/stash';
import { readMemory, writeMemory } from './sceneMemory';

export type SceneGroup = {
  source: string;
  id: string;
  name: string;
  counters: { k: number; m: number; n: number; total: number };
};
export type GroupedScene = { studio_group?: SceneGroup; coappearance_group?: SceneGroup };
export const groupKey = (group: SceneGroup) => group.source + ':' + group.id;
export type GroupFolds = ReturnType<typeof useGroupFolds>;

function readFolds(scope: string): { all: boolean; exceptions: Set<string> } {
  const saved = readMemory(scope + '.folds');
  if (
    typeof saved?.all === 'boolean' &&
    Array.isArray(saved.exceptions) &&
    saved.exceptions.every((key: unknown) => typeof key === 'string')
  )
    return { all: saved.all, exceptions: new Set<string>(saved.exceptions) };
  return { all: false, exceptions: new Set<string>() };
}

export function useGroupFolds(scope: string) {
  // A default and exceptions cover groups we haven't reached yet. Keep folds
  // while searching and sorting, independently of the saved view's filters.
  const [saved, setSaved] = useState({ scope: '', reset: 0, all: false, exceptions: new Set<string>() });
  return useMemo(() => {
    const { all, exceptions } = saved.scope === scope ? saved : readFolds(scope);
    function update(all: boolean, exceptions: Set<string>, reset: number) {
      writeMemory(scope + '.folds', all || exceptions.size ? { all, exceptions: [...exceptions] } : null);
      setSaved({ scope, reset, all, exceptions });
    }
    const collapsed = (key: string) => all !== exceptions.has(key);
    const allCollapsed = all && exceptions.size === 0;
    return {
      spec: all || exceptions.size ? { all, exceptions: [...exceptions] } : undefined,
      allCollapsed,
      reset: saved.reset,
      collapsed,
      toggle(key: string) {
        const next = new Set(exceptions);
        if (!next.delete(key)) next.add(key);
        update(all, next, saved.reset);
      },
      setAll(closed: boolean) {
        update(closed, new Set(), saved.reset + 1);
      },
    };
  }, [scope, saved]);
}
