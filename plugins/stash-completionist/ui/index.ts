import '@shared/theme.css';
import '@shared/filters/facets.css';
import './completionist.css';
import '@shared/browser/browser.css';
import '@shared/filters/filters.css';
import { App } from './App';
import { register } from '@shared/register';
import { rpc } from './api';

register(App, 'Completionist', 'faListCheck', 'faTasks');

// Wake the existing worker only after Stash has rendered.
function afterLoad() {
  window.setTimeout(() => {
    void rpc('wake').catch(() => {});
  }, 1500);
}
if (typeof document !== 'undefined' && typeof window.setTimeout === 'function') {
  if (document.readyState === 'complete') afterLoad();
  else window.addEventListener?.('load', afterLoad, { once: true });
}
