import { createElement, React, useEffect, useRef, useState } from '../stash';
import { artCache, artKey, artUrl, requestArt, type ArtSubject } from './artwork';
import { libraryIcon } from './controls';

export function mosaicPieces(subjects: ArtSubject[], limit: number, failed: Set<string>) {
  const seen = new Set<string>(),
    pieces = [];
  for (const x of subjects) {
    const record = artCache.get(artKey(x))?.record;
    const url = artUrl(record?.image_path);
    const src = failed.has(url) ? '' : url;
    if (x.kind === 'tag' && !src) continue;
    const key = record ? x.kind + ':' + record.id : artKey(x);
    if (seen.has(key)) continue;
    seen.add(key);
    pieces.push({ key, kind: x.kind, src, name: record?.name || x.name || '' });
    if (pieces.length === limit) break;
  }
  return pieces;
}

// Observe all visible rows together so both panes can share a single batch.
let artObserver: IntersectionObserver | undefined;
const observedArt = new WeakMap<Element, () => void>();
function observeArt(node: Element, load: () => void) {
  if (typeof IntersectionObserver === 'undefined') {
    load();
    return;
  }
  artObserver ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries)
        if (entry.isIntersecting) {
          artObserver!.unobserve(entry.target);
          observedArt.get(entry.target)?.();
          observedArt.delete(entry.target);
        }
    },
    { rootMargin: '240px' },
  );
  observedArt.set(node, load);
  artObserver.observe(node);
  return () => {
    artObserver!.unobserve(node);
    observedArt.delete(node);
  };
}

// A single studio branch may contain hundreds of IDs. Only fetch the first
// few subjects, continuing past missing tags and aliases as results arrive.
export function artworkBatch(subjects: ArtSubject[], limit: number, failed: Set<string>) {
  const batch: ArtSubject[] = [],
    seen = new Set<string>();
  for (const x of subjects) {
    const key = artKey(x),
      cached = artCache.get(key);
    const record = cached?.record,
      url = artUrl(record?.image_path);
    if (!cached || cached.until <= Date.now()) batch.push(x);
    if (x.kind !== 'tag' || (url && !failed.has(url))) {
      seen.add(record ? x.kind + ':' + record.id : key);
    }
    if (seen.size >= limit || batch.length >= limit) break;
  }
  return batch;
}

type ArtProps = { subjects?: ArtSubject[]; small: boolean; glyph: string };
export const LibraryArt = React.memo(function LibraryArt({ subjects = [], small, glyph }: ArtProps) {
  const ref = useRef(null),
    failed = useRef(new Set<string>());
  const [visible, setVisible] = useState(false),
    [revision, update] = useState(0);
  const limit = small ? 2 : 4;
  useEffect(() => observeArt(ref.current, () => setVisible(true)), []);
  useEffect(() => {
    if (!visible) return;
    const batch = artworkBatch(subjects, limit, failed.current);
    if (batch.length) return requestArt(batch, () => update((n: number) => n + 1));
  }, [visible, subjects, limit, revision]);
  const pieces = mosaicPieces(subjects, limit, failed.current);
  return (
    <span ref={ref} className={'lb-art' + (small ? ' lb-mini' : '')} data-count={pieces.length} aria-hidden>
      {pieces.length
        ? pieces.map(({ key, kind, src, name }) => (
            <span key={key} className={'lb-piece lb-' + kind}>
              {src ? (
                <img
                  src={src}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  draggable={false}
                  onError={() => {
                    failed.current.add(src);
                    update((n: number) => n + 1);
                  }}
                />
              ) : name ? (
                name
                  .trim()
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((w: string) => Array.from(w)[0])
                  .join('')
                  .toUpperCase()
              ) : (
                libraryIcon(kind)
              )}
            </span>
          ))
        : [
            <span key="default" className="lb-piece">
              {libraryIcon(glyph)}
            </span>,
          ]}
    </span>
  );
});
