import type { HTMLAttributes } from 'react';
import { createElement, useLayoutEffect, useRef } from '../stash';
import { browserPrefix } from './settings';

type ScrollProps = HTMLAttributes<HTMLDivElement> & { ready: boolean; scope?: string };

// Restoring scroll after a workspace remount must wait for the rows.
export function ScrollRegion({ ready, children, scope = '', className, ...props }: ScrollProps) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!ready) return;
    const el = ref.current,
      key = browserPrefix + 'scroll.' + scope;
    try {
      el.scrollTop = Number(sessionStorage.getItem(key)) || 0;
    } catch {}
    const remember = () => {
      try {
        sessionStorage.setItem(key, String(el.scrollTop));
      } catch {}
    };
    window.addEventListener('pagehide', remember);
    return () => {
      remember();
      window.removeEventListener('pagehide', remember);
    };
  }, [ready, scope]);
  return (
    <div {...props} className={'lb-scroll ' + (className || '')} ref={ref}>
      {children}
    </div>
  );
}
