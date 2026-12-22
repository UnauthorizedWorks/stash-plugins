import { libraryIcon } from '../browser/controls';
import { createElement, useLayoutEffect, useRef, useState } from '../stash';
import { ruleText } from './labels';
import { filterEntityKeys, nativeField } from './rules';
import { type FilterRule, type FilterSource } from './types';

export function scopeChip(scope: NonNullable<FilterSource['scope']>) {
  const title =
    (scope.kind === 'studio' ? 'Studio' : 'Performer') +
    ' tracker for ' +
    scope.name +
    (scope.kind === 'studio' && scope.descendants ? ' including sub-studios' : '');
  return (
    <span className="vf-scope" key="scope" title={title} aria-label={title}>
      {libraryIcon(scope.kind, 15)}
      <span>{scope.name}</span>
      {libraryIcon('lock', 13)}
    </span>
  );
}

export function FilterBar({
  rules,
  source,
  open,
  apply,
  action,
  disabled,
}: {
  rules: FilterRule[];
  source: FilterSource;
  open: (key?: string) => void;
  apply: (rules: FilterRule[]) => void;
  action?: { label: string; run: () => void };
  disabled: boolean;
}) {
  const ref = useRef(null);
  const [limit, setLimit] = useState(0);
  const labels = rules.map((r) => ruleText(source.fields.find((f) => f.key === r.field) || nativeField, r));
  const size = JSON.stringify([source.scope, labels, action?.label]);
  // Measure every chip offscreen, including those currently collapsed into +N.
  useLayoutEffect(() => {
    const el = ref.current;
    const measure = () => {
      const [trigger, ...chips] = Array.from(el.querySelector('.vf-measure').children) as HTMLElement[];
      const actionWidth = action ? chips.pop()!.offsetWidth + 6 : 0;
      const more = chips.pop()!.offsetWidth;
      const fixed = source.scope ? chips.shift()!.offsetWidth + 6 : 0;
      let used = trigger.offsetWidth + fixed + actionWidth,
        n = 0;
      for (const chip of chips) {
        used += chip.offsetWidth + 6;
        if (used + (n + 1 < chips.length ? more + 6 : 0) > el.clientWidth) break;
        n++;
      }
      setLimit(n);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    observer.observe(el.querySelector('.vf-measure'));
    return () => observer.disconnect();
  }, [size]);
  function row(n: number, measure = false) {
    return [
      <button
        type="button"
        key="filters"
        disabled={disabled}
        aria-haspopup="dialog"
        className={'vf-btn vf-trigger' + (rules.length ? ' vf-active' : '')}
        onClick={() => open()}
      >
        {libraryIcon('filter')}Filters{!!rules.length && <span>{rules.length}</span>}
      </button>,
      source.scope && scopeChip(source.scope),
      ...labels.slice(0, n).map((text, index) => (
        <span key={rules[index].field} className="vf-chip">
          <button
            type="button"
            title={
              filterEntityKeys.includes(rules[index].field)
                ? source.fields.find((f) => f.key === rules[index].field)?.label + ' matching ' + text
                : text
            }
            disabled={disabled}
            className="vf-btn vf-chip-text"
            onClick={() => open(rules[index].field)}
          >
            {filterEntityKeys.includes(rules[index].field) && libraryIcon(rules[index].field, 15)}
            <span>{text}</span>
          </button>
          <button
            type="button"
            title={'Remove ' + text}
            aria-label={'Remove ' + text}
            disabled={disabled}
            className="vf-btn vf-chip-x"
            onClick={() => apply(rules.filter((_, i) => i !== index))}
          >
            {libraryIcon('close', 13)}
          </button>
        </span>
      )),
      (measure || rules.length > n) && (
        <button
          type="button"
          key="more"
          title={labels.slice(n).join('\n')}
          disabled={disabled}
          aria-label="Show all filters"
          className="vf-btn vf-more"
          onClick={() => open()}
        >
          {'+' + (measure ? rules.length : rules.length - n)}
        </button>
      ),
      action && (
        <button
          type="button"
          key="action"
          className="vf-btn vf-primary vf-filter-action"
          disabled={disabled}
          onClick={action.run}
        >
          {action.label}
        </button>
      ),
    ];
  }
  return (
    <div className="vf-bar" ref={ref}>
      {row(limit)}
      <div className="vf-measure" aria-hidden inert="">
        {row(rules.length, true)}
      </div>
    </div>
  );
}
