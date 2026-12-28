import { useEffect, useState } from '@shared/stash';
import { rpc } from '../api';

type Config = {
  url: string;
  root: string;
  profile: number;
  auto: boolean;
  search: boolean;
};
type Options = { roots: string[]; profiles: { id: number; name: string }[] };
type Settings = { config: Config | null; eligible: number; options: Options | null };
const empty = { url: '', root: '', profile: 0, auto: false, search: false };

export function useWhisparr(refresh: () => Promise<unknown>, active: boolean, visible: boolean) {
  const [saved, setSaved] = useState<Settings | null>(null);
  const [draft, setDraft] = useState(empty);
  const [key, setKey] = useState('');
  const [options, setOptions] = useState<Options | null>(null);
  const [pending, setPending] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  function restore(settings: Settings) {
    setSaved(settings);
    setDraft(settings.config || empty);
    setKey('');
    setOptions(null);
  }
  useEffect(
    function loadSettings() {
      if (!visible || saved) return;
      setError('');
      const controller = new AbortController();
      rpc('whisparr_settings', {}, controller.signal)
        .then((settings) => {
          if (!controller.signal.aborted) restore(settings);
        })
        .catch((e) => {
          if (!controller.signal.aborted) setError(e.message);
        });
      return () => controller.abort();
    },
    [visible, !!saved],
  );

  const original = saved?.config;
  const sameUrl = draft.url.trim().replace(/\/+$/, '') === original?.url;
  const dirty =
    !!key ||
    !original ||
    draft.url !== original.url ||
    draft.root !== original.root ||
    draft.profile !== original.profile ||
    draft.auto !== original.auto ||
    draft.search !== original.search;
  const choices = options || (sameUrl && !key ? saved?.options : null);
  const ready = !!draft.url.trim() && (sameUrl || !!key.trim());

  function edit(changes: Partial<Config> & { api_key?: string }) {
    const { api_key, ...fields } = changes;
    if (api_key !== undefined) setKey(api_key);
    if (api_key !== undefined || fields.url !== undefined) setOptions(null);
    setDraft({ ...draft, ...fields });
    setMessage('');
    setError('');
  }

  async function run(action: 'test' | 'save' | 'disconnect' | 'sync') {
    setPending(action);
    setError('');
    setMessage('');
    const credentials = { url: draft.url.trim(), api_key: key.trim() };
    try {
      if (action === 'test') {
        const result: Options = await rpc('whisparr_test', credentials);
        setOptions(result);
        setDraft({
          ...draft,
          root: result.roots.includes(draft.root) ? draft.root : result.roots[0],
          profile: result.profiles.some((p) => p.id === draft.profile)
            ? draft.profile
            : result.profiles[0].id,
        });
        setMessage('Connected to Whisparr.');
      } else if (action === 'sync') {
        await rpc('start_job', { kind: 'whisparr' });
        await refresh();
      } else {
        const result =
          action === 'save'
            ? await rpc('whisparr_save', {
                ...credentials,
                root: draft.root,
                profile: draft.profile,
                auto: draft.auto,
                search: draft.search,
              })
            : await rpc('whisparr_disconnect', { confirmed: true });
        restore(result);
        setMessage(action === 'save' ? 'Settings saved.' : 'Whisparr disconnected.');
        if (active) await refresh();
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setPending('');
    }
  }

  return { saved, draft, key, choices, pending, message, error, sameUrl, dirty, ready, edit, run };
}
