import { type FilterRule } from '@shared/filters';

type Filters = {
  releases?: 'released' | 'all';
  rules?: FilterRule[];
  performer_exclude?: string[];
  studio_exclude?: string[];
  tag_exclude?: string[];
  statuses?: string[];
  performer?: string[];
  studio?: string[];
  tag?: string[];
  performer_mode?: string;
  tag_mode?: string;
  studio_descendants?: boolean;
  search?: string;
  status?: string;
  hide_ignored?: boolean;
};

export const emptyFilters = (tracker = ''): Filters => ({
  ...(tracker === '@recent' ? { statuses: ['unreviewed', 'wishlisted'], releases: 'released' } : {}),
  performer: [],
  studio: [],
  tag: [],
  performer_mode: 'any',
  tag_mode: 'any',
  studio_descendants: true,
  search: '',
  status: '',
  hide_ignored: true,
});
export const statusChoices = ['available', 'wishlisted', 'ignored', 'unreviewed'];
export const selectedStatuses = (f: Filters): string[] =>
  f.statuses ??
  statusChoices.filter(
    (status) =>
      (!f.status || (f.status === 'missing' ? status !== 'available' : status === f.status)) &&
      (!f.hide_ignored || status !== 'ignored'),
  );
