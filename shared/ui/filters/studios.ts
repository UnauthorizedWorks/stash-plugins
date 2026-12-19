// Each studio's descendants occupy a single range, even when names repeat across branches.
export function studioTree(studios: any[]) {
  const byId = new Map<string, any>(studios.map((row) => [row.id, { ...row, depth: undefined }]));
  const children = new Map<string | undefined, any[]>(),
    rows: any[] = [];
  for (const row of byId.values()) {
    const parent = byId.get(row.parent_id ?? row.parent_studio?.id)?.id;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent)!.push(row);
  }
  for (const group of children.values()) group.sort((a, b) => a.name.localeCompare(b.name));
  function visit(row: any, depth: number) {
    if (row.depth != null) return;
    row.depth = depth;
    row.start = rows.push(row) - 1;
    children.get(row.id)?.forEach((child) => visit(child, depth + 1));
    row.end = rows.length;
  }
  children.get(undefined)?.forEach((root) => visit(root, 0));
  // Recover disconnected cycles without hiding studios or revisiting nodes.
  for (const row of byId.values()) if (row.depth == null) visit(row, 0);
  function branch(id: string): string[] {
    const row = byId.get(id);
    return row ? rows.slice(row.start, row.end).map((item) => item.id) : [id];
  }
  return { rows, byId, branch };
}

export function searchStudios(rows: any[], query: string) {
  if (!query) return rows;
  const term = query.toLocaleLowerCase(),
    visible = new Set(),
    path: any[] = [];
  let end = 0;
  for (const row of rows) {
    path.length = row.depth;
    path.push(row);
    if (row.start < end) visible.add(row);
    else if (row.name.toLocaleLowerCase().includes(term)) {
      path.forEach((parent) => visible.add(parent));
      end = row.end;
    }
  }
  return rows.filter((row) => visible.has(row));
}
