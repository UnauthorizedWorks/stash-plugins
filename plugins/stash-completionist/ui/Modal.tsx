import { createElement, useEffect } from '@shared/stash';

export function Modal({ title, close, children, subtitle, className = '', iconClose = false }: any) {
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, []);
  return (
    <div className="sc-modal-shade" onClick={close}>
      <section
        className={`sc-modal card ${className}`}
        role="dialog"
        aria-modal
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          <div>
            <h3>{title}</h3>
            {subtitle && <div className="sc-modal-subtitle">{subtitle}</div>}
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            {...(iconClose ? { className: 'sc-modal-close', title: 'Close', 'aria-label': 'Close' } : {})}
            onClick={close}
          >
            {iconClose ? '×' : 'Close'}
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}
