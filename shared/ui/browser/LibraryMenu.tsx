import { createElement, useLayoutEffect, useRef } from '../stash';
import { libraryIcon } from './controls';
import { listNoun } from './labels';
import type { LibraryBrowser } from './useLibraryBrowser';

export function LibraryMenu({ browser: b }: { browser: LibraryBrowser }) {
  const menu = useRef<HTMLDivElement>(null);
  const { item, group, anchor, point } = b.dialog;
  const tracker = b.config.groups.find((g) => g.id === group)?.trackers;

  function close(restore = false) {
    b.show(null);
    if (restore) anchor?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    const el = menu.current;
    const rect = anchor.getBoundingClientRect();
    const x = point?.x ?? rect.right - el.offsetWidth;
    const y = point?.y ?? rect.bottom + 4;
    const top =
      y + el.offsetHeight + 6 <= window.innerHeight ? y : (point?.y ?? rect.top) - el.offsetHeight - 4;
    el.style.left = Math.max(6, Math.min(x, window.innerWidth - el.offsetWidth - 6)) + 'px';
    el.style.top = Math.max(6, Math.min(top, window.innerHeight - el.offsetHeight - 6)) + 'px';
    el.querySelector('button')?.focus({ preventScroll: true });
    const outside = (e: Event) => {
      if (!el.contains(e.target as Node)) close();
    };
    // A scroll that revealed the item can finish dispatching after the menu opens.
    const moved = () => {
      const current = anchor.getBoundingClientRect();
      if (!anchor.isConnected || current.top !== rect.top || current.left !== rect.left) close();
    };
    const dismiss = () => close();
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    document.addEventListener('scroll', moved, true);
    window.addEventListener('resize', dismiss);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
      document.removeEventListener('scroll', moved, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [b.dialog]);

  function option(action: string, label: string, glyph: string) {
    return (
      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        disabled={b.locked}
        className={action === 'remove' || action === 'delete' ? 'lb-danger' : undefined}
        onClick={() => {
          close(true);
          if (action === 'delete') b.config.deleteEntry(item);
          else b.promptFor(action, group, item, action === 'create' ? item.id : '');
        }}
      >
        {libraryIcon(glyph, 16)}
        {label}
      </button>
    );
  }
  return (
    <div
      role="menu"
      aria-label={'Actions for ' + item.name}
      ref={menu}
      className="lb-context-menu"
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === 'Escape' || e.key === 'Tab') {
          if (e.key === 'Escape') e.preventDefault();
          e.stopPropagation();
          close(true);
          return;
        }
        const buttons = Array.from(e.currentTarget.querySelectorAll('button'));
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: buttons.length - 1 }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        e.stopPropagation();
        buttons[(next + buttons.length) % buttons.length].focus();
      }}
    >
      {item.directory && option('create', 'New subfolder', 'newFolder')}
      {option('rename', 'Rename', 'pen')}
      {!tracker && option('move', 'Move…', 'move')}
      {item.directory
        ? option('remove', 'Remove folder…', 'trash')
        : b.config.deleteEntry &&
          option('delete', tracker ? 'Remove tracker…' : 'Delete ' + listNoun + '…', 'trash')}
    </div>
  );
}
