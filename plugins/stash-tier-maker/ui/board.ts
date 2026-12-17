// Preserve the full board height. Only mount the rows of thumbnails near the viewport.
function layout(
  tiers: Tier[],
  rows: Rows,
  cellsWidth: number,
  height: number,
  top: number,
  size: number,
  drag?: string,
) {
  const columns = Math.max(1, Math.floor(cellsWidth / size));
  let y = 0;
  return tiers.map((tier) => {
    const ids = rows[tier.id],
      lines = Math.max(1, Math.ceil(ids.length / columns));
    const h = lines * size + 3; // Include the divider between tiers.
    const start = Math.max(0, Math.floor((top - y) / size) - 2) * columns;
    const stop = Math.max(0, Math.ceil((top + height - y) / size) + 2) * columns;
    const shown = ids.slice(start, stop).map((id, i) => ({ id, i: i + start }));
    if (drag && ids.includes(drag) && !shown.some((x) => x.id === drag))
      shown.push({ id: drag, i: ids.indexOf(drag) });
    const row = { tier, ids, columns, y, height: h, shown };
    y += h;
    return row;
  });
}
function dragProps(drag: any, id: string, setDrag: any, disabled: boolean) {
  return {
    draggable: !disabled,
    onDragStart: (e: any) => {
      if (disabled) return e.preventDefault();
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', id);
      drag.current = id;
      setDrag(id);
    },
    onDragEnd: () => {
      drag.current = null;
      setDrag(null);
    },
  };
}
function insertion(ids: string[], slot: number, item: string, tier: string): Move {
  const next = ids.slice(slot).find((id) => id !== item);
  if (next) return { item, tier, anchor: next, after: false };
  const prev = ids
    .slice(0, slot)
    .reverse()
    .find((id) => id !== item);
  return { item, tier, anchor: prev, after: !!prev };
}
function stashCard(kind: Kind, id: string, record: any, Native: any, width: number, zoomIndex: number) {
  const fallback = h(
    'a',
    { href: '/' + kind + '/' + id, className: 'tm-card-fallback' },
    imageOf(record) && h('img', { src: imageOf(record), alt: '' }),
    record ? titleOf(record, id) : 'Loading…',
  );
  if (!record || record.missing || !Native) return fallback;
  return h(
    Boundary,
    { fallback },
    h(Native, kind === 'scenes'
      ? { scene: record, compact: false, zoomIndex, width }
      : { performer: record, zoomIndex, cardWidth: width }),
  );
}
function previewPosition(anchor: DOMRect, width: number, height: number, vw: number, vh: number) {
  const gap = 8;
  const right = anchor.right + gap;
  const left = right + width <= vw - gap ? right : anchor.left - width - gap;
  return {
    left: Math.max(gap, Math.min(left, vw - width - gap)),
    top: Math.max(gap, Math.min(anchor.top, vh - height - gap)),
  };
}
// Keep the card mounted independently of the virtualized tile that opened it.
function TilePreview({ kind, id, anchor, Native, setPreview }: any) {
  const ref = useRef(null);
  const item = useItems(kind, [id], true);
  const width = kind === 'scenes' ? 340 : 240;
  useLayoutEffect(() => {
    const el = ref.current;
    const position = () => {
      const { left, top } = previewPosition(anchor, el.offsetWidth, el.offsetHeight, innerWidth, innerHeight);
      el.style.left = left + 'px';
      el.style.top = top + 'px';
    };
    const outside = (e: PointerEvent) => {
      if (!el.contains(e.target)) setPreview(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreview(null);
    };
    const observer = new ResizeObserver(position);
    observer.observe(el);
    position();
    window.addEventListener('resize', position);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', position);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [anchor, setPreview]);
  return api.ReactDOM.createPortal(
    h(
      'div',
      { className: 'tm-tile-preview', ref, style: { width } },
      item.error
        ? h('div', { className: 'tm-error', role: 'alert' }, item.error, btn('Retry', item.retry))
        : stashCard(kind, id, item.map.get(id), Native, width, 1),
    ),
    document.body,
  );
}
function sortDirection(descending: boolean, reverse: () => void, disabled: boolean) {
  const title = descending ? 'Sort ascending' : 'Sort descending';
  return h('button', {
    type: 'button', title, 'aria-label': title, className: 'tm-btn tm-direction', disabled, onClick: reverse,
  }, h('svg', {
    viewBox: '0 0 24 24', width: 22, height: 22, fill: 'none', stroke: 'currentColor', strokeWidth: 2,
    'aria-hidden': true,
  }, h('path', { d: descending
    ? 'M5 3v18m-3-3 3 3 3-3M12 5h10M12 10h7M12 15h4'
    : 'M5 21V3M2 6l3-3 3 3M12 5h4M12 10h7M12 15h10' })));
}

function TrayHandle({ dock }: { dock: string }) {
  const ref = useRef(null), drag = useRef(null);
  const side = dock !== 'bottom';
  const dimension = side ? 'offsetWidth' : 'offsetHeight';
  const sign = dock === 'left' ? 1 : -1;
  const key = side ? 'tm-tray-width' : 'tm-tray-height';
  function bounds(tray: HTMLElement) {
    const area = tray.parentElement!;
    const max = Math.max(0, area[dimension] - (side ? 264 : 100));
    const min = side ? 276 : (tray.querySelector('.tm-tray-head') as HTMLElement).offsetHeight + 70;
    return { min: Math.min(min, max), max };
  }
  function resize(value: number | null, save: boolean) {
    const tray = ref.current.parentElement;
    const { min, max } = bounds(tray);
    const size = value === null ? null : Math.round(Math.max(min, Math.min(max, value)));
    if (size === null) tray.style.removeProperty('--tm-tray-size');
    else tray.style.setProperty('--tm-tray-size', size + 'px');
    tray.classList.toggle('tm-sized', size !== null);
    if (save) {
      try {
        if (size === null) localStorage.removeItem(key);
        else localStorage.setItem(key, String(size));
      } catch {}
    }
  }
  useLayoutEffect(() => {
    const handle = ref.current, tray = handle.parentElement;
    try {
      const saved = Number(localStorage.getItem(key));
      if (Number.isFinite(saved) && saved > 0) resize(saved, false);
    } catch {}
    const observer = new ResizeObserver(() => {
      const { min, max } = bounds(tray);
      handle.setAttribute('aria-valuemin', min);
      handle.setAttribute('aria-valuemax', max);
      handle.setAttribute('aria-valuenow', tray[dimension]);
    });
    observer.observe(tray);
    observer.observe(tray.parentElement);
    return () => {
      observer.disconnect();
      tray.style.removeProperty('--tm-tray-size');
      tray.classList.remove('tm-sized');
    };
  }, [dock]);
  const coordinate = (e: any) => side ? e.clientX : e.clientY;
  return h('div', {
    ref, role: 'separator', tabIndex: 0, className: 'tm-resizer',
    'aria-label': 'Resize candidates', 'aria-orientation': side ? 'vertical' : 'horizontal',
    title: 'Drag to resize candidates. Double-click to reset.',
    onPointerDown: (e: any) => {
      if (!e.isPrimary || e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { start: coordinate(e), size: e.currentTarget.parentElement[dimension] };
    },
    onPointerMove: (e: any) => {
      const from = drag.current;
      if (from && e.isPrimary) {
        from.moved = true;
        resize(from.size + sign * (coordinate(e) - from.start), false);
      }
    },
    onLostPointerCapture: (e: any) => {
      if (drag.current?.moved) resize(e.currentTarget.parentElement[dimension], true);
      drag.current = null;
    },
    onDoubleClick: () => resize(null, true),
    onKeyDown: (e: any) => {
      const tray = e.currentTarget.parentElement;
      const { min, max } = bounds(tray);
      const delta = e.shiftKey ? 80 : 16;
      if (e.key === 'Home') resize(min, true);
      else if (e.key === 'End') resize(max, true);
      else if (e.key === (side ? 'ArrowLeft' : 'ArrowUp')) resize(tray[dimension] - sign * delta, true);
      else if (e.key === (side ? 'ArrowRight' : 'ArrowDown')) resize(tray[dimension] + sign * delta, true);
      else return;
      e.preventDefault();
    },
  });
}

const twoDigits = (n: number) => String(n).padStart(2, '0');
function candidateValue(field: string, record: any, performerTime?: number) {
  if (!field || field === 'name' || field === 'title' || record?.missing) return '';
  if (!record) return '…';
  switch (field) {
    case 'play_duration': {
      const seconds = Math.round(performerTime ?? record.play_duration ?? 0);
      return [Math.floor(seconds / 3600), twoDigits(Math.floor(seconds / 60) % 60), twoDigits(seconds % 60)].join(':');
    }
    case 'play_count':
      return (record.play_count ?? 0).toLocaleString();
    case 'o_counter':
      return (record.o_counter ?? 0).toLocaleString();
    case 'scenes_count':
      return (record.scene_count ?? 0).toLocaleString();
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

function Board({ kind, board, visible, playTimes, act, busy, saving, showFilters, entry }: any) {
  const locked = busy || saving;
  const area = useRef(null),
    pane = useRef(null),
    strip = useRef(null),
    drag = useRef(null);
  const [position, setPosition] = useState(() => {
    try {
      const saved = localStorage.getItem('tm-dock');
      if (saved === 'left' || saved === 'right') return saved;
    } catch {}
    return 'bottom';
  });
  const [canDock, setCanDock] = useState(true);
  const dock = canDock ? position : 'bottom';
  const side = dock !== 'bottom';
  function changeDock(next: string) {
    setPosition(next);
    try { localStorage.setItem('tm-dock', next); } catch {}
  }
  const positionKey = 'tm-position-' + entry;
  const [start] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem(positionKey) || '{}') || {};
    } catch {
      return {};
    }
  });
  const [dragging, setDragging] = useState(null),
    [mark, setMark] = useState(null),
    [preview, setPreview] = useState(null);
  const [dim, setDim] = useState({ w: 800, h: 0, y: 0 }),
    [closed, setClosed] = useState(!!start.closed);
  const scenes = kind === 'scenes';
  const [size, setSize] = useState(() => Number.isInteger(start.size) && start.size >= 50 && start.size <= 136
    ? start.size : Math.max(50, Math.min(96, 2 * Math.floor((window.innerHeight - 500) / 12) - 4)));
  const display = useRef(null);
  display.current = { size, closed, dock };
  const labelWidth = Math.max(...board.tiers.map((t: Tier) => t.name.length)) + 2;
  const { rows, estimates } = useMemo(() => {
    const rows: Rows = Object.fromEntries(board.tiers.map((t: Tier) => [t.id, []]));
    const estimates = new Map<string, number>();
    eachRating(board, (id, tier, value) => {
      if (visible.has(id)) {
        rows[tier.id].push(id);
        estimates.set(id, value);
      }
    });
    return { rows, estimates };
  }, [board.rows, board.tiers, visible]);
  const count = estimates.size;
  const order = board.order || '';
  const field = order.replace(/^-/, '');
  const orders = candidateOrders(kind);
  const sortLabel = orders.find(([key]) => key === field)?.[1];
  const descending = order.startsWith('-');
  // Keep items returned by Undo or unplacing in the same order as the Stash query.
  const hand = useMemo(() => {
    if (!order) return board.hand;
    const active = new Set(board.hand);
    return [...visible].filter((id) => active.has(id));
  }, [board.hand, visible, order]);
  const grid = layout(board.tiers, rows, dim.w, dim.h, dim.y, size, dragging);
  const thumbs = useItems(
    kind,
    grid.flatMap((row) => row.shown.map((cell) => cell.id)),
    false,
  );
  const cards = useItems(kind, board.hand, true, field);
  const restore = useRef(null);
  useLayoutEffect(() => {
    const previous = restore.current;
    if (!previous || previous.generation === board.generation || !strip.current) return;
    if (!cards.error && hand.some((id: string) => !cards.map.has(id))) return;
    const index = hand.findIndex((id: string) => !previous.ids.has(id));
    if (index >= 0)
      strip.current.children[index]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    restore.current = null;
  }, [board.generation, hand, cards.version, cards.error, closed]);
  const Native = useNativeCards(kind);
  const speed = useRef(0);
  useLayoutEffect(() => {
    const el = pane.current;
    const measure = () => {
      setCanDock(area.current.clientWidth >= 540);
      setDim({ w: el.querySelector('.tm-cells').getBoundingClientRect().width, h: el.clientHeight, y: el.scrollTop });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    observer.observe(area.current);
    measure();
    el.addEventListener('scroll', measure);
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', measure);
    };
  }, [labelWidth]);
  // Restore after measuring the real column count so the virtual rows have their final height.
  useLayoutEffect(() => {
    if (!dim.h) return;
    const el = pane.current;
    el.scrollTop = start.top || 0;
    if (strip.current && (!start.dock || start.dock === dock)) {
      strip.current.scrollLeft = start.left || 0;
      strip.current.scrollTop = start.stripTop || 0;
    }
    const remember = () => {
      try {
        sessionStorage.setItem(positionKey, JSON.stringify({
          ...display.current, top: el.scrollTop, left: strip.current?.scrollLeft || 0, stripTop: strip.current?.scrollTop || 0,
        }));
      } catch {}
    };
    window.addEventListener('pagehide', remember);
    return () => {
      remember();
      window.removeEventListener('pagehide', remember);
    };
  }, [!!dim.h]);
  useEffect(() => {
    if (!dragging) {
      setMark(null);
      speed.current = 0;
      return;
    }
    const timer = setInterval(() => {
      if (speed.current && pane.current) pane.current.scrollTop += speed.current;
    }, 16);
    const stop = () => {
      speed.current = 0;
    };
    window.addEventListener('dragend', stop);
    return () => {
      clearInterval(timer);
      window.removeEventListener('dragend', stop);
    };
  }, [dragging]);
  const jump = (row: any) =>
    pane.current.scrollTo({ top: row.y, behavior: drag.current ? 'instant' : 'smooth' });
  function locate(e: any, row: any) {
    const rect = e.currentTarget.querySelector('.tm-cells').getBoundingClientRect();
    const col = Math.max(0, Math.min(row.columns, Math.round((e.clientX - rect.left) / size)));
    const line = Math.max(0, Math.floor((e.clientY - rect.top) / size));
    return Math.min(row.ids.length, line * row.columns + col);
  }
  function over(e: any, row: any) {
    if (!drag.current) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const bounds = pane.current.getBoundingClientRect();
    speed.current = e.clientY < bounds.top + 36 ? -10 : e.clientY > bounds.bottom - 36 ? 10 : 0;
    const slot = locate(e, row);
    if (mark?.tier !== row.tier.id || mark?.slot !== slot) setMark({ tier: row.tier.id, slot });
  }
  function drop(e: any, row?: any) {
    if (!drag.current) return;
    e.preventDefault();
    const id = drag.current;
    drag.current = null;
    setDragging(null);
    speed.current = 0;
    if (!row && board.hand.includes(id)) return;
    if (row) {
      const slot = locate(e, row),
        at = row.ids.indexOf(id);
      if (at !== -1 && (slot === at || slot === at + 1)) return;
      act('move', insertion(row.ids, slot, id, row.tier.id));
    } else {
      setClosed(false);
      act('move', { item: id, tier: null });
      strip.current?.scrollTo({ left: 0, top: 0 });
    }
  }
  function tile(id: string, i: number, columns: number) {
    const r = thumbs.map.get(id),
      title = titleOf(r, id),
      src = imageOf(r),
      estimate = score(estimates.get(id));
    return h(
      'button',
      {
        key: id,
        type: 'button',
        title,
        'aria-label': title,
        'aria-description': 'Proposed rating ' + estimate,
        'aria-expanded': preview?.id === id,
        className: 'tm-tile' + (dragging === id ? ' tm-lifted' : ''),
        style: {
          width: size,
          height: size,
          left: (i % columns) * size,
          top: Math.floor(i / columns) * size,
        },
        onClick: (e: any) => setPreview({ id, anchor: e.currentTarget.getBoundingClientRect() }),
        ...dragProps(drag, id, setDragging, busy),
      },
      src ? h('img', { src, alt: title, draggable: false }) : h('span', null, r ? title : '…'),
      h('span', { className: 'tm-estimate', 'aria-hidden': true }, icon('Star'), estimate),
    );
  }
  function tierRow({ tier, ids, columns, height, shown }: any, index: number) {
    const range = score(tier.low) + '–' + score(tierHigh(board.tiers, index));
    const on = dragging && mark?.tier === tier.id;
    const last = on && mark.slot === ids.length && ids.length > 0 && ids.length % columns === 0;
    return h(
      'section',
      {
        key: tier.id,
        className: 'tm-tier' + (on ? ' tm-over' : ''),
        style: { height },
        onDragOver: (e: any) => over(e, { tier, ids, columns }),
        onDrop: (e: any) => drop(e, { tier, ids, columns }),
      },
      h(
        'div',
        {
          className: tier.name.length > 4 ? 'tm-label tm-long-label' : 'tm-label',
          title: tier.name + ' · ' + range,
          tabIndex: 0,
          style: { background: tier.color, color: contrast(tier.color) },
        },
        h('div', null, h('strong', null, tier.name),
          h('small', { className: 'tm-ranked-count' }, ids.length.toLocaleString()),
          h('small', { className: 'tm-range' }, range)),
      ),
      h(
        'div',
        { className: 'tm-cells' },
        !ids.length && h('span', { className: 'tm-empty' }, on ? 'Drop here' : ''),
        ...shown.map(({ id, i }: any) => tile(id, i, columns)),
        on &&
          h('div', {
            className: 'tm-mark',
            style: {
              height: size,
              left: Math.max(0, (last ? columns : mark.slot % columns) * size - 3),
              top: Math.floor((last ? mark.slot - 1 : mark.slot) / columns) * size,
            },
          }),
      ),
    );
  }
  function candidate(id: string) {
    const r = cards.map.get(id),
      title = field === 'title' && !r?.title && r?.files?.[0]?.path
        ? r.files[0].path.split(/[\\/]/).pop() : titleOf(r, id),
      value = candidateValue(field, r, playTimes?.get(id));
    return h(
      'article',
      { key: id, className: 'tm-card' + (dragging === id ? ' tm-lifted' : '') },
      h(
        'div',
        { className: 'tm-card-bar' },
        h(
          'div',
          {
            className: 'tm-grip',
            title: 'Drag ' + title,
            'aria-label': 'Drag ' + title,
            ...dragProps(drag, id, setDragging, busy),
          },
          icon('GripVertical'),
          h('span', { className: field === 'name' || field === 'title' ? 'tm-sorted-title' : '' }, title),
          value && h('div', { className: 'tm-sort-value', title: sortLabel + ' · ' + value },
            h('small', null, field === 'created_at' ? 'Added' : sortLabel), h('strong', null, value)),
        ),
        btn('Skip ' + title, () => act('skip', { item: id }), 'Forward', '', locked, true),
      ),
      stashCard(kind, id, r, Native, scenes ? 238 : 172, 0),
    );
  }
  function scroll(direction: number) {
    const el = strip.current;
    const distance = direction * 0.85;
    el.scrollBy({
      left: side ? 0 : el.clientWidth * distance,
      top: side ? el.clientHeight * distance : 0,
      behavior: 'smooth',
    });
  }
  function draw(order?: string) {
    strip.current?.scrollTo({ left: 0, top: 0 });
    if (order === undefined) act('next', {});
    else act('sort', { order });
  }
  const collapseIcon = dock === 'left' ? 'ChevronLeft' : dock === 'right' ? 'ChevronRight' : 'ChevronDown';
  const expandIcon = dock === 'left' ? 'ChevronRight' : dock === 'right' ? 'ChevronLeft' : 'ChevronUp';
  const left = board.hand.length + board.remaining;
  return h(
    React.Fragment,
    null,
    h(
      'div',
      { className: 'tm-stats' },
      h('span', null, h('b', null, count.toLocaleString()), ' ranked'),
      h('span', null, h('b', null, left.toLocaleString()), ' waiting'),
      board.skipped > 0 && h('span', null, board.skipped + ' skipped'),
      h(
        'div',
        { className: 'tm-jumps' },
        ...grid.map((row) =>
          h(
            'button',
            {
              key: row.tier.id,
              style: { background: row.tier.color, color: contrast(row.tier.color) },
              onClick: () => jump(row),
              title: 'Jump to ' + row.tier.name,
              onDragEnter: () => {
                if (drag.current) {
                  speed.current = 0;
                  jump(row);
                }
              },
            },
            row.tier.name,
          ),
        ),
      ),
      h('input', {
        type: 'range',
        'aria-label': 'Thumbnail size',
        min: 50,
        max: 136,
        step: 2,
        value: size,
        onChange: (e: any) => setSize(+e.target.value),
      }),
    ),
    (thumbs.error || cards.error) &&
      h(
        'div',
        { role: 'alert' },
        thumbs.error || cards.error,
        btn('Retry', () => {
          thumbs.retry();
          cards.retry();
        }),
      ),
    h(
      'div',
      { ref: area, className: 'tm-workarea tm-' + dock + (side ? ' tm-side' : '') },
      h(
        'div',
        {
          className: 'tm-board',
          style: { '--tm-label-width': labelWidth + 'ch' },
          ref: pane,
          onDragLeave: (e: any) => {
            if (!e.currentTarget.contains(e.relatedTarget)) speed.current = 0;
          },
        },
        ...grid.map(tierRow),
      ),
      preview && h(TilePreview, { ...preview, key: preview.id, kind, Native, setPreview }),
      h(
        'div',
        {
          className: 'tm-tray ' + kind + (closed ? ' tm-closed' : ''),
          onDragOver: (e: any) => {
            if (drag.current) {
              speed.current = 0;
              e.preventDefault();
              setMark(null);
            }
          },
          onDrop: (e: any) => drop(e),
        },
        !closed && h(TrayHandle, { dock, key: dock }),
        h(
          'div',
          { className: 'tm-tray-head' },
          h('div', { className: 'tm-tray-name' },
            btn(
              closed ? 'Expand candidates' : 'Collapse candidates',
              () => setClosed(!closed),
              closed ? expandIcon : collapseIcon,
              '', false, true, { 'aria-expanded': !closed },
            ),
            h('strong', null, dragging && !board.hand.includes(dragging) ? 'Drop here to unplace' : 'Candidates'),
            h('span', { className: 'tm-count' }, board.hand.length),
          ),
          h('div', { className: 'tm-docks', role: 'group', 'aria-label': 'Candidate position' },
            ...['left', 'bottom', 'right'].map((pos) => {
              const name = 'Dock candidates ' + pos;
              const disabled = pos !== 'bottom' && !canDock;
              return h('button', {
                key: pos, type: 'button', className: 'tm-pos-' + pos, disabled,
                'aria-label': name, 'aria-pressed': dock === pos,
                title: disabled ? 'Widen the board to dock on the side' : name,
                onClick: () => changeDock(pos),
              });
            }),
          ),
          !closed && h('div', { className: 'tm-order' },
            h('label', null, 'Sort by',
              select(field, orders, (key) =>
                draw(key && key !== 'title' && key !== 'name' ? '-' + key : key),
                { 'aria-label': 'Sort candidates', disabled: locked, className: 'tm-sort' }),
            ),
            field && sortDirection(descending, () => draw(descending ? field : '-' + field), locked),
          ),
          h('div', { className: 'tm-batch' },
            !closed && btn('Previous candidates', () => scroll(-1), side ? 'ChevronUp' : 'ChevronLeft', 'tm-scroll', false, true),
            !closed && btn('More candidates', () => scroll(1), side ? 'ChevronDown' : 'ChevronRight', 'tm-scroll', false, true),
            board.skipped > 0 && btn(board.back === 'single' ? 'Undo skip' : 'Previous batch', () => {
              setClosed(false);
              if (board.back === 'single') restore.current = { generation: board.generation, ids: new Set(hand) };
              else strip.current?.scrollTo({ left: 0, top: 0 });
              act('unskip', {});
            }, 'Undo', 'tm-back', locked),
            btn(
              board.remaining
                ? 'Next 25'
                : board.hand.length
                  ? 'Skip remaining'
                  : board.skipped
                    ? 'Revisit skipped'
                    : 'Refresh',
              () => draw(),
              board.remaining ? order ? 'ArrowRight' : 'Shuffle' : 'RotateRight',
              'tm-primary',
              locked,
            ),
          ),
        ),
        !closed &&
          h(
            'div',
            { ref: strip, className: 'tm-strip' },
            ...hand.map(candidate),
            !board.hand.length &&
              h(
                'div',
                { className: 'tm-complete' },
                icon('CircleCheck'),
                board.remaining
                  ? 'Batch complete. Draw the next 25 when ready.'
                  : board.skipped
                    ? 'Only skipped candidates remain.'
                    : count
                      ? 'All matching items ranked.'
                      : 'No matches for this view.',
                !visible.size && btn('Edit filters', showFilters, 'Filter'),
              ),
          ),
      ),
    ),
  );
}
function contrast(hex: string) {
  const v = parseInt(hex.slice(1), 16);
  return (v >> 16) * 299 + ((v >> 8) & 255) * 587 + (v & 255) * 114 > 145000 ? '#17232d' : 'white';
}
