import { filterEntityKeys } from '@shared/filters';
import { records } from '../api';
import { useEffect, useState } from '@shared/stash';

export function useNativeLabels(base: any) {
  const [names, setNames] = useState(new Map());
  useEffect(() => {
    if (!base || base.AND || base.OR || base.NOT) return;
    const controller = new AbortController();
    for (const field of filterEntityKeys) {
      const key = field + 's',
        raw = base[key];
      if (!Array.isArray(raw?.value)) continue;
      const ids = [...raw.value, ...(Array.isArray(raw.excludes) ? raw.excludes : [])].map(String);
      if (!ids.length) continue;
      records(key as any, ids, 'id name', controller.signal)
        .then((rows) => {
          if (!controller.signal.aborted)
            setNames((prev: Map<string, string>) => {
              const next = new Map(prev);
              for (const row of rows) next.set(field + ':' + row.id, row.name);
              return next;
            });
        })
        .catch(() => {}); // Deleted entities stay removable by ID.
    }
    return () => controller.abort();
  }, [base]);
  return names;
}
