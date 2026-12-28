import { createElement, useMemo } from '@shared/stash';
import { libraryIcon } from '@shared/browser';
import { LibraryArt } from '@shared/browser/LibraryArt';
import { useOptionPicker } from '@shared/filters/useOptionPicker';
import { trackerArt, type TrackerProfile } from './trackerArt';

type Tracker = TrackerProfile & {
  id: string;
  source: string;
  descendants: boolean;
};

export function TrackerPicker({
  trackers,
  sources,
  selected,
  onChange,
}: {
  trackers: Tracker[];
  sources: { id: string; name: string; endpoint: string }[];
  selected?: Tracker;
  onChange: (id: string) => void;
}) {
  function artwork(item: Tracker) {
    const subject = trackerArt(item, sources.find((s) => s.id === item.source)?.endpoint);
    return subject ? <LibraryArt small glyph={item.kind} subjects={[subject]} /> : libraryIcon(item.kind, 19);
  }
  const choices = useMemo(
    () =>
      trackers.map((item) => {
        const source = sources.length > 1 && sources.find((s) => s.id === item.source)?.name;
        const type =
          item.kind === 'performer' ? 'Performer' : item.descendants ? 'Studio + sub-studios' : 'Studio';
        const detail = source ? type + ' · ' + source : type;
        return { key: item.id, label: item.name + ' ' + detail, item, detail };
      }),
    [trackers, sources],
  );
  const { open, input, list, option, options } = useOptionPicker('trackers', choices, ({ key }) => {
    if (key !== selected?.id) onChange(key);
  });
  return (
    <div className="vf-tracker sc-tracker-picker">
      <label htmlFor="sc-view-tracker">Tracker</label>
      <div className="sc-tracker-field">
        <span>{open || !selected ? libraryIcon('search') : artwork(selected)}</span>
        <input
          {...input}
          id="sc-view-tracker"
          type="search"
          aria-label="Tracker"
          data-focus={!selected || undefined}
          value={open ? input.value : selected?.name || ''}
          onFocus={(event) => event.currentTarget.select()}
          placeholder={open ? 'Search performers and studios…' : 'Choose a tracker…'}
        />
        {libraryIcon('down', 15)}
      </div>
      {open && (
        <div {...list} className="vf-fields sc-tracker-options" aria-label="Trackers">
          {options.map((entry, i) => (
            <div {...option(entry, i)} key={entry.key}>
              {artwork(entry.item)}
              <span>
                {entry.item.name}
                <span>{entry.detail}</span>
              </span>
              {entry.key === selected?.id && libraryIcon('check')}
            </div>
          ))}
          {!options.length && <small role="status">No matching trackers</small>}
        </div>
      )}
    </div>
  );
}
