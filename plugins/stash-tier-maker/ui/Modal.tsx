import { ActionButton } from './controls';
import { createElement, useEffect } from '@shared/stash';

export function Modal({ title, close, children, locked, wide }: any) {
  useEffect(() => {
    const key = (e: any) => {
      if (e.key === 'Escape' && !locked) close();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [locked, close]);
  return (
    <div
      className="tm-shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !locked) close();
      }}
    >
      <section role="dialog" aria-modal aria-label={title} className={'tm-modal' + (wide ? ' tm-wide' : '')}>
        <header>
          <h3>{title}</h3>
          <ActionButton title="Close" glyph="Times" disabled={locked} compact onClick={close} />
        </header>
        {children}
      </section>
    </div>
  );
}
