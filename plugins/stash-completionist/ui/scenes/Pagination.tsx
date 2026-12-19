import { validPageSize } from '../views/navigation';
import { createElement } from '@shared/stash';

export function Pagination({ page, pageSize, total, changePage, changeSize, compact = false }: any) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const visible = [
    ...new Set([
      1,
      pages,
      ...Array.from({ length: 5 }, (_, i) => page + i - 2).filter((n) => n >= 1 && n <= pages),
    ]),
  ].sort((a, b) => a - b);
  return (
    <div className="sc-pagination">
      {!compact && <PageSize pageSize={pageSize} changeSize={changeSize} />}
      {!compact && <strong className="sc-scene-count">{`${total} scenes`}</strong>}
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

const sizes = [20, 40, 60, 120, 250, 500, 1000];
function PageSize({ pageSize, changeSize }: any) {
  const preset = sizes.includes(pageSize);
  function custom() {
    const n = prompt('Scenes per page (1–1000)', String(pageSize));
    if (n && /^\d+$/.test(n) && validPageSize(n)) changeSize(Number(n));
  }
  return (
    <div className="sc-page-settings">
      <select
        className="form-control sc-page-size"
        aria-label="Scenes per page"
        value={preset ? pageSize : 'custom'}
        onChange={(e) => (e.target.value === 'custom' ? custom() : changeSize(Number(e.target.value)))}
      >
        {sizes.map((n) => (
          <option key={n} value={n}>
            {String(n)}
          </option>
        ))}
        <option value="custom">{preset ? 'Custom…' : `${pageSize} (custom)`}</option>
      </select>
      {!preset && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={custom}>
          Edit
        </button>
      )}
    </div>
  );
}
