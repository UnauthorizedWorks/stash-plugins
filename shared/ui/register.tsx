import { PATH, createElement, React, api, pluginId } from './stash';

// Existing installs have no entry for this plugin. Save an explicit opt-out
// only when the user changes the menu, without editing settings at startup.
const hidden = pluginId + ':hidden';

type CheckboxGroup = {
  groupId: string;
  items: { id: string; headingID: string }[];
  checkedIds?: string[];
  onChange: (ids: string[]) => void;
};

function menuSettings(props: CheckboxGroup, title: string) {
  if (props?.groupId !== 'menu-items' || !Array.isArray(props.items)) return props;
  if (props.items.some((item) => item.id === pluginId)) return props;

  const selected = props.checkedIds ?? [];
  const checkedIds = selected.filter((id) => id !== hidden && id !== pluginId);
  if (!selected.includes(hidden)) checkedIds.push(pluginId);
  return {
    ...props,
    items: [...props.items, { id: pluginId, headingID: title }],
    checkedIds,
    onChange(ids: string[]) {
      // Stash rebuilds the list from the checked boxes on every change.
      props.onChange(ids.includes(pluginId) ? ids : [...ids, hidden]);
    },
  };
}

export function register(App: React.ComponentType, title: string, glyph: string, fallback = glyph) {
  function NavItem() {
    const config = api.GQL?.useConfigurationQuery?.({ fetchPolicy: 'cache-only' });
    if (config?.data?.configuration?.interface?.menuItems?.includes(hidden)) return null;
    const {
      Bootstrap: { Nav, Button },
      ReactRouterDOM,
      ReactFontAwesome,
      FontAwesomeSolid,
    } = api.libraries;
    return (
      <Nav.Link as="div" eventKey={PATH} className="col-4 col-sm-3 col-md-2 col-lg-auto">
        <Button
          as={ReactRouterDOM.NavLink}
          to={PATH}
          className="minimal p-4 p-xl-2 d-flex d-xl-inline-block flex-column justify-content-between align-items-center"
        >
          <ReactFontAwesome.FontAwesomeIcon
            icon={FontAwesomeSolid[glyph] || FontAwesomeSolid[fallback]}
            className="fa-icon nav-menu-icon d-block d-xl-inline mb-2 mb-xl-0"
            aria-hidden
          />
          <span>{title}</span>
        </Button>
      </Nav.Link>
    );
  }
  api.register.route(PATH, App);
  api.patch.before('CheckboxGroup', (props: CheckboxGroup, ...rest: unknown[]) => [
    menuSettings(props, title),
    ...rest,
  ]);
  api.patch.before('MainNavBar.MenuItems', (...args: any[]) => {
    const props = args[0];
    if (props)
      try {
        const children = React.Children.toArray(props.children);
        if (!children.some((c: any) => c.type === NavItem)) children.push(<NavItem key={pluginId} />);
        args[0] = { ...props, children };
      } catch (e) {
        console.warn('[' + pluginId + '] Navigation unavailable', e);
      }
    return args;
  });
}
