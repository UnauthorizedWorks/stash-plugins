import { Boundary, useNativeCard } from '@shared/cards';
import { createElement, useEffect, useState } from '@shared/stash';
import { performerCard, records, rpc, sceneCard, studioCard } from '../api';
import { ActionButton } from '../controls';
import { kinds, label, type Kind, type Tier } from '../model';
import { Ribbon, previewTier } from './Ribbon';
import type { CardTier, Layout, Sample } from './settings';

const fields = { scenes: sceneCard, performers: performerCard, studios: studioCard };

async function samples(kind: Kind, signal: AbortSignal) {
  const { items }: { items: { id: string; tier: string }[] } = await rpc({ op: 'cardSamples', kind }, signal);
  const rows = await records(
    kind,
    items.map((item) => item.id),
    fields[kind],
    signal,
  );
  const byId = new Map(rows.map((item) => [item.id, item]));
  const result: Sample[] = [];
  for (const { id, tier } of items) {
    const record = byId.get(id);
    if (record) result.push({ record, tier, rank: result.length + 1 });
  }
  return result;
}

function Fictional({ tier, kind }: { tier: CardTier; kind: Kind }) {
  const titles = { scenes: 'Midnight at the Palms', performers: 'Eden West', studios: 'Dusk Pictures' };
  return (
    <div className="card tm-fictional">
      <div className="tm-sunset">
        {kind === 'scenes' && <span>4K 39:40</span>}
        <Ribbon tier={tier} rating100={87} />
      </div>
      <strong>{titles[kind]}</strong>
      <small>Sample {label(kind).toLowerCase()}</small>
    </div>
  );
}

type Props = {
  kind: Kind;
  select?: (kind: Kind) => void;
  tiers: Tier[];
  labels: Record<string, string>;
  editingTier?: string;
  values: Layout;
};

export function Preview({ kind, select, tiers, labels, values, editingTier }: Props) {
  const [items, setItems] = useState<Sample[]>();
  const [index, setIndex] = useState(0);
  const Native = useNativeCard(label(kind) + 'Card');
  useEffect(() => {
    const controller = new AbortController();
    samples(kind, controller.signal)
      .catch((): Sample[] => [])
      .then((data) => {
        if (!controller.signal.aborted) setItems(data);
      });
    return () => controller.abort();
  }, [kind]);

  // Keep the chosen library card mounted while trying any tier's name and color.
  const item = items?.[index];
  const tier = tiers.find((t) => t.id === (editingTier ?? item?.tier)) || tiers[0];
  const card = { ...tier, short: labels[tier.id], appearance: values, rank: item?.rank ?? 23 };
  const fallback = <Fictional tier={card} kind={kind} />;
  const record = item && { ...item.record, [previewTier]: card };
  const count = items?.length || 0;
  const move = (delta: number) => setIndex((index + delta + count) % count);
  return (
    <section className={'tm-example tm-example-' + kind} aria-label="Card preview">
      <div className="tm-example-toolbar">
        <ActionButton
          compact
          glyph="ChevronLeft"
          title="Previous card"
          disabled={count < 2}
          onClick={() => move(-1)}
        />
        {select ? (
          <select
            aria-label="Preview card type"
            className="form-control"
            value={kind}
            onChange={(e) => select(e.target.value as Kind)}
          >
            {kinds.map((k) => (
              <option value={k} key={k}>
                {label(k)}s
              </option>
            ))}
          </select>
        ) : (
          <strong>{label(kind)} preview</strong>
        )}
        <ActionButton
          compact
          glyph="ChevronRight"
          title="Next card"
          disabled={count < 2}
          onClick={() => move(1)}
        />
      </div>
      <div className="tm-preview-card" {...{ inert: '' }}>
        {record && Native ? (
          <Boundary key={record.id} fallback={fallback}>
            <Native
              {...(kind === 'scenes'
                ? { scene: record, width: 338, compact: false }
                : { [kind.slice(0, -1)]: record, cardWidth: kind === 'performers' ? 204 : 338 })}
              zoomIndex={0}
            />
          </Boundary>
        ) : items ? (
          fallback
        ) : (
          <span role="status">Loading…</span>
        )}
      </div>
    </section>
  );
}
