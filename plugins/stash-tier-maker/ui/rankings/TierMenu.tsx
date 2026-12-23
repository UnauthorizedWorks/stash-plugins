import { libraryIcon } from '@shared/browser/controls';
import { api, createElement, useState } from '@shared/stash';
import type { Tier } from '../model';
import { TierBadge } from './TierBadge';

type Props = {
  id: string;
  tiers: Tier[];
  current?: Tier;
  action: string;
  saving: boolean;
  change: (tier: string | null) => void;
  guide: () => void;
};

export function TierMenu({ id, tiers, current, action, saving, change, guide }: Props) {
  const Dropdown = api.libraries.Bootstrap.Dropdown;
  const [open, setOpen] = useState(false);
  const title = current ? current.name + ' — ' + action : action;

  return (
    <Dropdown
      className="d-flex align-items-center"
      show={open}
      onToggle={(show: boolean) => setOpen(show && !saving)}
      onSelect={(tier: string) => (tier === 'help:rank' ? guide() : change(tier || null))}
    >
      <Dropdown.Toggle
        as="button"
        type="button"
        className="tm-tier-picker"
        id={id}
        aria-haspopup="menu"
        aria-label={title}
        aria-busy={saving}
        aria-disabled={saving}
        title={title}
      >
        {current ? (
          <TierBadge tier={current} title={title} />
        ) : (
          <span className="tm-tier-badge tm-no-tier">+ Tier</span>
        )}
      </Dropdown.Toggle>
      {/* Both the performer header and the scrolling scene tabs can clip a menu. */}
      {open &&
        api.ReactDOM.createPortal(
          <Dropdown.Menu
            className="tm-tier-menu"
            role="menu"
            aria-labelledby={id}
            flip
            popperConfig={{
              modifiers: [
                { name: 'flip', options: { padding: 8 } },
                { name: 'preventOverflow', options: { padding: 8 } },
              ],
            }}
          >
            {tiers.map((tier) => (
              <Dropdown.Item
                as="button"
                type="button"
                key={tier.id}
                eventKey={tier.id}
                role="menuitemradio"
                aria-checked={current?.id === tier.id}
              >
                <span className="tm-tier-swatch" style={{ backgroundColor: tier.color }} aria-hidden />
                <span className="tm-tier-name">{tier.name}</span>
                {current?.id === tier.id && libraryIcon('check', 16)}
              </Dropdown.Item>
            ))}
            <Dropdown.Item
              as="button"
              type="button"
              role="menuitem"
              eventKey="help:rank"
              className="tm-tier-guide"
            >
              {libraryIcon('asc', 16)}
              <span className="tm-tier-name">Help me rank</span>
            </Dropdown.Item>
            {current && (
              <Dropdown.Item
                as="button"
                type="button"
                role="menuitem"
                eventKey=""
                className="tm-tier-remove"
                title="Remove from tier and keep the Stash rating"
                aria-label="Remove from tier and keep the Stash rating"
              >
                Remove from tier
              </Dropdown.Item>
            )}
          </Dropdown.Menu>,
          document.body,
        )}
    </Dropdown>
  );
}
