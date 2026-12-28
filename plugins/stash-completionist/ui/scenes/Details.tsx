import { GenderIcon } from '@shared/filters';
import { Modal } from '../Modal';
import { safeUrl, sceneDuration, thumbnailUrl } from './metadata';
import { rpc } from '../api';
import { createElement, useEffect, useState } from '@shared/stash';

export function Details({ scene, source, close, showMatches, openCatalog }: any) {
  const [matches, setMatches] = useState<any[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!showMatches) return;
    const controller = new AbortController();
    rpc('matches', { source: scene.source, id: scene.id }, controller.signal)
      .then(setMatches)
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [showMatches, scene.source, scene.id]);
  function subject(kind: string, entity: any) {
    return openCatalog ? (
      <button className="sc-catalog-link" type="button" onClick={() => openCatalog(kind, entity)}>
        {entity.name}
      </button>
    ) : (
      entity.name
    );
  }
  const m = scene.metadata,
    thumb = thumbnailUrl(scene);
  let remote: string | undefined;
  if (source?.endpoint && safeUrl(source.endpoint)) {
    const url = new URL(source.endpoint);
    url.pathname =
      url.pathname.replace(/\/graphql\/?$/, '').replace(/\/$/, '') +
      '/scenes/' +
      encodeURIComponent(scene.id);
    url.search = '';
    url.hash = '';
    remote = url.href;
  }
  return (
    <Modal
      title={scene.title}
      subtitle={[m.studio?.name, scene.date].filter(Boolean).join(', ')}
      close={close}
      iconClose
      className="sc-scene-details"
    >
      {thumb && (
        <img className="sc-detail-image" src={thumb} loading="lazy" referrerPolicy="no-referrer" alt="" />
      )}
      <div className="sc-detail-summary">
        <div className="sc-detail-performers">
          {(m.performers || []).map((p: any) => (
            <span key={p.performer.id}>
              <GenderIcon gender={p.performer.gender} />
              {subject('performer', p.performer)}
            </span>
          ))}
        </div>
        <div className="sc-detail-facts">
          {openCatalog && m.studio && subject('studio', m.studio)}
          {!!matches.length && (
            <span>
              Tracked by <strong>{matches.map((t) => t.name).join(', ')}</strong>
            </span>
          )}
          {error && <span role="alert">{error}</span>}
          {m.code && (
            <span>
              {'Studio code: '}
              <strong>{m.code}</strong>
            </span>
          )}
          {sceneDuration(m.duration) && (
            <span>
              {'Duration: '}
              <strong>{sceneDuration(m.duration)}</strong>
            </span>
          )}
        </div>
      </div>
      <div className="sc-detail-body">
        <h4>Description:</h4>
        <p className="sc-detail-description">{m.details || 'No description.'}</p>
        {!!m.tags?.length && (
          <section className="sc-detail-tags">
            <h5>Tags:</h5>
            <div>
              {m.tags.map((t: any) => (
                <span key={t.id} className="sc-tag-pill">
                  {t.name}
                </span>
              ))}
            </div>
          </section>
        )}
        <div className="sc-toolbar sc-detail-links">
          {(scene.local_ids || []).map((id: string) => (
            <a className="btn btn-primary" key={id} href={`/scenes/${id}`}>
              Open local scene
            </a>
          ))}
          {remote && (
            <a
              href={remote}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary"
            >{`Open in ${source.name || 'StashBox'}`}</a>
          )}
          {(m.urls || [])
            .filter((u: any) => safeUrl(u.url))
            .map((u: any) => (
              <a
                key={u.url}
                href={u.url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary"
              >
                {new URL(u.url).hostname}
              </a>
            ))}
        </div>
      </div>
    </Modal>
  );
}
