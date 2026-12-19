import { createElement, useState } from '../stash';
import { libraryIcon } from './controls';
import { listLabel, listNoun } from './labels';

export function EditableTitle({
  title,
  locked,
  rename,
}: {
  title: string;
  locked: boolean;
  rename: (name: string) => void;
}) {
  const [editing, edit] = useState(false);
  if (!editing)
    return (
      <button
        type="button"
        className="lb-rename"
        disabled={locked}
        title={'Click to rename ' + listNoun}
        onClick={() => edit(true)}
      >
        <span>{title}</span>
        {libraryIcon('pen', 14)}
      </button>
    );
  return (
    <input
      className="lb-rename-input"
      aria-label={listLabel + ' name'}
      autoFocus
      maxLength={120}
      defaultValue={title}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        if (e.nativeEvent?.isComposing || !['Escape', 'Enter'].includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape') e.currentTarget.value = title;
        e.currentTarget.blur();
      }}
      onBlur={(e) => {
        const name = e.currentTarget.value.trim();
        edit(false);
        if (name && name !== title) rename(name);
      }}
    />
  );
}
