import { libraryIcon } from '@shared/browser';
import { artCache, artKey, artUrl, requestArt, type ArtSubject } from '@shared/browser/artwork';
import { createElement, React, useEffect, useState } from '@shared/stash';
import { forgetStudioLogo, requestStudioLogo } from './studioLogos';

type Props = { id: string; source: string; endpoint: string };

export const StudioLogo = React.memo(function StudioLogo({ id, source, endpoint }: Props) {
  const subject: ArtSubject = { kind: 'studio', id, endpoint };
  // null means the local lookup is still pending. An empty string is a
  // completed lookup without usable artwork, eligible for a StashDB fallback.
  function cachedLocal() {
    const hit = artCache.get(artKey(subject));
    return hit && hit.until > Date.now() ? artUrl(hit.record?.image_path) : null;
  }
  const [local, setLocal] = useState(cachedLocal);
  const [fallback, setFallback] = useState('');
  useEffect(
    function loadLocalLogo() {
      setLocal(cachedLocal());
      return requestArt([subject], () => setLocal(cachedLocal()));
    },
    [id, endpoint],
  );
  useEffect(
    function loadStashDBLogo() {
      if (local === '' && endpoint === 'https://stashdb.org/graphql')
        return requestStudioLogo(source, id, setFallback);
    },
    [id, source, endpoint, local],
  );

  function failed() {
    if (local) setLocal('');
    else {
      forgetStudioLogo(source, id);
      setFallback('');
    }
  }

  const src = local === '' ? fallback : local;
  return (
    <div className="sc-studio-logo" aria-hidden>
      {src ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={failed} />
      ) : (
        libraryIcon('studio', 18)
      )}
    </div>
  );
});
