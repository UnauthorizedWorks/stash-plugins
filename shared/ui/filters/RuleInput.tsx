import { createElement } from '../stash';
import { filterTime } from './rules';
import { type FilterField, type FilterRule } from './types';

type RuleInputProps = {
  field: FilterField;
  rule: FilterRule;
  change: (next: FilterRule) => void;
};

export function RuleInput({ field, rule, change }: RuleInputProps) {
  const values = field.options;
  if (field.type === 'choice') {
    return (
      <div className="vf-choices">
        {Object.keys(values).map((v) => {
          const active = rule.value.includes(v);
          return (
            <button
              type="button"
              key={v}
              aria-pressed={active}
              className={'vf-btn ' + (active ? 'vf-active' : '')}
              onClick={() =>
                change({
                  ...rule,
                  value: active ? rule.value.filter((x: string) => x !== v) : [...rule.value, v],
                })
              }
            >
              {values[v]}
            </button>
          );
        })}
      </div>
    );
  }
  if (field.type === 'flag')
    return (
      <select
        aria-label={field.label}
        value={String(rule.value)}
        onChange={(e) => change({ ...rule, value: e.target.value === 'true' })}
      >
        <option value="true">Yes</option>
        <option value="false">No</option>
      </select>
    );
  const time = field.type === 'duration',
    range = rule.op === 'BETWEEN';
  function input(k: 'value' | 'value2') {
    const value = rule[k],
      label = field.label + (range ? (k === 'value' ? ' from' : ' to') : ' value');
    return (
      <input
        value={time && typeof value === 'number' ? filterTime(value) : (value ?? '')}
        type={['number', 'date'].includes(field.type) ? field.type : 'text'}
        min={field.type === 'number' ? field.min || 0 : undefined}
        max={field.max}
        maxLength={300}
        placeholder={time ? 'm:ss' : field.type === 'number' ? (field.max === 100 ? '1–100' : '0') : 'Value'}
        title={time ? 'Seconds, m:ss or h:mm:ss' : label}
        aria-label={label}
        onChange={(e) => change({ ...rule, [k]: e.target.value })}
      />
    );
  }
  return (
    <div className={'vf-values' + (range ? ' vf-range' : '')}>
      {input('value')}
      {range && input('value2')}
    </div>
  );
}

export function incompleteHint(field: FilterField, rule: FilterRule) {
  if (rule.op === 'BETWEEN') return 'Enter both ends of the range, lowest first';
  if (field.type === 'duration') return 'Use seconds, m:ss or h:mm:ss';
  if (field.key === 'rating100') return 'Enter a rating from 1 to 100';
  if (field.type === 'entity') return 'Choose a ' + field.key;
  if (field.type === 'choice') return 'Choose at least one option';
  if (field.type === 'date') return 'Enter a valid date';
  if (field.type === 'number') return 'Enter a whole number of 0 or more';
  if (field.type === 'search') return 'Enter a search term';
  return 'Enter a value for ' + field.label;
}

export function selectionLabel(r: FilterRule) {
  const included = r.value.length,
    excluded = r.exclude?.length || 0;
  if (!included && !excluded) return 'Choose…';
  if (included + excluded === 1) return included ? r.value[0].name : 'Except ' + r.exclude![0].name;
  return [included && included + ' included', excluded && excluded + ' excluded'].filter(Boolean).join(', ');
}
