import { useViewGuard } from '@shared/filters';
import { useUnloadWarning } from '@shared/hooks';
import { SettingsPage } from '@shared/settings/SettingsPage';
import { createElement, Fragment, useEffect, useState } from '@shared/stash';
import { rpc } from '../api';
import { Controls } from '../appearance/Controls';
import { Preview } from '../appearance/Preview';
import { layout, type Scope } from '../appearance/settings';
import { Editor } from '../board/Editor';
import { ActionButton } from '../controls';
import { kinds, label, errorText } from '../model';
import { settingsPath, type SettingsRoute } from '../views/navigation';
import { changes, draftFrom, type BoardSettings, type Draft } from './draft';

type Props = {
  route: SettingsRoute;
  history: any;
  expand: React.ReactNode;
  back: () => void;
};

export function Settings({ route, history, expand, back }: Props) {
  const [saved, setSaved] = useState<BoardSettings>();
  const [draft, setDraft] = useState<Draft>();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);
  const [retry, setRetry] = useState(0);
  const [leaving, setLeaving] = useState<() => void>();
  const [scope, setScope] = useState<Scope>('defaults');
  const [focus, setFocus] = useState<string>();
  const { section, kind } = route;
  const tiers = section === 'tiers';
  const edits = draft && changes(saved, draft);

  function load(data: BoardSettings) {
    setSaved(data);
    setDraft(draftFrom(data));
  }

  useEffect(() => {
    const controller = new AbortController();
    rpc({ op: 'tierSettings' }, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) load(data);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorText(e));
      });
    return () => controller.abort();
  }, [retry]);
  useViewGuard(history, !!edits?.dirty, (resume) => setLeaving(() => resume));
  useUnloadWarning(!!edits?.dirty || saving);

  function update(next: Draft) {
    setDraft(next);
    setSuccess(false);
  }

  function navigate(next: SettingsRoute) {
    setFocus(undefined);
    if (scope !== 'defaults') setScope(next.kind);
    history.replace(settingsPath(next.section, next.kind), history.location.state);
  }

  async function save() {
    setSaving(true);
    setError('');
    try {
      const result = await rpc({ ...edits.payload, op: 'saveTierSettings' });
      load(result);
      setSuccess(true);
      document.dispatchEvent(new Event('tm-appearance-saved'));
      leaving?.();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }

  const target = tiers ? kind : scope;
  const warning = edits?.invalid
    ? 'Check tier names, rating ranges and destinations in ' + edits.invalid + '.'
    : edits?.updated.length
      ? 'Saving clears Undo for ' + edits.updated.join(', ') + '.'
      : '';
  const actions = draft && (
    <>
      {error ? (
        <span role="alert">{error}</span>
      ) : leaving ? (
        <span>Save settings before leaving?</span>
      ) : warning ? (
        <span role={edits.invalid ? 'alert' : undefined}>{warning}</span>
      ) : (
        success && <span role="status">Saved</span>
      )}
      {leaving && (
        <ActionButton title="Keep editing" disabled={saving} onClick={() => setLeaving(undefined)} />
      )}
      <ActionButton
        title={leaving ? 'Discard changes' : 'Cancel'}
        disabled={saving}
        onClick={
          leaving ??
          (() => {
            load(saved);
            setSuccess(false);
            setError('');
            setFocus(undefined);
          })
        }
      />
      <ActionButton
        className="tm-primary"
        title={saving ? 'Saving…' : leaving ? 'Save and leave' : 'Save'}
        disabled={saving || !edits.dirty || !!edits.invalid}
        onClick={save}
      />
    </>
  );

  return (
    <SettingsPage
      title="Tier Maker settings"
      backTitle={history.location.state?.fromBoard ? 'Back to board' : 'Back to library'}
      back={back}
      expand={expand}
      section={section}
      sections={{ appearance: 'Card appearance', tiers: 'Tiers' }}
      select={(key) => {
        if (key !== section) navigate({ section: key, kind });
      }}
      actions={actions}
    >
      {draft ? (
        <div className="tm-settings-grid" {...(saving && { inert: '' })}>
          <div className="tm-settings-fields">
            <div
              className="tm-scope"
              role="group"
              aria-label={tiers ? 'Edit tiers for' : 'Edit appearance for'}
            >
              {(tiers ? kinds : (['defaults', ...kinds] as const)).map((key) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={target === key}
                  onClick={() => {
                    if (key !== 'defaults') navigate({ section, kind: key });
                    if (!tiers) setScope(key);
                  }}
                >
                  {key === 'defaults' ? 'Shared' : label(key) + 's'}
                </button>
              ))}
            </div>
            {tiers ? (
              <Editor
                saved={saved}
                draft={draft}
                kind={kind}
                update={update}
                active={focus}
                focus={setFocus}
              />
            ) : (
              <Controls
                settings={draft.settings}
                scope={scope}
                update={(settings) => update({ ...draft, settings })}
              />
            )}
          </div>
          <Preview
            key={kind}
            kind={kind}
            values={layout(draft.settings, target)}
            select={target === 'defaults' ? (next) => navigate({ section, kind: next }) : undefined}
            tiers={draft.boards[kind]}
            labels={draft.settings.labels[kind]}
            editingTier={tiers ? focus : undefined}
          />
        </div>
      ) : error ? (
        <div className="tm-error" role="alert">
          {error}
          <ActionButton
            title="Retry"
            onClick={() => {
              setError('');
              setRetry(retry + 1);
            }}
          />
        </div>
      ) : (
        <span role="status">Loading…</span>
      )}
    </SettingsPage>
  );
}
