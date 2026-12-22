import { score } from '../model';

const twoDigits = (n: number) => String(n).padStart(2, '0');
export function candidateValue(field: string, record: any, performerTime?: number) {
  if (!field || field === 'name' || field === 'title' || record?.missing) return '';
  if (!record) return '…';
  switch (field) {
    case 'play_duration': {
      const seconds = Math.round(performerTime ?? record.play_duration ?? 0);
      return [
        Math.floor(seconds / 3600),
        twoDigits(Math.floor(seconds / 60) % 60),
        twoDigits(seconds % 60),
      ].join(':');
    }
    case 'play_count':
      return (record.play_count ?? 0).toLocaleString();
    case 'o_counter':
      return (record.o_counter ?? 0).toLocaleString();
    case 'scenes_count':
      return (record.scene_count ?? 0).toLocaleString();
    case 'performer_count':
      return (record.performer_count ?? 0).toLocaleString();
    case 'child_count':
      return (record.child_studios?.length ?? 0).toLocaleString();
    case 'rating':
      return record.rating100 == null ? 'Unrated' : score(record.rating100);
    case 'date':
      return record.date || '—';
    case 'created_at':
    case 'last_played_at': {
      if (!record[field]) return field === 'last_played_at' ? 'Never' : '—';
      const date = new Date(record[field]);
      if (Number.isNaN(date.getTime())) return '—';
      const day = [date.getFullYear(), twoDigits(date.getMonth() + 1), twoDigits(date.getDate())].join('-');
      return day + ' ' + twoDigits(date.getHours()) + ':' + twoDigits(date.getMinutes());
    }
    default:
      return '';
  }
}
