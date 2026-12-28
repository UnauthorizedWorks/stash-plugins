import { createElement, useEffect, useRef } from '@shared/stash';

export function EndlessScroll({ onMore }: { onMore: () => void }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = end.current;
    if (!target) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          onMore();
        }
      },
      { root: target.closest('.sc-main'), rootMargin: '0px 0px 600px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [onMore]);
  if (typeof IntersectionObserver === 'undefined')
    return (
      <button type="button" className="btn btn-secondary" onClick={onMore}>
        Load more scenes
      </button>
    );
  return <div ref={end} className="sc-scroll-end" aria-hidden="true" />;
}
