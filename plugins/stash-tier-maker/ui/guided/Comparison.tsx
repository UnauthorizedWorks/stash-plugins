import { api, createElement, useMemo } from '@shared/stash';
import { stashCard } from '../board/CandidateCard';
import { type Kind, titleOf } from '../model';
import { blindCard } from '../rankings/TierBadge';

// Use a local router for native links, including the scene scrubber's
// programmatic navigation to a timestamp. Never mutate Stash's own history.
function CardLinks({ children }: { children: React.ReactNode }) {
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
        className="tm-versus"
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

type Props = {
  kind: Kind;
  ids: string[];
  records: Map<string, any>;
  Native: React.ElementType;
  choose: (won: boolean) => void;
  ready: boolean;
};

export function Comparison({ kind, ids, records, Native, choose, ready }: Props) {
  const width = kind === 'performers' ? 244 : 344;
  return (
    <div className="tm-match" data-kind={kind}>
      <CardLinks>
        {ids.map((id) => {
          const record = records.get(id);
          const copy = record && { ...record, rating100: null, [blindCard]: true };
          return (
            <div key={id} className="tm-contender" aria-busy={!record}>
              {stashCard(kind, id, copy, Native, width, 1)}
            </div>
          );
        })}
      </CardLinks>
      <div className="tm-votes">
        {ids.map((id, i) => (
          <button
            key={id}
            type="button"
            className="tm-btn tm-primary"
            disabled={!ready}
            aria-keyshortcuts={i ? 'ArrowRight' : 'ArrowLeft'}
            aria-label={'Choose ' + titleOf(records.get(id), id)}
            onClick={() => choose(i === 0)}
          >
            {!i && <span aria-hidden>←</span>}
            {i ? 'Choose right' : 'Choose left'}
            {!!i && <span aria-hidden>→</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
