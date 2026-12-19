import { libraryIcon } from '../browser/controls';
import { createElement, useLayoutEffect, useRef } from '../stash';
import { filterClose } from './controls';

type FilterDialogProps = {
  title: string;
  close: () => void;
  children: React.ReactNode;
  compact?: boolean;
  error?: string;
  busy?: boolean;
  back?: () => void;
  clearFilters?: () => void;
};

export function FilterDialog({
  title,
  close,
  children,
  compact,
  error,
  busy,
  back,
  clearFilters,
}: FilterDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    const input = dialog.querySelector<HTMLInputElement>('[data-focus]');
    input?.focus();
    if (compact) input?.select();
    return () => dialog.close();
  }, []);
  const dismiss = () => {
    if (!busy) close();
  };
  return (
    <dialog
      className={'vf-dialog' + (compact ? ' vf-small' : '')}
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        back ? back() : dismiss();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) dismiss();
      }}
    >
      <div className="vf-inner">
        <div className="vf-heading">
          {!compact && libraryIcon('filter', 20)}
          <strong>{title}</strong>
          {clearFilters && (
            <button type="button" disabled={busy} className="vf-btn vf-quiet vf-clear" onClick={clearFilters}>
              Clear filters
            </button>
          )}
          {filterClose('Close', dismiss)}
        </div>
        {error && (
          <div role="alert" className="vf-error">
            {error}
          </div>
        )}
        {children}
      </div>
    </dialog>
  );
}
