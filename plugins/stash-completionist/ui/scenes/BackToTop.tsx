import { createElement, useEffect, useState } from '@shared/stash';
import { icon } from '../icons';

export function BackToTop({ mainRef }: { mainRef: React.RefObject<HTMLElement> }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    const update = () => setVisible(main.scrollTop > 0);
    update();
    main.addEventListener('scroll', update, { passive: true });
    return () => main.removeEventListener('scroll', update);
  }, [mainRef]);

  // Keep the last row clear of the button, including during scroll restoration.
  return (
    <button
      type="button"
      className="btn btn-secondary btn-sm sc-back-to-top"
      style={{ visibility: visible ? 'visible' : 'hidden' }}
      aria-label="Back to top"
      onClick={() => {
        const main = mainRef.current;
        main.scrollTop = 0;
        main.focus({ preventScroll: true });
      }}
    >
      {icon('top')} Back to top
    </button>
  );
}
