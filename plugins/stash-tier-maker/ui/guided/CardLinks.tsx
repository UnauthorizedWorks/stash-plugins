import { api, createElement, useMemo } from '@shared/stash';

// Use a local router for native links, including the scene scrubber's
// programmatic navigation to a timestamp. Never mutate Stash's own history.
export function CardLinks({ children, className }: { children: React.ReactNode; className?: string }) {
  const { Router, useHistory } = api.libraries.ReactRouterDOM;
  const host = useHistory();
  const history = useMemo(() => {
    function open(to: string | object) {
      const href = typeof to === 'string' ? to : host.createHref(to);
      window.open(href, '_blank', 'noopener,noreferrer');
    }
    return { ...host, push: open, replace: open };
  }, [host]);
  return (
    <Router history={history}>
      <div
        className={className}
        onClick={(e) => {
          // Ordinary anchors (including fallback cards) have no router handler.
          const link = (e.target as Element).closest('a[href]');
          if (link && !e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
            e.preventDefault();
            history.push(link.getAttribute('href'));
          }
        }}
      >
        {children}
      </div>
    </Router>
  );
}
