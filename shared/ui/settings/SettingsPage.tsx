import { LibraryButton } from '../browser';
import { createElement, useEffect, useRef } from '../stash';
import './settings.css';

type Props<Key extends string> = {
  title: string;
  backTitle: string;
  back: () => void;
  expand: React.ReactNode;
  sections: Record<Key, string>;
  section: Key;
  select: (key: Key) => void;
  children: React.ReactNode;
  actions?: React.ReactNode;
};

export function SettingsPage<Key extends string>({
  title,
  backTitle,
  back,
  expand,
  section,
  sections,
  select,
  children,
  actions,
}: Props<Key>) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <section className="uw-settings" aria-label={title}>
      <header>
        {expand}
        <LibraryButton className="lb-btn uw-settings-back" title={backTitle} glyph="right" onClick={back} />
        <h1 ref={heading} tabIndex={-1}>
          Settings
        </h1>
      </header>
      <nav aria-label="Settings sections">
        {(Object.keys(sections) as Key[]).map((key) => (
          <button
            type="button"
            key={key}
            aria-current={section === key ? 'page' : undefined}
            onClick={() => select(key)}
          >
            {sections[key]}
          </button>
        ))}
      </nav>
      <div className="uw-settings-content">{children}</div>
      {actions && <footer>{actions}</footer>}
    </section>
  );
}
