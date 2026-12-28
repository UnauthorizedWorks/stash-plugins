import { createElement, Fragment } from '@shared/stash';
import { ActionButton } from '../controls';
import { change, layout, type Layout, type Scope, type Settings } from './settings';

type Props = { settings: Settings; scope: Scope; update: (next: Settings) => void };

export function Controls({ settings, scope, update }: Props) {
  const values = layout(settings, scope);
  const local = scope !== 'defaults' && settings.overrides[scope];
  const set = (key: keyof Layout, value: Layout[keyof Layout]) => update(change(settings, scope, key, value));
  const reset = (key: keyof Layout, title: string) =>
    local &&
    Object.hasOwn(local, key) && (
      <ActionButton
        title={'Use shared ' + title.toLowerCase()}
        glyph="Undo"
        compact
        className="tm-inherit"
        onClick={() => update(change(settings, scope, key))}
      />
    );

  function select(key: 'style' | 'position', title: string, choices: Record<string, string>) {
    return (
      <div>
        <div className="tm-control-name">
          <label htmlFor={'tm-' + key}>{title}</label>
          {reset(key, title)}
        </div>
        <select
          id={'tm-' + key}
          className="form-control"
          value={values[key]}
          onChange={(e) => set(key, e.target.value as Layout[typeof key])}
        >
          {Object.entries(choices).map(([v, name]) => (
            <option key={v} value={v}>
              {name}
            </option>
          ))}
        </select>
      </div>
    );
  }
  function toggle(key: 'tier' | 'rating' | 'rank', title: string) {
    return (
      <div className="tm-control-name">
        <label>
          <input type="checkbox" checked={values[key]} onChange={(e) => set(key, e.target.checked)} />
          {title}
        </label>
        {reset(key, title)}
      </div>
    );
  }
  function range(
    key: 'spacing' | 'size' | 'text' | 'opacity' | 'angle' | 'tilt',
    title: string,
    min: number,
    max: number,
    step = 5,
  ) {
    return (
      <div className="tm-slider">
        <div className="tm-control-name">
          <label htmlFor={'tm-' + key}>{title}</label>
          {reset(key, title)}
          <output htmlFor={'tm-' + key}>
            {values[key]}
            {key === 'angle' || key === 'tilt' ? '°' : '%'}
          </output>
        </div>
        <input
          type="range"
          id={'tm-' + key}
          min={min}
          max={max}
          step={step}
          value={values[key]}
          onChange={(e) => set(key, e.target.valueAsNumber)}
        />
      </div>
    );
  }

  return (
    <>
      <div className="tm-selects">
        {select('style', 'Style', { stacked: 'Double Band', flag: 'Side Flag', split: 'Split Ribbon' })}
        {select('position', 'Position', {
          tl: 'Top left',
          tr: 'Top right',
          bl: 'Bottom left',
          br: 'Bottom right',
        })}
      </div>
      <div className="tm-toggles">
        {toggle('tier', 'Tier name')}
        {toggle('rating', 'Rating')}
        {toggle('rank', 'Overall rank')}
      </div>
      {range('spacing', 'Inset', 0, 100, 1)}
      {range('size', 'Ribbon size', 80, 140)}
      {range('text', 'Text size', 85, 125)}
      {values.style === 'flag' ? range('tilt', 'Tilt', 0, 20, 1) : range('angle', 'Angle', 20, 55, 1)}
      {range('opacity', 'Opacity', 45, 100)}
      <ActionButton
        title={scope === 'defaults' ? 'Reset layout' : 'Use shared layout'}
        glyph="Undo"
        disabled={scope !== 'defaults' && !Object.keys(local || {}).length}
        onClick={() => update(change(settings, scope))}
      />
    </>
  );
}
