import { useUnloadWarning } from '@shared/hooks';
import { api, createElement, Fragment, useLayoutEffect, useRef, useState } from '@shared/stash';
import { orderedRequest } from '../board/useBoardSession';
import { Guide } from '../guided/Guide';
import { errorText, label } from '../model';
import { placeFromDetail, type ComparisonList, type DetailItem } from './place';
import type { Placement } from './ranks';
import { TierMenu } from './TierMenu';

type PickerProps = DetailItem & { placement: Placement; refresh: (placement?: Placement) => void };

export function TierPicker({ kind, item, rating100, placement, refresh }: PickerProps) {
  const client = api.libraries.Apollo?.useApolloClient?.();
  const marker = useRef<HTMLSpanElement>(null);
  const [rating, setRating] = useState<Element>();
  const [saving, setSaving] = useState(false);
  const [guide, setGuide] = useState<DetailItem>();
  const [error, setError] = useState('');
  useUnloadWarning(saving);
  const current = placement.tiers.find((t) => t.id === placement.tier);
  const action =
    (current ? 'Move ' : 'Place ') +
    label(kind).toLowerCase() +
    ' at the end of a tier and update its Stash rating. Undo keeps the rating.';

  // RatingSystem has no item ID. Locate only this detail panel's controls.
  useLayoutEffect(() => {
    const node = marker.current;
    setRating(
      kind === 'scenes'
        ? node.closest('.scene-tabs')?.querySelector('.scene-toolbar-group')
        : node
            .closest(kind === 'studios' ? '.studio-head' : '.performer-head')
            ?.querySelector('.quality-group'),
    );
  }, [kind]);

  async function change(
    tier: string | null,
    before?: string | null,
    initial = placement,
    list?: ComparisonList,
  ) {
    if (saving || (before === undefined && tier === placement.tier)) return;
    const subject = guide ?? { kind, item, rating100 };
    setGuide(undefined);
    setSaving(true);
    setError('');
    try {
      const { next, value, warning } = await orderedRequest(() =>
        placeFromDetail(subject, initial, tier, before, list),
      );
      if (warning) setError(warning);
      if (value !== undefined && client) {
        // The verified write uses fetch. Notify Stash's native stars without
        // reloading the player or replacing a more recent manual edit.
        const { cache } = client;
        const id = cache.identify({ __typename: label(kind), id: item });
        if (id)
          cache.modify({
            id,
            fields: { rating100: (old: number | null) => (old === subject.rating100 ? value : old) },
          });
      }
      refresh(next);
    } catch (e) {
      setError(errorText(e));
      refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <span ref={marker} hidden />
      {rating &&
        api.ReactDOM.createPortal(
          <TierMenu
            id={'tm-tier-' + kind + '-' + item}
            tiers={placement.tiers}
            current={current}
            action={action}
            saving={saving}
            change={change}
            guide={() => setGuide({ kind, item, rating100 })}
          />,
          rating,
        )}
      {guide && (
        <Guide
          kind={kind}
          item={item}
          close={() => setGuide(undefined)}
          confirm={({ move }, search, list) =>
            change(
              move.tier,
              move.anchor,
              {
                rev: search.rev,
                tiers: search.tiers,
                tier: search.tiers[search.current]?.id ?? null,
              },
              list,
            )
          }
        />
      )}
      {error && (
        <div role="alert" className="alert alert-danger">
          {error}
        </div>
      )}
    </>
  );
}
