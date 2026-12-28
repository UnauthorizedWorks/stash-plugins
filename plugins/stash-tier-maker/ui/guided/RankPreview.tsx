import { createElement } from '@shared/stash';
import type { Kind } from '../model';
import { listPosition, previewRanks, type Destination } from './position';
import type { Search } from './search';
import type { Step } from './session';
import { listName, type useListRanks } from './useListRanks';

type Props = {
  kind: Kind;
  search: Search;
  step: Step;
  target: Destination;
  detail: boolean;
  list?: { id: string; name: string };
  lists: ReturnType<typeof useListRanks>;
};

function Rank({ name, rank, total }: { name: string; rank: number; total: number }) {
  return (
    <span className="tm-guide-rank" title={name}>
      <strong>
        #{rank.toLocaleString()} of {total.toLocaleString()}
      </strong>
      <span>{name}</span>
    </span>
  );
}

export function RankPreview({ kind, search, step, target, detail, list, lists }: Props) {
  const { overall, total, filtered, matches } = previewRanks(
    search,
    step.result.tier,
    step.slot,
    target.index,
  );
  const rating = detail && !target.unchanged ? target.value : undefined;
  // A detail placement may change the rating and take the item out of
  // the chosen list. Only pin a saved rank if it still applies.
  const saved = (lists.lists ?? [])
    .filter((row) => !row.accepts || row.accepts(rating))
    .map((row) => ({ ...row, rank: listPosition(row.positions, overall) }))
    .sort(
      (a, b) =>
        Number(b.id === list?.id) - Number(a.id === list?.id) ||
        a.rank - b.rank ||
        b.population - a.population,
    )
    .map((row) => <Rank key={row.id} name={listName(row)} rank={row.rank} total={row.population} />);
  return (
    <div className="tm-guide-ranks" aria-live="polite">
      <Rank name="This tier" rank={target.index + 1} total={target.count} />
      <Rank name={'All ' + kind} rank={overall} total={total} />
      {!detail && list && <Rank name={list.name} rank={filtered} total={matches} />}
      {saved.slice(0, 2)}
      {saved.length > 2 && (
        <details>
          <summary>
            {saved.length - 2} more {saved.length === 3 ? 'list' : 'lists'}
          </summary>
          <div>{saved.slice(2)}</div>
        </details>
      )}
      {lists.failed && (
        <button type="button" className="btn btn-link" onClick={lists.retry}>
          Retry unavailable lists
        </button>
      )}
    </div>
  );
}
