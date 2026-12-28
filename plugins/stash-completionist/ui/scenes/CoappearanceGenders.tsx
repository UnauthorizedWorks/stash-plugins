import { libraryIcon } from '@shared/browser';
import { GenderIcon, genderLabel } from '@shared/filters/GenderIcon';
import { useFilterDropdown } from '@shared/filters/useFilterDropdown';
import { createElement, useState } from '@shared/stash';

type Props = {
  labelPrefix?: string;
  emptyLabel?: string;
  genders: string[];
  selected: string[];
  onChange: (genders: string[]) => void;
};

export function CoappearanceGenders({
  genders,
  selected,
  onChange,
  labelPrefix = 'Co-performer',
  emptyLabel = 'Gender',
}: Props) {
  const [open, setOpen] = useState(false);
  const [anchor, menu] = useFilterDropdown('choices', open, () => setOpen(false));
  const options = [...new Set([...genders, ...selected])];
  const single = selected.length === 1 && selected[0];
  const label = selected.length ? selected.map(genderLabel).join(', ') : 'All genders';

  function toggle(value: string) {
    const next = new Set(selected);
    if (!value) next.clear();
    else if (!next.delete(value)) next.add(value);
    onChange(next.size === options.length ? [] : [...next].sort());
  }

  function navigate(event: React.KeyboardEvent) {
    if (!open) return;
    if (event.key === 'Escape') {
      setOpen(false);
      anchor.current.focus();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const items = Array.from<HTMLButtonElement>(menu.current.querySelectorAll('button'));
      const current = items.indexOf(document.activeElement as HTMLButtonElement);
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const start = current < 0 && delta < 0 ? 0 : current;
      items[(start + delta + items.length) % items.length].focus();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <div className="sc-group-genders" onKeyDown={navigate}>
      <button
        type="button"
        ref={anchor}
        className={'vf-btn' + (selected.length ? ' vf-active' : '')}
        aria-expanded={open}
        aria-label={labelPrefix + ' gender, ' + label}
        title={label}
        onClick={() => setOpen(!open)}
      >
        {single && <GenderIcon gender={single} />}
        <span>{single ? label : selected.length ? selected.length + ' genders' : emptyLabel}</span>
        {libraryIcon('down', 14)}
      </button>
      {open && (
        <div
          ref={menu}
          className="vf-fields sc-gender-options"
          popover="manual"
          role="group"
          aria-label={labelPrefix + ' genders'}
        >
          {['', ...options].map((value) => {
            const active = value ? selected.includes(value) : !selected.length;
            const name = value ? genderLabel(value) : 'All genders';
            return (
              <button
                type="button"
                key={value}
                className="vf-btn vf-quiet"
                aria-label={name}
                aria-pressed={active}
                onClick={() => toggle(value)}
              >
                {value && <GenderIcon gender={value} />}
                {name}
                {active && libraryIcon('check', 16)}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
