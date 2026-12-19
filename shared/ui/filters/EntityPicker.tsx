import { libraryIcon } from '../browser/controls';
import { createElement, pluginId, useEffect, useState } from '../stash';
import { filterClose, filterSearch } from './controls';
import { GenderIcon } from './GenderIcon';
import { PickerGenders } from './PickerGenders';
import { changeSelection } from './rules';
import type { FilterField, FilterRule, FilterSource } from './types';

type EntityPickerProps = {
  source: FilterSource;
  rule: FilterRule;
  change: (next: FilterRule) => void;
  field: FilterField;
  cache: Map<string, any>;
  menu: React.RefObject<HTMLDivElement>;
  back: () => void;
};

export function EntityPicker({ source, rule, change, field, cache, menu, back }: EntityPickerProps) {
  const [query, setQuery] = useState(''),
    [hidden, setHidden] = useState<string[]>([]),
    [page, setPage] = useState(1);
  const [data, setData] = useState(null as any),
    [error, setError] = useState(''),
    [attempt, retry] = useState(0);
  const key = field.key;
  // Legacy studio rules select a subtree implicitly. Expand only in the picker,
  // and persist explicit children only if the user actually edits the selection.
  if (data?.tree && source.expandStudio) rule = source.expandStudio(rule, data.tree);
  const selection = [...rule.value, ...(rule.exclude || [])];
  const chosen = new Set(selection.map((v) => v.id));
  const search = (s: string) => {
    // When the list opens upward, keep the search input still as results narrow.
    if (data && !menu.current.style.height)
      menu.current.style.height = menu.current.getBoundingClientRect().height + 'px';
    setQuery(s);
    setPage(1);
    setData(null);
  };
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError('');
    const timer = setTimeout(
      async () => {
        try {
          const result = await source.lookup(key, query.trim(), hidden, page, signal, cache);
          if (!signal.aborted)
            setData((prev: any) => ({
              ...result,
              page,
              items: page === 1 ? result.items : [...prev.items, ...result.items],
            }));
        } catch (e) {
          if (!signal.aborted) setError(e.message);
        }
      },
      query && page === 1 ? 150 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, query, hidden, page, attempt, source.revision]);
  const rows = data?.items || [];
  const more = () => {
    if (data?.more && data.page === page) setPage(page + 1);
  };
  const move = (row: any, side: 'value' | 'exclude' | 'remove') => {
    const tree = data?.tree;
    const items =
      tree && tree.byId.has(row.id) ? tree.branch(row.id).map((id: string) => tree.byId.get(id)) : [row];
    change(changeSelection(rule, items, side));
    menu.current.querySelector('input')?.focus({ preventScroll: true });
  };
  const selected = (list: any[], negative: boolean) =>
    list.map((row) => (
      <div key={row.id} className="vf-option">
        <span className={negative ? 'vf-minus' : 'vf-plus'} title={negative ? 'Excluded' : 'Included'}>
          {negative ? '−' : libraryIcon('check')}
        </span>
        <span className="vf-name">{row.name}</span>
        {(key !== 'studio' || data?.tree) && filterClose('Remove ' + row.name, () => move(row, 'remove'))}
      </div>
    ));
  const available = rows.filter((row: any) => !chosen.has(row.id));
  return (
    <div
      className="vf-picker"
      ref={menu}
      id={pluginId + '-entity-picker'}
      role="dialog"
      aria-label={'Choose ' + field.label}
      popover="manual"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.nativeEvent?.isComposing) return;
        e.preventDefault();
        e.stopPropagation();
        back();
      }}
    >
      {filterSearch(
        'Search ' + (key === 'performer' ? 'performers' : field.label.toLowerCase()),
        query,
        search,
      )}
      {key === 'performer' && (
        <PickerGenders
          genders={source.genders}
          excluded={hidden}
          setExcluded={(list: string[]) => {
            setHidden(list);
            search(query);
          }}
        />
      )}
      {selection.length > 0 && (
        <div className="vf-pinned">
          {selected(rule.value, false)}
          {selected(rule.exclude || [], true)}
        </div>
      )}
      <div
        className="vf-results"
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) more();
        }}
      >
        {available.map((row: any) => (
          <div className="vf-option" key={row.id} style={{ paddingLeft: Math.min(row.depth || 0, 5) * 14 }}>
            <button
              type="button"
              aria-label={'Include ' + row.name}
              className="vf-btn vf-quiet vf-include"
              onClick={() => move(row, 'value')}
            >
              <span className="vf-plus">+</span>
              <span className="vf-name">
                {row.gender && <GenderIcon gender={row.gender} />}
                {row.name}
                {row.disambiguation && ' (' + row.disambiguation + ')'}
              </span>
              {row.total != null && (
                <small className={row.detailClass}>{row.detail || row.total.toLocaleString()}</small>
              )}
            </button>
            {!field.noExclude && (
              <button
                type="button"
                title={'Exclude ' + row.name}
                aria-label={'Exclude ' + row.name}
                className="vf-btn vf-quiet vf-minus"
                onClick={() => move(row, 'exclude')}
              >
                −
              </button>
            )}
          </div>
        ))}
        {error ? (
          <div role="alert">
            {error}{' '}
            <button type="button" className="vf-btn" onClick={() => retry(attempt + 1)}>
              Retry
            </button>
          </div>
        ) : !data || page !== data.page ? (
          <small role="status">Loading…</small>
        ) : data.more ? (
          <button type="button" className="vf-btn vf-quiet" onClick={more}>
            Show more
          </button>
        ) : (
          !available.length && <small>No more matches</small>
        )}
      </div>
      {source.limit && (rule.value.length > source.limit || rule.exclude?.length > source.limit) && (
        <div role="alert">{'Choose up to ' + source.limit + ' items per list.'}</div>
      )}
    </div>
  );
}
