import { LibraryButton } from '@shared/browser';
import { createElement, useEffect, useRef } from '@shared/stash';
import { Activity } from '../activity/Activity';
import type { CollectionJob } from '../activity/jobs';
import type { Collection } from '../useCollection';
import { CoappearanceGenders } from '../scenes/CoappearanceGenders';
import { settingsSections, type SettingsSection } from '../views/navigation';
import { DataSettings } from './DataSettings';
import { CatalogSettings } from './CatalogSettings';
import { WhisparrSettings } from './WhisparrSettings';

type Props = {
  collection: Collection;
  genders: string[];
  expand: React.ReactNode;
  jobs: CollectionJob[];
  syncing: boolean;
  replay: () => void;
};

export function Settings({ collection, genders, expand, jobs, syncing, replay }: Props) {
  const { settings, setSettings, historyInitialized, state, refresh } = collection;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  function showSection(section: SettingsSection) {
    // Back returns to the collection even after switching sections.
    if (settings === section) return;
    historyInitialized.current = false;
    setSettings(section);
  }
  return (
    <section className="sc-settings" aria-label="Completionist settings">
      <header className="sc-header">
        {expand}
        <LibraryButton
          className="lb-btn sc-back"
          title="Back to collection"
          glyph="right"
          onClick={() => setSettings('')}
        />
        <div className="sc-heading">
          <h1 ref={heading} tabIndex={-1}>
            Settings
          </h1>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={replay}>
          Take tour
        </button>
      </header>
      <nav className="sc-settings-nav" aria-label="Settings sections">
        {settingsSections.map(({ id, label }) => (
          <button
            type="button"
            key={id}
            aria-current={settings === id ? 'page' : undefined}
            onClick={() => showSection(id)}
          >
            {label}
          </button>
        ))}
      </nav>
      <div className="sc-settings-content">
        <div hidden={settings !== 'whisparr'}>
          <WhisparrSettings
            visible={settings === 'whisparr'}
            refresh={refresh}
            job={jobs.find((j) => j.kind === 'whisparr')}
            quiesced={state.quiesced}
            synced={!!state.library_synced}
            showActivity={() => showSection('activity')}
          />
        </div>
        <div hidden={settings !== 'catalog'}>
          <CatalogSettings collection={collection} />
        </div>
        {settings === 'data' && <DataSettings collection={collection} />}
        {settings === 'display' && (
          <div>
            <section className="sc-settings-group" aria-labelledby="sc-progress-format">
              <h2 id="sc-progress-format">Progress counters</h2>
              <label className="sc-setting-check">
                <input
                  type="checkbox"
                  checked={collection.counterFormat === 'percent'}
                  onChange={(e) => collection.setCounterFormat(e.target.checked ? 'percent' : 'counts')}
                />
                Show percentages by default
              </label>
            </section>
            <section className="sc-settings-group" aria-labelledby="sc-trending-performers">
              <div>
                <h2 id="sc-trending-performers">Trending Performers</h2>
                <p>Default gender filter in this browser</p>
              </div>
              <CoappearanceGenders
                labelPrefix="Default performer"
                emptyLabel="All genders"
                genders={genders}
                selected={collection.trendingGenders.split(',').filter(Boolean)}
                onChange={(values) => collection.setTrendingGenders(values.join(','))}
              />
            </section>
          </div>
        )}
        {settings === 'activity' && <Activity collection={collection} jobs={jobs} syncing={syncing} />}
      </div>
    </section>
  );
}
