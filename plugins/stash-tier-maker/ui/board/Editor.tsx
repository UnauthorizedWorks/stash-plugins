import { ActionButton } from '../controls';
import { Modal } from '../Modal';
import { score, type Tier, uid } from '../model';
import { createElement, useState } from '@shared/stash';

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

export function Editor({ board, save, close }: any) {
  const [tiers, set] = useState(board.tiers),
    [dest, setDest] = useState<Record<string, string>>({});
  const change = (i: number, fields: any) =>
    set(tiers.map((r: Tier, j: number) => (i === j ? { ...r, ...fields } : r)));
  const swap = (i: number, j: number) =>
    set(tiers.map((t: Tier, k: number) => ({ ...tiers[k === i ? j : k === j ? i : k], low: t.low })));
  const missing = board.tiers.filter(
    (t: Tier) => board.rows[t.id].length && !tiers.some((v: Tier) => t.id === v.id),
  );
  const valid =
    tiers.every(
      (t: Tier, i: number) =>
        t.name.trim() && Number.isInteger(t.low) && t.low >= 1 && t.low < (i ? tiers[i - 1].low : 101),
    ) && missing.every((t: Tier) => tiers.some((v: Tier) => v.id === dest[t.id]));
  function remove(i: number) {
    const copy = tiers.filter((_: Tier, k: number) => k !== i);
    if (i === tiers.length - 1) copy[i - 1] = { ...copy[i - 1], low: 1 };
    set(copy);
  }
  return (
    <Modal title="Edit tiers" close={close} wide>
      <p>
        Add a tier above any row to split its range. Reordering keeps each card in its named tier. Saving
        clears move history.
      </p>
      {tiers.map((t: Tier, i: number) => {
        const high = i ? tiers[i - 1].low - 1 : 100;
        return (
          <div className="tm-edit-tier" key={t.id}>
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
            <ActionButton
              title={'Add above ' + t.name}
              glyph="Plus"
              disabled={high <= t.low}
              compact
              onClick={() => set(addTier(tiers, i))}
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
              onClick={() => remove(i)}
            />
          </div>
        );
      })}
      {missing.map((t: Tier) => (
        <label key={t.id}>
          {'Move ' + board.rows[t.id].length + ' cards from ' + t.name + ' to'}
          <select
            className="form-control"
            value={dest[t.id] || ''}
            onChange={(e) => setDest({ ...dest, [t.id]: e.target.value })}
          >
            {[['', 'Choose a tier'], ...tiers.map((v: Tier) => [v.id, v.name])].map(([id, text]) => (
              <option key={id} value={id}>
                {text}
              </option>
            ))}
          </select>
        </label>
      ))}
      {!valid && <p role="alert">Check tier names, descending cutoffs and destinations.</p>}
      <footer>
        <ActionButton title="Cancel" onClick={close} />
        <ActionButton
          title="Save tiers"
          glyph="Check"
          className="tm-primary"
          disabled={!valid}
          onClick={() => save({ tiers, destinations: dest })}
        />
      </footer>
    </Modal>
  );
}
