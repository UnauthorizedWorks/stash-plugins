import { browserPrefix } from '@shared/browser/settings';
import type { Collection } from '../useCollection';

export function sceneScope({ trackerId, viewId, grouping }: Collection) {
  return browserPrefix + 'scenes.' + JSON.stringify([trackerId, viewId, grouping?.kind || 'flat']);
}

// Keep navigation working in the current tab even if browser storage is disabled.
const fallback = new Map<string, string>();

export function readMemory(key: string) {
  try {
    return JSON.parse(fallback.get(key) ?? localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

export function writeMemory(key: string, value: unknown) {
  const json = JSON.stringify(value);
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, json);
    fallback.delete(key);
  } catch {
    fallback.set(key, json);
  }
}

export type Position = {
  query: string;
  top: number;
  rows: number;
  anchor?: string;
  offset?: number;
};

export function readPosition(key: string, query: string): Position | undefined {
  const saved = readMemory(key);
  if (
    saved?.query !== query ||
    !Number.isFinite(saved.top) ||
    saved.top <= 0 ||
    !Number.isSafeInteger(saved.rows) ||
    saved.rows < 1
  )
    return;
  return saved;
}
