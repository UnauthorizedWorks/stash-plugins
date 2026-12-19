import { createElement } from '../stash';
import { GenderIcon, genderLabel } from './GenderIcon';

export function PickerGenders({
  genders,
  excluded,
  setExcluded,
}: {
  genders: string[];
  excluded: string[];
  setExcluded: (values: string[]) => void;
}) {
  const label = 'Performer genders',
    genderNoun = 'performers';
  return (
    <div className="sc-gender-toggles" role="group" aria-label={label}>
      {genders.map((g: string) => {
        const active = !excluded.includes(g);
        return (
          <button
            type="button"
            key={g}
            title={genderLabel(g)}
            aria-label={'Show ' + genderLabel(g) + ' ' + genderNoun}
            aria-pressed={active}
            className={'btn sc-gender-toggle' + (active ? ' is-active' : '')}
            onClick={() => setExcluded(active ? [...excluded, g] : excluded.filter((v: string) => v !== g))}
          >
            <GenderIcon gender={g} />
          </button>
        );
      })}
      <div className="sc-gender-shortcuts">
        {[true, false].map((enable) => {
          const title = (enable ? 'Enable' : 'Disable') + ' all genders';
          return (
            <button
              type="button"
              key={title}
              title={title}
              aria-label={title}
              className="sc-gender-shortcut"
              onMouseDown={(e) => e.preventDefault()}
              disabled={genders.every((g: string) => excluded.includes(g) !== enable)}
              onClick={() => setExcluded(enable ? [] : [...genders])}
            >
              <svg viewBox="0 0 24 24" width={18} height={18} aria-hidden>
                <circle
                  cx={12}
                  cy={12}
                  r={9}
                  fill={enable ? 'currentColor' : 'none'}
                  stroke="currentColor"
                  strokeWidth={2}
                />
              </svg>
            </button>
          );
        })}
      </div>
    </div>
  );
}
