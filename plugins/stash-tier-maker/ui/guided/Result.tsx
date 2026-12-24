import { createElement, Fragment } from '@shared/stash';
import { ActionButton } from '../controls';
import { imageOf, score, titleOf, type Kind } from '../model';
import { TierBadge } from '../rankings/TierBadge';
import { Manual } from './Manual';
import { destination, gaps, refine, type Destination } from './position';
import { RankPreview } from './RankPreview';
import type { Search } from './search';
import { type Step } from './session';
import type { useListRanks } from './useListRanks';

type Props = {
  kind: Kind;
  search: Search;
  subject: any;
  detail: boolean;
  list?: { id: string; name: string };
  lists: ReturnType<typeof useListRanks>;
  Native: React.ElementType;
  step: Step;
  advance: (next: Step) => void;
  confirm: (target: Destination) => void;
};

export function Result(props: Props) {
  const { subject, search, step, detail, confirm, advance } = props;
  const { tier, choices } = step.result;
  const target = destination(search, tier, step.slot);
  const { value, unchanged } = target;
  const option = search.tiers[tier];
  const src = imageOf(subject);
  const action = search.current < 0 ? 'Place in ' : 'Move to ';
  const text = unchanged
    ? 'Keep current placement'
    : action + option.name + (detail ? ' and rate ' + score(value) : '');
  const comparisons = step.picks.filter((p) => p.won !== null).length;
  const { next, range } = refine(search, tier, step.picks);
  const canPick = search.rows[tier].positions.length > 0;
  const manual = step.manual && canPick;
  return (
    <>
      <div className="tm-recommendation">
        <div className="tm-guide-item">
          {src && <img src={src} alt="" />}
          <div>
            <strong>{subject ? titleOf(subject, search.item) : 'Loading…'}</strong>
            <p>
              {comparisons} {comparisons === 1 ? 'comparison' : 'comparisons'}
              {choices.length === 2 &&
                '. Close call between ' + choices.map((i) => search.tiers[i].name).join(' and ')}
              {choices.length > 2 && '. ' + choices.length + ' possible tiers'}
            </p>
          </div>
        </div>
        <div className="tm-guide-summary">
          {choices.length > 1 ? (
            <span className="tm-guide-tier-select">
              <TierBadge tier={option} />
              <select
                aria-label="Choose tier"
                className="form-control"
                value={tier}
                onChange={(e) => {
                  const to = Number(e.target.value);
                  advance({
                    picks: step.picks,
                    result: { tier: to, choices },
                    slot: gaps(search, to, step.picks).slot,
                    manual: step.manual,
                  });
                }}
              >
                {choices.map((i) => (
                  <option key={i} value={i}>
                    {search.tiers[i].name}
                  </option>
                ))}
              </select>
            </span>
          ) : (
            <TierBadge tier={option} />
          )}
          {!unchanged && (
            <span className="tm-proposed">
              Proposed rating <strong>{score(value)}</strong>
            </span>
          )}
        </div>
        <RankPreview {...props} target={target} />
        <div className="tm-guide-actions">
          {next && (
            <ActionButton
              title="Refine position"
              onClick={() =>
                advance({ picks: step.picks, result: step.result, question: next, manual: step.manual })
              }
            />
          )}
          {canPick && (
            <ActionButton
              title={manual ? 'Hide tier' : 'Place manually'}
              aria-expanded={!!manual}
              onClick={() => advance({ ...step, manual: !manual })}
            />
          )}
          <button type="button" className="tm-btn tm-primary" onClick={() => confirm(target)}>
            {text}
          </button>
        </div>
      </div>
      {manual && <Manual key={option.id} {...props} conflict={range.conflict} />}
    </>
  );
}
