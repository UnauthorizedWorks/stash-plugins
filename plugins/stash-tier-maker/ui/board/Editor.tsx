import { ActionButton } from '../controls';
import { removedTiers, type BoardSettings, type Draft } from '../settings/draft';
import { score, type Kind, type Tier, uid } from '../model';
import { createElement } from '@shared/stash';

export function addTier(tiers: Tier[], i: number) {
  const high = i ? tiers[i - 1].low - 1 : 100;
  const cur = tiers[i],
    low = Math.floor((high + cur.low + 1) / 2);
  return [
    ...tiers.slice(0, i),
    { name: cur.name + '+', color: cur.color, low, id: uid() },
    ...tiers.slice(i),
  ];
}

type Props = {
  kind: Kind;
  saved: BoardSettings;
  draft: Draft;
  update: (next: Draft) => void;
  focus: (tier: string) => void;
  active?: string;
};

export function Editor({ kind, saved, draft, update, focus, active }: Props) {
  const { boards, settings, destinations } = draft;
  const tiers = boards[kind];
  const labels = settings.labels[kind];
  const dest = destinations[kind] ?? {};
  const missing = removedTiers(saved, draft, kind);

  function set(rows: Tier[], next = labels) {
    update({
      ...draft,
      boards: { ...boards, [kind]: rows },
      settings: { ...settings, labels: { ...settings.labels, [kind]: next } },
    });
  }
  function changeLabel(id: string, value: string) {
    const next = { ...labels };
    if (value) next[id] = value;
    else delete next[id];
    set(tiers, next);
  }
  const change = (i: number, fields: Partial<Tier>) =>
    set(tiers.map((r, j) => (i === j ? { ...r, ...fields } : r)));
  const swap = (i: number, j: number) =>
    set(tiers.map((t, k) => ({ ...tiers[k === i ? j : k === j ? i : k], low: t.low })));
  function remove(i: number) {
    const copy = tiers.filter((_, k) => k !== i);
    if (i === tiers.length - 1) copy[i - 1] = { ...copy[i - 1], low: 1 };
    const next = { ...labels };
    delete next[tiers[i].id];
    set(copy, next);
    focus(copy[Math.min(i, copy.length - 1)].id);
  }
  return (
    <div className="tm-tier-fields">
      <div className="tm-tier-columns" aria-hidden="true">
        <span />
        <span>Tier name</span>
        <span>Short name</span>
        <span>Rating range</span>
      </div>
      {tiers.map((t: Tier, i: number) => {
        const high = i ? tiers[i - 1].low - 1 : 100;
        return (
          <div
            className="tm-edit-tier"
            key={t.id}
            data-active={active === t.id || undefined}
            onFocus={() => focus(t.id)}
            onClick={() => focus(t.id)}
          >
            <input
              className="form-control"
              value={t.color}
              onChange={(e) => change(i, { color: e.target.value })}
              type="color"
              aria-label={'Color ' + t.name}
            />
            <input
              className="form-control"
              value={t.name}
              onChange={(e) => change(i, { name: e.target.value })}
              aria-label={'Tier name ' + (i + 1)}
              maxLength={120}
            />
            <input
              className="form-control"
              type="text"
              value={labels[t.id] ?? ''}
              placeholder="Short name"
              aria-label={'Short name for ' + t.name}
              maxLength={120}
              onChange={(e) => changeLabel(t.id, e.target.value)}
            />
            <div className="tm-tier-range">
              <input
                className="form-control"
                value={String(t.low / 10)}
                onChange={(e) => change(i, { low: Math.round(Number(e.target.value) * 10) })}
                type="number"
                step={0.1}
                min={0.1}
                max={10}
                disabled={i === tiers.length - 1}
                aria-label={'Minimum ' + t.name}
              />
              <span>{'– ' + score(high)}</span>
            </div>
            <div className="tm-tier-actions">
              <ActionButton
                title={'Add above ' + t.name}
                glyph="Plus"
                disabled={high <= t.low}
                compact
                onClick={(e) => {
                  e.stopPropagation();
                  const added = addTier(tiers, i);
                  set(added);
                  focus(added[i].id);
                }}
              />
              <ActionButton
                title={'Move ' + t.name + ' up'}
                glyph="ChevronUp"
                disabled={!i}
                compact
                onClick={() => swap(i, i - 1)}
              />
              <ActionButton
                title={'Move ' + t.name + ' down'}
                glyph="ChevronDown"
                disabled={i === tiers.length - 1}
                compact
                onClick={() => swap(i, i + 1)}
              />
              <ActionButton
                title={'Remove ' + t.name}
                glyph="Trash"
                className="tm-danger"
                disabled={tiers.length === 1}
                compact
                onClick={(e) => {
                  e.stopPropagation();
                  remove(i);
                }}
              />
            </div>
          </div>
        );
      })}
      {missing.map((t: Tier) => (
        <label key={t.id}>
          {'Move ' + saved.counts[kind][t.id] + ' cards from ' + t.name + ' to'}
          <select
            className="form-control"
            value={dest[t.id] || ''}
            onChange={(e) =>
              update({
                ...draft,
                destinations: { ...destinations, [kind]: { ...dest, [t.id]: e.target.value } },
              })
            }
          >
            {[['', 'Choose a tier'], ...tiers.map((v: Tier) => [v.id, v.name])].map(([id, text]) => (
              <option key={id} value={id}>
                {text}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
}
