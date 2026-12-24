import { useNativeCard } from '@shared/cards';
import { api, createElement, Fragment, useEffect, useLayoutEffect, useRef, useState } from '@shared/stash';
import { watchTheme } from '@shared/theme';
import { rpc } from '../api';
import { useItems } from '../board/useItems';
import { ActionButton } from '../controls';
import { errorText, label, type Kind } from '../model';
import { Comparison } from './Comparison';
import type { Destination } from './position';
import { Result } from './Result';
import { useListRanks } from './useListRanks';
import { type Search, startSearch } from './search';
import { answer, compare, type Step } from './session';

type Props = {
  item: string;
  kind: Kind;
  boardSearch?: Search;
  list?: { id: string; name: string };
  close: () => void;
  confirm: (target: Destination, search: Search) => void;
};

export function Guide(props: Props) {
  const dialog = useRef<HTMLDivElement>(null);
  const previous = useRef(document.activeElement as HTMLElement);
  const [search, setSearch] = useState(props.boardSearch);
  const [failure, setFailure] = useState('');
  useLayoutEffect(() => {
    const el = dialog.current;
    const dispose = watchTheme(el.parentElement);
    // Native card popovers render in document.body. Keep those usable and
    // make just the Stash application (including the underlying ranks) inert.
    const root = document.getElementById('root');
    const wasInert = root?.inert;
    if (root) root.inert = true;
    if (!el.contains(document.activeElement)) el.focus();
    return () => {
      if (root) root.inert = wasInert;
      previous.current?.focus({ preventScroll: true });
      dispose();
    };
  }, []);
  useEffect(() => {
    if (props.boardSearch) return;
    const controller = new AbortController();
    const { signal } = controller;
    rpc({ op: 'library', kind: props.kind, view: 'all', snapshot: true }, signal)
      .then(({ snapshot }) => {
        if (!signal.aborted) setSearch(startSearch(snapshot, props.item));
      })
      .catch((e) => {
        if (!signal.aborted) setFailure(errorText(e));
      });
    return () => controller.abort();
  }, [props.item, props.kind, props.boardSearch]);

  return api.ReactDOM.createPortal(
    <div
      className="tm-shade tm-guide"
      data-kind={props.kind}
      onClick={(e) => {
        if (e.target === e.currentTarget) props.close();
      }}
    >
      <div
        ref={dialog}
        className="tm-modal tm-guide-body"
        role="dialog"
        aria-modal="true"
        aria-label="Help me rank"
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !e.defaultPrevented) {
            e.stopPropagation();
            props.close();
          }
        }}
      >
        {search ? (
          <Session {...props} search={search} />
        ) : (
          <div className="tm-guide-content">
            {failure ? <p role="alert">{failure}</p> : <p role="status">Loading comparisons…</p>}
            <ActionButton title="Cancel" onClick={props.close} />
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

function Session({ search, kind, close, confirm, boardSearch, list }: Props & { search: Search }) {
  const [history, setHistory] = useState<Step[]>(() => [compare(search)]);
  const step = history.at(-1);
  const { question, picks, result } = step;
  const lists = useListRanks(kind, search, list?.id);
  const ids = question ? [search.item, question.id] : [search.item];
  const cards = useItems(kind, ids, true);
  const Native = useNativeCard(label(kind) + 'Card');
  const subject = cards.map.get(search.item);
  const ready = question && ids.every((id) => cards.map.has(id) && !cards.map.get(id).missing);
  const advance = (next: Step) => setHistory([...history, next]);
  const choose = (won: boolean | null) => advance(answer(search, step, won));
  const round = 1 + picks.filter((p) => p.won !== null).length;
  const content = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    heading.current.focus({ preventScroll: true });
    content.current.scrollTop = 0;
  }, [question, result, step.manual]);
  useEffect(() => {
    if (!question) return;
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const el = event.target as HTMLElement;
      if (
        el.closest?.(
          'input, select, textarea, video, audio, [contenteditable], [role="slider"], .tm-contender button',
        )
      )
        return;
      event.stopPropagation();
      event.preventDefault();
      if (ready && !event.repeat) choose(event.key === 'ArrowLeft');
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [step, ready]);

  return (
    <>
      <header className="tm-guide-header">
        <ActionButton
          title="Back"
          glyph="ChevronLeft"
          disabled={history.length === 1}
          onClick={() => setHistory(history.slice(0, -1))}
        />
        <div>
          <span>{question ? 'Round ' + round : 'Help me rank'}</span>
          <h2 ref={heading} tabIndex={-1}>
            {question ? 'Which do you prefer?' : result ? 'Suggested placement' : 'No opponents available'}
          </h2>
        </div>
        <ActionButton title="Cancel" onClick={close} />
      </header>
      <div className="tm-guide-content" ref={content}>
        {cards.error && (
          <p role="alert">
            {cards.error} <ActionButton title="Retry" onClick={cards.retry} />
          </p>
        )}
        {subject?.missing ? (
          <p role="alert">This item is no longer available in Stash.</p>
        ) : question ? (
          <>
            <Comparison
              kind={kind}
              ids={ids}
              Native={Native}
              records={cards.map}
              choose={choose}
              ready={ready}
            />
            <ActionButton title="Skip opponent" glyph="Forward" onClick={() => choose(null)} />
          </>
        ) : result ? (
          <Result
            kind={kind}
            subject={subject}
            list={list}
            lists={lists}
            Native={Native}
            search={search}
            step={step}
            detail={!boardSearch}
            advance={advance}
            confirm={(target) => (target.unchanged ? close() : confirm(target, search))}
          />
        ) : (
          <ActionButton title="Return to direct placement" onClick={close} />
        )}
      </div>
    </>
  );
}
