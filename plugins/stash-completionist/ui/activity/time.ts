export const date = (t: number) => {
  if (!t) return 'Never';
  const seconds = Math.max(0, Math.floor(Date.now() / 1000 - t));
  if (seconds < 60) return 'just now';
  for (const [unit, size] of [
    ['year', 31536000],
    ['month', 2592000],
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
  ] as const) {
    if (seconds >= size) {
      const n = Math.floor(seconds / size);
      return `${n} ${unit}${n === 1 ? '' : 's'} ago`;
    }
  }
  return 'just now';
};
