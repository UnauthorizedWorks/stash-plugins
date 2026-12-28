import { rpc } from '../api';
import { thumbnailUrl } from './metadata';

type Listener = (url: string) => void;
type Lookup = { source: string; id: string; listeners: Set<Listener>; started: boolean };

const cached = new Map<string, string>();
const waiting = new Map<string, Lookup>();
let running = false;

const svgPrefix = 'data:image/svg+xml;base64,';

function logoUrl(value: unknown) {
  if (typeof value !== 'string') return '';
  if (/^studio-logos\/[\w-]+\.(jpe?g|png|webp|gif|avif)$/i.test(value))
    return thumbnailUrl({ thumbnail: value });
  // SVG is only displayed in an isolated image, never inserted as markup.
  if (!value.startsWith(svgPrefix)) return '';
  const encoded = value.slice(svgPrefix.length);
  return encoded.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(encoded) ? value : '';
}

// The backend owns downloads and retry timing. Only retain successful file
// paths here, and let subsequent pages join requests already in progress.
async function drain() {
  while (waiting.size) {
    const batch: Lookup[] = [];
    for (const job of waiting.values()) {
      if (batch.length && job.source !== batch[0].source) continue;
      job.started = true;
      batch.push(job);
      if (batch.length === 8) break;
    }
    const source = batch[0].source;
    const ids = batch.map((job) => job.id);
    const result = await rpc('studio_logos', { source, ids }).catch((): null => null);
    for (const { id, listeners } of batch) {
      const key = `${source}:${id}`;
      waiting.delete(key);
      const url = logoUrl(result?.logos?.[id]);
      if (!url) continue;
      if (!url.startsWith(svgPrefix)) {
        cached.set(key, url);
        while (cached.size > 512) cached.delete(cached.keys().next().value);
      }
      for (const notify of listeners) notify(url);
    }
  }
  running = false;
}

export function requestStudioLogo(source: string, id: string, notify: Listener) {
  const key = `${source}:${id}`;
  const url = cached.get(key);
  if (url) {
    notify(url);
    return;
  }
  if (!waiting.has(key)) waiting.set(key, { source, id, started: false, listeners: new Set() });
  const job = waiting.get(key);
  job.listeners.add(notify);
  if (!running) {
    running = true;
    queueMicrotask(drain);
  }
  return () => {
    job.listeners.delete(notify);
    if (!job.started && !job.listeners.size) waiting.delete(key);
  };
}

export function forgetStudioLogo(source: string, id: string) {
  cached.delete(`${source}:${id}`);
}
