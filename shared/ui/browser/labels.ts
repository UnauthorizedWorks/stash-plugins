import { pluginId } from '../stash';

export const listNoun = pluginId === 'stash-tier-maker' ? 'tier list' : 'view';
export const listLabel = listNoun[0].toUpperCase() + listNoun.slice(1);
