import 'react';

// Native attributes supported by the browser but missing from React 18's types.
declare module 'react' {
  interface HTMLAttributes<T> {
    popover?: 'manual' | 'auto';
    inert?: '';
  }
  interface CSSProperties {
    [property: `--${string}`]: string | number;
  }
}
