const genderLabel = (value: string) => ({NON_BINARY:'Non-binary',TRANSGENDER_MALE:'Transgender male',TRANSGENDER_FEMALE:'Transgender female'}[value] || value.toLowerCase().replace(/_/g,' ').replace(/^./,c=>c.toUpperCase()));
// Same Font Awesome mapping and gender-icon styling as Stash's GenderIcon.tsx.
function GenderIcon({gender}:any) {
  const icons=api.libraries.FontAwesomeSolid;
  const name=gender==='UNKNOWN'?'faQuestion':gender==='MALE'?'faMars':gender==='FEMALE'?'faVenus':gender==='NON_BINARY'?'faNonBinary':'faTransgenderAlt';
  if(!gender || !icons?.[name])return null;
  return h('span',{className:'sc-gender-icon',title:genderLabel(gender)},h(api.libraries.ReactFontAwesome.FontAwesomeIcon,{icon:icons[name],className:'gender-icon','data-gender':gender,'aria-label':genderLabel(gender)}));
}
const button = (text: any, click: () => void, props: any = {}) => h('button', {type: 'button', className: 'btn btn-secondary btn-sm', onClick: click, ...props}, text);

function PickerGenders({genders, excluded, setExcluded}:any) {
  const label='Performer genders', genderNoun='performers';
  return h('div', {
    className: 'sc-gender-toggles', role: 'group', 'aria-label': label,
  },
    ...genders.map((g: string) => {
      const active = !excluded.includes(g);
      return button(h(GenderIcon, { gender: g }),
        () => setExcluded(active ? [...excluded, g] : excluded.filter((v: string) => v !== g)), {
          key: g, title: genderLabel(g), 'aria-label': 'Show ' + genderLabel(g) + ' ' + genderNoun,
          'aria-pressed': active, className: 'btn sc-gender-toggle' + (active ? ' is-active' : ''),
        });
    }),
    h('div', { className: 'sc-gender-shortcuts' }, ...[true, false].map(enable => {
      const title = (enable ? 'Enable' : 'Disable') + ' all genders';
      return button(h('svg', { viewBox: '0 0 24 24', width: 18, height: 18, 'aria-hidden': true },
        h('circle', { cx: 12, cy: 12, r: 9, fill: enable ? 'currentColor' : 'none', stroke: 'currentColor', strokeWidth: 2 })),
        () => setExcluded(enable ? [] : [...genders]), {
          key: title, title, 'aria-label': title, className: 'sc-gender-shortcut',
          onMouseDown: (e: any) => e.preventDefault(),
          disabled: genders.every((g: string) => excluded.includes(g) !== enable),
        });
    })),
  );
}

// Each studio's descendants occupy a single range, even when names repeat across branches.
function studioTree(studios: any[]) {
  const byId = new Map<string, any>(studios.map(row => [row.id, { ...row, depth: undefined }]));
  const children = new Map<string | undefined, any[]>(), rows: any[] = [];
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
    children.get(row.id)?.forEach(child => visit(child, depth + 1));
    row.end = rows.length;
  }
  children.get(undefined)?.forEach(root => visit(root, 0));
  // Recover disconnected cycles without hiding studios or revisiting nodes.
  for (const row of byId.values()) if (row.depth == null) visit(row, 0);
  function branch(id: string): string[] {
    const row = byId.get(id);
    return row ? rows.slice(row.start, row.end).map(item => item.id) : [id];
  }
  return { rows, byId, branch };
}

function searchStudios(rows: any[], query: string) {
  if (!query) return rows;
  const term = query.toLocaleLowerCase(), visible = new Set(), path: any[] = [];
  let end = 0;
  for (const row of rows) {
    path.length = row.depth;
    path.push(row);
    if (row.start < end) visible.add(row);
    else if (row.name.toLocaleLowerCase().includes(term)) {
      path.forEach(parent => visible.add(parent));
      end = row.end;
    }
  }
  return rows.filter(row => visible.has(row));
}
