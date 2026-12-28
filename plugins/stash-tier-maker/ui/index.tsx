import '@shared/theme.css';
import '@shared/filters/facets.css';
import './tier-maker.css';
import '@shared/browser/browser.css';
import '@shared/filters/filters.css';
import { importedPath, readSettings, readView, viewPath } from './views/navigation';
import { Workspace } from './Workspace';
import { kinds } from './model';
import { registerRanks } from './rankings/Details';
import { registerCardTiers } from './rankings/TierBadge';
import { register } from '@shared/register';
import { PATH, createElement, api, useMemo, useState } from '@shared/stash';

function App() {
  const { useHistory, useLocation, Redirect } = api.libraries.ReactRouterDOM;
  const history = useHistory(),
    location = useLocation();
  const [library, setLibrary] = useState(null);
  const selection = useMemo(() => readView(location), [location]);
  const path = location.pathname.replace(/\/$/, '');
  const settings = readSettings(location);
  const home = path === PATH;
  if (home && new URLSearchParams(location.search).has('selection')) return <Redirect to={importedPath()} />;
  if (!settings && !selection && !home)
    return <Redirect to={viewPath(kinds.find((k) => path.startsWith(PATH + '/' + k + '/')) ?? 'scenes')} />;
  return (
    <Workspace
      key={location.pathname + location.hash}
      history={history}
      home={home || !!settings}
      settings={settings}
      selection={selection || { kind: settings?.kind || 'scenes', view: '', filters: {} }}
      library={library}
      setLibrary={setLibrary}
    />
  );
}

register(App, 'Tier Maker', 'faLayerGroup');
registerRanks();
registerCardTiers();
