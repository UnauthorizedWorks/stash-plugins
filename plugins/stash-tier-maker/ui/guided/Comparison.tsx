import { createElement } from '@shared/stash';
import { stashCard } from '../board/CandidateCard';
import { type Kind, titleOf } from '../model';
import { blindCard } from '../rankings/TierBadge';

import { CardLinks } from './CardLinks';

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
      <CardLinks className="tm-versus">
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
