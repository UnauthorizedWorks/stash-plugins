import '@shared/theme.css';
import '@shared/filters/facets.css';
import './completionist.css';
import '@shared/browser/browser.css';
import '@shared/filters/filters.css';
import { App } from './App';
import { register } from '@shared/register';

register(App, 'Completionist', 'faListCheck', 'faTasks');
