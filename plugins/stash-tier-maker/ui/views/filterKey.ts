// GraphQL maps may arrive in a different key order after saving a view.
export const filterKey = (f: any) =>
  JSON.stringify(f, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((key) => [key, v[key]]),
        )
      : v,
  );
