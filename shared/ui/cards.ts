import { React, api, pluginId, useEffect, useState } from './stash';

export const sceneFields = `id title code details director urls date production_date rating100 o_counter organized interactive interactive_speed resume_time play_duration play_count
  files{id path size mod_time duration width height video_codec audio_codec frame_rate bit_rate fingerprints{type value}}
  paths{screenshot preview stream webp vtt sprite funscript interactive_heatmap caption}
  scene_markers{id title seconds primary_tag{id name}} galleries{id title files{path} folder{path}}
  studio{id name image_path} groups{group{id name front_image_path} scene_index} tags{id name}
  performers{id name disambiguation gender favorite image_path} stash_ids{endpoint stash_id}`;

export function useNativeCard(key: string) {
  const [ready, setReady] = useState(!!api.components?.[key]);
  useEffect(() => {
    let live = true;
    // Stash 0.32 exposes StudioCard via the lazy Studios module.
    const load = api.loadableComponents?.[key] ?? (key === 'StudioCard' && api.loadableComponents?.Studios);
    if (load && api.utils?.loadComponents)
      Promise.resolve(api.utils.loadComponents([load]))
        .then(() => {
          if (live) setReady(true);
        })
        .catch(() => {});
    return () => {
      live = false;
    };
  }, [key]);
  return ready && api.components?.[key];
}

export class Boundary extends React.Component<{
  fallback: React.ReactNode;
  children: React.ReactNode;
  onError?: (message: string) => void;
}> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    console.error('[' + pluginId + '] Native card failed', error);
    this.props.onError?.(error.message);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
