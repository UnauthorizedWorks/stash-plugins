import { PATH, createElement, React, api, pluginId } from './stash';

export function register(App: React.ComponentType, title: string, glyph: string, fallback = glyph) {
  function NavItem() {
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
