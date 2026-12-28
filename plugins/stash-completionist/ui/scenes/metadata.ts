export const safeUrl = (url: string) => {
  try {
    return ['http:', 'https:'].includes(new URL(url).protocol) ? url : undefined;
  } catch {
    return undefined;
  }
};
export function remoteUrl(endpoint: string | undefined, kind: 'performer' | 'studio' | 'scene', id: string) {
  if (!id || !endpoint || !safeUrl(endpoint)) return;
  const url = new URL(endpoint);
  const base = url.pathname.replace(/\/graphql\/?$/, '').replace(/\/$/, '');
  url.pathname = `${base}/${kind}s/${encodeURIComponent(id)}`;
  url.search = '';
  url.hash = '';
  return url.href;
}

export const thumbnailUrl = (scene: any) =>
  scene.thumbnail
    ? `/plugin/stash-completionist/assets/thumbnails/${scene.thumbnail}`
    : safeUrl(scene.image_url);

export function sceneDuration(value: any) {
  if (value == null || !Number.isFinite(Number(value)) || Number(value) <= 0) return '';
  const seconds = Math.floor(Number(value));
  const minutes = Math.floor(seconds / 60);
  return seconds >= 3600
    ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
    : `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}
