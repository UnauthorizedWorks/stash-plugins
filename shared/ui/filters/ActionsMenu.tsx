import { listLabel } from '../browser/labels';
import { createElement, api } from '../stash';

export type ViewAction = { label: string; run: () => void; disabled?: boolean; danger?: boolean };

export function ActionsMenu({ items, id = 'sc-view-actions' }: { items: ViewAction[]; id?: string }) {
  const D = api.libraries.Bootstrap.Dropdown;
  return (
    <D className="vf-menu">
      <D.Toggle
        id={id}
        variant="secondary"
        aria-label={listLabel + ' actions'}
        title={listLabel + ' actions'}
      >
        ⋯
      </D.Toggle>
      <D.Menu alignRight>
        {items.map((item) => (
          <D.Item
            key={item.label}
            onClick={item.run}
            disabled={item.disabled}
            className={item.danger ? 'text-danger' : undefined}
          >
            {item.label}
          </D.Item>
        ))}
      </D.Menu>
    </D>
  );
}
