import { libraryIcon } from '@shared/browser/controls';
import { libraryCollator } from '@shared/browser/model';
import { createElement, Fragment, useState } from '@shared/stash';
import { ActionButton } from '../controls';
import type { Kind } from '../model';
import type { Search } from './search';
import { listName, type ListRank, type useListRanks } from './useListRanks';

type Props = {
  kind: Kind;
  search: Search;
  lists: ReturnType<typeof useListRanks>;
  choose: (list?: ListRank) => void;
  close: () => void;
};

function hasOpponents(row: ListRank) {
  return row.positions.length > 0 && (!row.accepts || row.accepts());
}

export function detailScope(search: Search, lists: Props['lists']) {
  // Empty boards skip the lookup entirely. A failed lookup still needs a retry button.
  if (!search.rows.some((row) => row.positions.length) || lists.verified?.length === 0) return 'pick';
  if (!lists.lists) return 'loading';
  return lists.failed || lists.lists.some(hasOpponents) ? 'pick' : 'all';
}

export function ScopePicker({ kind, search, lists, choose, close }: Props) {
  const [query, setQuery] = useState('');
  const count = lists.verified?.length ?? search.rows.reduce((n, row) => n + row.positions.length, 0);
  const choices = (lists.lists ?? [])
    .filter(hasOpponents)
    .sort((a, b) => libraryCollator.compare(listName(a), listName(b)));
  const filter = choices.length > 8 ? query.trim().toLowerCase() : '';
  const visible = choices.filter((row) => listName(row).toLowerCase().includes(filter));

  function option(name: string, opponents: number, row?: ListRank) {
    return (
      <button
        key={row?.id ?? 'all'}
        type="button"
        className="tm-btn"
        autoFocus={!row}
        onClick={() => choose(row)}
      >
        <span>{name}</span>
        <small>
          {opponents.toLocaleString()} {opponents === 1 ? 'opponent' : 'opponents'}
        </small>
        {libraryIcon('right', 15)}
      </button>
    );
  }
  return (
    <>
      <header>
        <h3>{count ? 'Choose a tier list' : 'No opponents available'}</h3>
        <ActionButton title="Cancel" onClick={close} />
      </header>
      {choices.length > 8 && (
        <input
          type="search"
          className="form-control"
          aria-label="Find a tier list"
          placeholder="Find a tier list"
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
        />
      )}
      <div className="tm-guide-scopes">
        {count > 0 && option('All ' + kind, count)}
        {visible.map((row) => option(listName(row), row.positions.length, row))}
        {filter && !visible.length && <p role="status">No matching tier lists</p>}
        {lists.failed && <ActionButton title="Retry unavailable lists" onClick={lists.retry} />}
        {!count && <ActionButton title="Return to direct placement" onClick={close} />}
      </div>
    </>
  );
}
