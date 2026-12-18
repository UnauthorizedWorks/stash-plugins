// Each bundle uses Stash's own React instance and stays inside its own closure.
const api = (window as any).PluginApi;
if (!api?.React || !api?.register) return;
const React = api.React, h = React.createElement;
const { useState, useEffect, useRef, useMemo, useLayoutEffect } = React;
const PATH = '/plugins/' + pluginId;

async function gql(query: string, variables: any = {}, signal?: AbortSignal) {
  const res = await fetch('/graphql', {
    method: 'POST', credentials: 'same-origin', signal,
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || body.errors?.length) {
    const message = body?.errors?.map((e: any) => e.message).join('; ') || `Stash request failed (${res.status})`;
    throw Object.assign(new Error(message), { status: res.ok ? undefined : res.status });
  }
  return body.data;
}

async function operation(args: any, signal?: AbortSignal) {
  const data = await gql(`mutation($args:Map!){runPluginOperation(plugin_id:"${pluginId}",args:$args)}`, { args }, signal);
  const raw = data?.runPluginOperation;
  const result = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (result?.error) throw new Error(result.error);
  return result;
}

function usePluginTitle(plugin:string, page?:string) {
  const title = [page, plugin, 'Stash'].filter(Boolean).join(' — ');
  useEffect(() => {
    const previous = document.title;
    document.title = title;
    return () => {
      // A new route may have already set its own title.
      if (document.title === title) document.title = previous;
    };
  }, [title]);
}

function useUnloadWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [active]);
}

const sceneFields = `id title code details director urls date production_date rating100 o_counter organized interactive interactive_speed resume_time play_duration play_count
  files{id path size mod_time duration width height video_codec audio_codec frame_rate bit_rate fingerprints{type value}}
  paths{screenshot preview stream webp vtt sprite funscript interactive_heatmap caption}
  scene_markers{id title seconds primary_tag{id name}} galleries{id title files{path} folder{path}}
  studio{id name image_path} groups{group{id name front_image_path} scene_index} tags{id name}
  performers{id name disambiguation gender favorite image_path} stash_ids{endpoint stash_id}`;

function useNativeCard(key: string) {
  const [ready, setReady] = useState(!!api.components?.[key]);
  useEffect(() => {
    let live = true;
    const load = api.loadableComponents?.[key];
    if (load && api.utils?.loadComponents)
      Promise.resolve(api.utils.loadComponents([load])).then(() => { if (live) setReady(true); }).catch(() => {});
    return () => { live = false; };
  }, [key]);
  return ready && api.components?.[key];
}

class Boundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) {
    console.error('[' + pluginId + '] Native card failed', error);
    this.props.onError?.(error.message);
  }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

function register(title: string, glyph: string, fallback = glyph) {
  function NavItem() {
    const { Bootstrap: { Nav, Button }, ReactRouterDOM, ReactFontAwesome, FontAwesomeSolid } = api.libraries;
    return h(Nav.Link, { as: 'div', eventKey: PATH, className: 'col-4 col-sm-3 col-md-2 col-lg-auto' },
      h(Button, { as: ReactRouterDOM.NavLink, to: PATH, className: 'minimal p-4 p-xl-2 d-flex d-xl-inline-block flex-column justify-content-between align-items-center' },
        h(ReactFontAwesome.FontAwesomeIcon, { icon: FontAwesomeSolid[glyph] || FontAwesomeSolid[fallback],
          className: 'fa-icon nav-menu-icon d-block d-xl-inline mb-2 mb-xl-0', 'aria-hidden': true }),
        h('span', null, title)));
  }
  api.register.route(PATH, App);
  api.patch.before('MainNavBar.MenuItems', (...args: any[]) => {
    const props = args[0];
    if (props) try {
      const children = React.Children.toArray(props.children);
      if (!children.some((c: any) => c.type === NavItem)) children.push(h(NavItem, { key: pluginId }));
      args[0] = { ...props, children };
    } catch (e) { console.warn('[' + pluginId + '] Navigation unavailable', e); }
    return args;
  });
}
