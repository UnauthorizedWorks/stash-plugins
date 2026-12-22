import { libraryIcon } from '../browser/controls';
import type { Folder } from '../browser/model';
import { listNoun } from '../browser/labels';
import {
  createElement,
  Fragment,
  pluginId,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from '../stash';
import { filterClose } from './controls';
import { EntityPicker } from './EntityPicker';
import { FieldPicker, remainingFields } from './FieldPicker';
import { scopeChip } from './FilterBar';
import { FilterDialog } from './FilterDialog';
import { ruleText } from './labels';
import { folderSelector } from './NameDialog';
import { RuleInput, incompleteHint, selectionLabel } from './RuleInput';
import {
  cleanRule,
  emptyRule,
  fieldOps,
  filterIdentity,
  nativeField,
  opLabel,
  presenceOp,
  shortViewName,
} from './rules';
import { type FilterField, type FilterRule, type FilterSource } from './types';
import { useFilterDropdown } from './useFilterDropdown';

type Creation = {
  title: string;
  kind?: string;
  folders: Folder[];
  folder: string;
  tracker?: (reset: () => void, hasRules: boolean) => React.ReactNode;
  needsTracker?: boolean;
  submit: (name: string, folder: string, rules: FilterRule[]) => void;
};

export function FilterEditor({
  source,
  rules,
  focus,
  apply,
  close,
  error,
  create,
  currentName,
  busy = false,
}: {
  source: FilterSource;
  rules: FilterRule[];
  focus?: string;
  apply?: (next: FilterRule[], suggested?: string) => void;
  close: () => void;
  error?: string;
  create?: Creation;
  currentName?: string;
  busy?: boolean;
}) {
  const [draft, setDraft] = useState(rules);
  const [customName, setCustomName] = useState(null as string | null),
    [folder, setFolder] = useState(create?.folder || ''),
    [adopt, setAdopt] = useState(false);
  const ready = !create?.needsTracker;
  const fields = new Map(source.fields.map((f) => [f.key, f]));
  const fieldFor = (key: string) => fields.get(key) || nativeField;
  const [picker, setPicker] = useState(focus && fieldFor(focus).type === 'entity' ? focus : '');
  const [count, setCount] = useState(''),
    [target, setTarget] = useState(focus);
  const body = useRef(null),
    cache = useMemo(() => new Map(), []);
  const available = remainingFields(source.fields, draft);
  const normalized = draft.map((r: FilterRule) => {
    const field = fieldFor(r.field);
    if (
      field.type === 'entity' &&
      source.limit &&
      (r.value.length > source.limit || (r.exclude || []).length > source.limit)
    )
      return null;
    return cleanRule(field, r);
  });
  const incomplete = draft.find((_: FilterRule, i: number) => !normalized[i]);
  const valid = ready && !incomplete;
  const suggestion = ready ? shortViewName(source.suggest(normalized.filter(Boolean))) : '';
  const name = customName ?? suggestion;
  const offer =
    !create &&
    valid &&
    !!suggestion &&
    (currentName ? currentName !== suggestion : filterIdentity(normalized) !== filterIdentity(rules));
  const canSubmit = valid && !busy && (!create || !!name.trim());
  const previewKey = valid ? JSON.stringify(normalized) : '';
  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController(),
      { signal } = controller;
    setCount('Counting…');
    const timer = setTimeout(async () => {
      try {
        const total = await source.preview(normalized, signal);
        if (!signal.aborted)
          setCount(total.toLocaleString() + ' matching ' + source.noun + (total === 1 ? '' : 's'));
      } catch {
        if (!signal.aborted) setCount('Count unavailable');
      }
    }, 280);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [previewKey, source.revision, ready]);
  useLayoutEffect(() => {
    const el = body.current;
    const row = Array.from(el.querySelectorAll('[data-rule]')).find(
      (x: any) => x.dataset.rule === target,
    ) as HTMLElement;
    const input =
      el.querySelector('[data-focus]') ||
      row?.querySelector('.vf-values input,.vf-value select,.vf-value button') ||
      row?.querySelector('.vf-operator') ||
      (!draft.length && !window.matchMedia('(pointer:coarse)').matches
        ? el.querySelector('.vf-add input')
        : null);
    input?.focus({ preventScroll: true });
    (row || input)?.scrollIntoView?.({ block: 'nearest' });
  }, [picker, target, ready]);
  const back = () => setPicker('');
  // Escape returns to the value button. Clicking or tabbing away keeps the new focus.
  function dismissPicker() {
    setPicker('');
    setTarget('');
  }
  const [entityAnchor, entityMenu] = useFilterDropdown('entity', picker, dismissPicker);
  function pick(f: FilterField, replace?: string) {
    const next = emptyRule(f);
    setDraft(replace ? draft.map((r: FilterRule) => (r.field === replace ? next : r)) : [...draft, next]);
    setTarget(f.key);
    setPicker(f.type === 'entity' ? f.key : '');
  }
  function remove(key?: string) {
    setDraft(key ? draft.filter((r: FilterRule) => r.field !== key) : []);
    setPicker('');
    setTarget('');
  }
  const done = () => {
    if (!canSubmit) return;
    if (create) create.submit(name.trim(), folder, normalized);
    else apply!(normalized, offer && adopt ? suggestion : undefined);
  };
  return (
    <FilterDialog
      title={
        create?.title ||
        (source.noun ? source.noun[0].toUpperCase() + source.noun.slice(1) + ' filters' : 'Filters')
      }
      busy={busy}
      close={close}
      error={error}
      back={picker ? back : null}
      clearFilters={draft.length > 1 ? () => remove() : undefined}
    >
      <div
        className="vf-body"
        ref={body}
        inert={busy ? '' : undefined}
        onKeyDown={(e) => {
          const target = e.target as HTMLElement;
          if (
            !e.nativeEvent?.isComposing &&
            e.key === 'Enter' &&
            target.tagName === 'INPUT' &&
            !['search', 'checkbox'].includes((target as HTMLInputElement).type)
          ) {
            e.preventDefault();
            done();
          }
          const results = target.closest('.vf-results');
          if (!results || !['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
          const buttons = Array.from(results.querySelectorAll<HTMLElement>('button:enabled'));
          const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
          const next = buttons[buttons.indexOf(target) + step];
          e.preventDefault();
          (next || target.closest('.vf-picker')?.querySelector('input'))?.focus();
        }}
      >
        {create && (
          <div className="vf-creation">
            {create.tracker?.(() => {
              setDraft([]);
              setPicker('');
              setTarget('');
              cache.clear();
            }, !!draft.length)}
            <label>
              Name
              <input
                value={name}
                maxLength={120}
                placeholder={ready ? 'Name' : 'Choose a tracker for a suggestion'}
                onChange={(e) => setCustomName(e.target.value)}
              />
            </label>
            {folderSelector(create.folders, create.kind, folder, setFolder)}
            {ready && customName !== null && (
              <div className="vf-auto">
                <button
                  type="button"
                  title={suggestion}
                  className="vf-btn vf-quiet"
                  onClick={() => setCustomName(null)}
                >
                  Use suggested name
                </button>
                <span>{suggestion}</span>
              </div>
            )}
          </div>
        )}
        {!create && source.scope && <div className="vf-context">{scopeChip(source.scope)}Tracker</div>}
        {ready && (
          <div className="vf-rules">
            {draft.map((r: FilterRule) => {
              const field = fieldFor(r.field),
                locked = field.type === 'locked',
                entity = field.type === 'entity';
              const change = (next: FilterRule) =>
                setDraft(draft.map((old: FilterRule) => (old === r ? next : old)));
              const opList = fieldOps(field);
              return (
                <div key={r.field} data-rule={r.field} className="vf-rule">
                  <div className={'vf-line' + (locked ? ' vf-locked' : '')}>
                    {locked ? (
                      <span>
                        {ruleText(field, r)}
                        <small>Read only</small>
                      </span>
                    ) : (
                      <>
                        <select
                          value={r.field}
                          disabled={!available.length}
                          aria-label={'Change field ' + field.label}
                          onChange={(e) => pick(fieldFor(e.target.value), r.field)}
                        >
                          {[field, ...available].map((f) => (
                            <option key={f.key} value={f.key}>
                              {f.label}
                            </option>
                          ))}
                        </select>
                        {opList.length === 1 ? (
                          <span className="vf-fixed">{opLabel(field, r.op)}</span>
                        ) : (
                          <select
                            className="vf-operator"
                            value={r.op}
                            aria-label={field.label + ' comparison'}
                            onChange={(e) => change({ ...r, op: e.target.value })}
                          >
                            {opList.map((op) => (
                              <option key={op} value={op}>
                                {opLabel(field, op)}
                              </option>
                            ))}
                          </select>
                        )}
                        <div className="vf-value">
                          {!presenceOp(r.op) &&
                            (entity ? (
                              <button
                                type="button"
                                ref={picker === r.field ? entityAnchor : undefined}
                                title={ruleText(field, r)}
                                onKeyDown={(e) => {
                                  if (e.key === 'ArrowDown' && picker !== r.field) {
                                    e.preventDefault();
                                    e.currentTarget.click();
                                  }
                                }}
                                aria-haspopup="dialog"
                                aria-controls={picker === r.field ? pluginId + '-entity-picker' : undefined}
                                aria-label={'Choose ' + field.label}
                                aria-expanded={picker === r.field}
                                className="vf-btn vf-field"
                                onClick={() => {
                                  setTarget(r.field);
                                  setPicker(picker === r.field ? '' : r.field);
                                }}
                              >
                                <span>{selectionLabel(r)}</span>
                                {libraryIcon('down', 14)}
                              </button>
                            ) : (
                              <RuleInput rule={r} field={field} change={change} />
                            ))}
                        </div>
                      </>
                    )}
                    {filterClose('Remove ' + field.label, () => remove(r.field))}
                  </div>
                  {picker === r.field && entity && (
                    <EntityPicker
                      source={source}
                      rule={r}
                      change={change}
                      field={field}
                      cache={cache}
                      menu={entityMenu}
                      back={back}
                    />
                  )}
                </div>
              );
            })}
            {!!available.length && <FieldPicker fields={available} pick={pick} onOpen={dismissPicker} />}
          </div>
        )}
        {offer && (
          <div className="vf-suggestion">
            {currentName ? (
              <label>
                <input type="checkbox" checked={adopt} onChange={(e) => setAdopt(e.target.checked)} />
                <span>
                  Use suggested name on save<strong>{suggestion}</strong>
                </span>
              </label>
            ) : (
              <span>
                Suggested name<strong>{suggestion}</strong>
              </span>
            )}
          </div>
        )}
      </div>
      <div className="vf-footer">
        <span role="status">
          {!ready ? '' : incomplete ? incompleteHint(fieldFor(incomplete.field), incomplete) : count}
        </span>
        <button type="button" disabled={busy} className="vf-btn vf-quiet" onClick={close}>
          Cancel
        </button>
        <button type="button" disabled={!canSubmit} className="vf-btn vf-primary" onClick={done}>
          {create ? 'Create ' + listNoun : 'Apply'}
        </button>
      </div>
    </FilterDialog>
  );
}
