const genderLabel = (value: string) => ({NON_BINARY:'Non-binary',TRANSGENDER_MALE:'Transgender male',TRANSGENDER_FEMALE:'Transgender female'}[value] || value.toLowerCase().replace(/_/g,' ').replace(/^./,c=>c.toUpperCase()));
// Same Font Awesome mapping and gender-icon styling as Stash's GenderIcon.tsx.
function GenderIcon({gender}:any) {
  const icons=api.libraries.FontAwesomeSolid;
  const name=gender==='UNKNOWN'?'faQuestion':gender==='MALE'?'faMars':gender==='FEMALE'?'faVenus':gender==='NON_BINARY'?'faNonBinary':'faTransgenderAlt';
  if(!gender || !icons?.[name])return null;
  return h('span',{className:'sc-gender-icon',title:genderLabel(gender)},h(api.libraries.ReactFontAwesome.FontAwesomeIcon,{icon:icons[name],className:'gender-icon','data-gender':gender,'aria-label':genderLabel(gender)}));
}
const button = (text: any, click: () => void, props: any = {}) => h('button', {type: 'button', className: 'btn btn-secondary btn-sm', onClick: click, ...props}, text);
function MatchSwitch({kind,value,onChange}:any) {
  return h('div',{className:'sc-match-switch'},h('span',null,'Any'),
    h('button',{type:'button',role:'switch','aria-label':`${kind} match mode`,'aria-checked':value==='all',title:'Match any or all selected',className:'sc-match-track',onClick:()=>onChange(value==='all'?'any':'all')},h('span',{className:'sc-match-thumb'})),h('span',null,'All'));
}

function FacetDropdown({ kind, plural = kind + 's', count, search, onSearch, menuRef, trigger, children }: any) {
  const open = search !== undefined;
  const label = 'Filter by ' + plural;
  const summary = count ? count + ' ' + (count === 1 ? plural.slice(0, -1) : plural) + ' selected' : '';
  const prompt = trigger ? 'Search ' + plural : label;
  const input = h('input', {
    className: 'form-control', placeholder: prompt, value: open ? search : summary,
    'aria-label': prompt, autoComplete: 'off', autoFocus: !!trigger,
    'aria-expanded': trigger ? undefined : open,
    onFocus: () => { if (!open) onSearch(''); },
    onClick: () => { if (!open) onSearch(''); },
    onChange: (e: any) => onSearch(e.target.value),
  });
  return h('div', {
    className: 'sc-facet-dropdown',
    onBlur: (e: any) => { if (!trigger && !e.currentTarget.contains(e.relatedTarget)) onSearch(); },
    onKeyDown: (e: any) => {
      if (e.key === 'Escape' && open) {
        e.stopPropagation();
        e.currentTarget.firstElementChild.focus({ preventScroll: true });
        onSearch();
      }
    },
  },
    trigger ? h('button', {
      type: 'button', className: 'sc-facet-trigger', 'aria-label': label, 'aria-expanded': open,
      'aria-description': summary, onClick: () => onSearch(open ? undefined : ''),
    }, trigger) : input,
    h('div', {
      className: 'sc-facet-dropdown-menu', hidden: !open, ref: menuRef,
      onMouseDown: (e: any) => {
        if (e.target.closest('label') || !e.target.closest('button,input,select,textarea,a,[tabindex]'))
          e.preventDefault();
      },
    }, trigger ? open && children(input) : children),
  );
}

function facetMenu({ kind, searchField, options, mode, changeMode, genders, excluded, setExcluded, genderLabel: label, genderNoun }: any) {
  const controls = kind === 'performer' && h('div', {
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
  return h('div', { className: 'sc-facet-body' },
    h('div', { className: 'sc-facet-controls' }, searchField, controls,
      kind !== 'studio' && h(MatchSwitch, { kind, 'aria-label': kind + ' match mode', value: mode, onChange: changeMode })),
    options,
  );
}

const facetCheckbox = (checked: boolean, onChange: () => void) => h('input', { type: 'checkbox', checked, onChange });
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
  function checkbox(id: string, selected: Set<string>, change: (ids: string[]) => void) {
    const ids = branch(id), checked = ids.every(key => selected.has(key));
    const mixed = !checked && ids.some(key => selected.has(key));
    return h('input', { type: 'checkbox', checked, 'aria-checked': mixed ? 'mixed' : checked,
      ref: (node: any) => { if (node) node.indeterminate = mixed; },
      onChange: () => {
        const next = new Set(selected);
        ids.forEach(key => checked ? next.delete(key) : next.add(key));
        change([...next]);
      },
    });
  }
  return { rows, byId, branch, checkbox };
}

function facetOptions(rows: any[], kind: string, checkbox: (row: any) => any, detail: (row: any) => any, footer?: any, onScroll?: any) {
  return h('div', { className: 'sc-facet-options', 'data-kind': kind, onScroll },
    ...rows.map(row => h('label', {
      key: row.id, 'data-depth': row.depth, style: row.depth ? { paddingLeft: 12 + row.depth * 16 } : undefined,
    }, checkbox(row),
    h('span', null, kind === 'performer' && h(GenderIcon, { gender: row.gender }),
      row.name,
      row.disambiguation && ' (' + row.disambiguation + ')'),
    detail(row))),
    footer,
  );
}
