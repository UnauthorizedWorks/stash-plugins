import { libraryIcon } from '../browser/controls';
import { createElement } from '../stash';
import { fieldIcon } from './controls';
import { type FilterField, type FilterRule } from './types';
import { useOptionPicker } from './useOptionPicker';

export function remainingFields(fields: FilterField[], rules: FilterRule[]) {
  const used = new Set(rules.map((r) => r.field));
  return fields.filter((f) => !used.has(f.key)).sort((a, b) => a.label.localeCompare(b.label));
}

export function FieldPicker({
  fields,
  pick,
  onOpen,
}: {
  fields: FilterField[];
  pick: (field: FilterField) => void;
  onOpen: () => void;
}) {
  const { open, options, input, list, option } = useOptionPicker('fields', fields, pick, onOpen);
  return (
    <div className="vf-add">
      {libraryIcon(open ? 'search' : 'plus', 16)}
      <input {...input} aria-label="Add filter" placeholder={open ? 'Find a filter…' : 'Add filter'} />
      {libraryIcon('down', 14)}
      {open && (
        <div {...list} className="vf-fields" aria-label="Available filters">
          {options.map((f, i) => (
            <div key={f.key} {...option(f, i)}>
              {libraryIcon(fieldIcon(f), 16)}
              {f.label}
            </div>
          ))}
          {!options.length && <small role="status">No matching filters</small>}
        </div>
      )}
    </div>
  );
}
