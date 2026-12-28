import { createElement } from '@shared/stash';

export function Pagination({ page, pageSize, total, changePage, changeSize, compact = false }: any) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);
  const visible = [
    ...new Set([
      1,
      pages,
      ...Array.from({ length: 5 }, (_, i) => page + i - 2).filter((n) => n >= 1 && n <= pages),
    ]),
  ].sort((a, b) => a - b);
  return (
    <div className="sc-pagination">
      {!compact && (
        <select
          className="form-control sc-page-size"
          aria-label="Scenes per page"
          value={pageSize}
          onChange={(e) => changeSize(Number(e.target.value))}
        >
          {[20, 50, 100].map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </select>
      )}
      {!compact && (
        <strong className="sc-scene-count">
          {first <= last && `${first.toLocaleString()}–${last.toLocaleString()} of `}
          {total.toLocaleString()} {total === 1 ? 'remote scene' : 'remote scenes'}
        </strong>
      )}
      <nav aria-label="Scene pages" className="sc-page-buttons">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={page <= 1}
          aria-label="Previous page"
          onClick={() => changePage(page - 1)}
        >
          ‹
        </button>
        {visible.flatMap((n, i) => [
          i > 0 && n > visible[i - 1] + 1 ? (
            <span key={'gap' + n} className="sc-page-gap">
              …
            </span>
          ) : null,
          <button
            type="button"
            key={n}
            aria-label={`Page ${n}`}
            aria-current={n === page ? 'page' : undefined}
            className={`btn ${n === page ? 'sc-current-page' : ''}`}
            onClick={() => changePage(n)}
          >
            {String(n)}
          </button>,
        ])}
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={page >= pages}
          aria-label="Next page"
          onClick={() => changePage(page + 1)}
        >
          ›
        </button>
      </nav>
    </div>
  );
}
