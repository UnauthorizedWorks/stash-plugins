import { imageOf, titleOf, type Kind } from '../model';
import { Boundary } from '@shared/cards';
import { createElement, React } from '@shared/stash';

export function stashCard(
  kind: Kind,
  id: string,
  record: any,
  Native: any,
  width: number,
  zoomIndex: number,
) {
  const image = imageOf(record);
  const fallback = (
    <a href={'/' + kind + '/' + id} className={'tm-card-fallback tm-card-' + kind}>
      {image && <img src={image} alt="" />}
      {record ? titleOf(record, id) : 'Loading…'}
    </a>
  );
  if (!record || record.missing || !Native) return fallback;
  return (
    <Boundary fallback={fallback}>
      <Native
        {...(kind === 'scenes'
          ? { scene: record, compact: false, zoomIndex, width }
          : { [kind.slice(0, -1)]: record, zoomIndex, cardWidth: width })}
      />
    </Boundary>
  );
}

// Candidate cards are expensive native components. A board scroll, drag marker
// or saving indicator does not change their contents.
export const CandidateCard = React.memo(function CandidateCard({ kind, id, record, Native }: any) {
  return stashCard(kind, id, record, Native, kind === 'performers' ? 172 : 238, 0);
});
