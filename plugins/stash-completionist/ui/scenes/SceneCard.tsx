import { icon, iconButton } from '../icons';
import { sceneDuration, thumbnailUrl } from './metadata';
import { Boundary } from '@shared/cards';
import { createElement, Fragment, React } from '@shared/stash';
import { groupKey } from './useGroupFolds';

export const SceneCard = React.memo(function SceneCard({
  scene,
  id,
  local,
  native: Native,
  selected,
  setSelected,
  review,
  setDetails,
  setNotice,
}: any) {
  const metadata = scene.metadata;
  const group = scene.studio_group || scene.coappearance_group;
  const anchor = JSON.stringify([group && groupKey(group), scene.source, scene.id]);
  const details = () => setDetails(scene);
  const toggle = () =>
    setSelected((ids: string[]) => (ids.includes(id) ? ids.filter((key) => key !== id) : [...ids, id]));
  const thumb = thumbnailUrl(scene);
  const fallback = (
    <div className="scene-card card sc-remote">
      <button className="sc-image-button" onClick={details} aria-label={`Details: ${scene.title}`}>
        {thumb ? (
          <img src={thumb} loading="lazy" referrerPolicy="no-referrer" alt="" />
        ) : (
          <div className="sc-no-image">
            {scene.image_error ? 'Thumbnail unavailable' : 'No cached thumbnail'}
          </div>
        )}
      </button>
      <div className="card-body">
        <div className="sc-card-title-row">
          <button className="sc-title" onClick={details} title={scene.title}>
            {scene.title}
          </button>
          <span className="sc-duration" title="Duration">
            {sceneDuration(metadata.duration)}
          </span>
        </div>
        <div className="sc-card-meta-row">
          <span className="sc-release-date">{scene.date || 'Undated'}</span>
          {!scene.studio_group && metadata.studio?.name && (
            <span className="sc-studio" title={metadata.studio.name}>
              <svg viewBox="0 0 24 24" width={16} height={16} fill="currentColor" aria-hidden>
                <path d="M3 5h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm16 4 4-3v12l-4-3z" />
              </svg>
              <span>{metadata.studio.name}</span>
            </span>
          )}
        </div>
        <p className="sc-cast">{metadata.performers?.map((p: any) => p.performer.name).join(', ')}</p>
        {scene.available && <a href={`/scenes/${scene.local_ids[0]}`}>Open in Stash</a>}
      </div>
    </div>
  );
  return (
    <article className={`sc-card ${selected ? 'sc-selected' : ''}`} data-sc-anchor={anchor}>
      {setSelected && !scene.available && (
        <input
          type="checkbox"
          className="form-control card-check mousetrap sc-card-select"
          checked={selected}
          title={`Select ${scene.title}`}
          aria-label={`Select ${scene.title}`}
          onChange={toggle}
        />
      )}
      {scene.available && Native && local ? (
        <Boundary
          fallback={fallback}
          onError={(message: string) => setNotice('Native card unavailable: ' + message)}
        >
          <Native scene={local} compact={false} zoomIndex={1} width={340} />
        </Boundary>
      ) : (
        fallback
      )}
      <div className="sc-card-actions">
        {scene.available ? (
          <span className="sc-owned" title="Available" aria-label="Available">
            {icon('check')}
          </span>
        ) : (
          <>
            {iconButton(
              'heart',
              scene.preference === 'wishlisted' ? 'Remove from wishlist' : 'Wishlist',
              () => review(scene.preference === 'wishlisted' ? 'unreviewed' : 'wishlisted', [id]),
              scene.preference === 'wishlisted',
            )}
            {iconButton(
              'ban',
              scene.preference === 'ignored' ? 'Stop ignoring' : 'Ignore',
              () => review(scene.preference === 'ignored' ? 'unreviewed' : 'ignored', [id]),
              scene.preference === 'ignored',
            )}
          </>
        )}
        {iconButton('info', 'Scene details', details)}
      </div>
    </article>
  );
});
