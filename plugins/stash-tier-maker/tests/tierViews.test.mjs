import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app } from './harness.mjs';

function setup(result = { views: [], folders: [] }) {
  const slots = [],
    calls = [];
  let index;
  const ui = app(
    async (_, options) => {
      calls.push(JSON.parse(options.body).variables.args);
      return { ok: true, json: async () => ({ data: { runPluginOperation: result } }) };
    },
    {
      useState(initial) {
        const i = index++;
        if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
        return [
          slots[i],
          (v) => {
            slots[i] = typeof v === 'function' ? v(slots[i]) : v;
          },
        ];
      },
      useMemo: (fn) => fn(),
      useRef: (current) => ({ current }),
      useEffect() {},
      createElement: (type, props, ...children) => ({ type, props, children: children.flat() }),
    },
  );
  return {
    calls,
    render(fn) {
      index = 0;
      return fn(ui);
    },
  };
}

test('an empty library shows New tier list with the sidebar open or collapsed', () => {
  for (const width of [1280, 390]) {
    const { render } = setup();
    render((ui) => {
      ui.window.innerWidth = width;
      const [sidebar, main] = ui.Workspace({
        home: true,
        selection: { kind: 'scenes', view: '', filters: {} },
        library: { views: [], folders: [] },
        history: { location: {} },
      }).children;
      const pane = sidebar.props.browser.hidden ? main : sidebar;
      const footer = pane.children.find((node) => node?.props?.className === 'lb-footer');
      assert.equal(footer?.children[0].type, ui.NewTierListButton);
    });
  }
});

test('creating a list in a folder closes the mobile sidebar and opens the new board', async () => {
  const folder = { id: 'b'.repeat(32), kind: 'performers', name: 'Favorites' };
  const id = 'a'.repeat(32);
  const { render } = setup({ id, views: [], folders: [folder] });
  let destination;
  const props = {
    home: true,
    selection: { kind: 'scenes', view: '', filters: {} },
    library: { views: [], folders: [folder] },
    history: { location: {}, push: (url, state) => (destination = { url, state }) },
    setLibrary() {},
  };
  const session = {
    activeFilters: {},
    dialog: '',
    close() {},
    setError() {},
    setBusy() {},
    report: assert.fail,
  };
  const views = () =>
    render((ui) => {
      ui.window.innerWidth = 390;
      return ui.useTierViews(props, session);
    });
  views().browser.setCollapsed('false');
  assert.equal(views().browser.hidden, false);
  const args = { kind: 'performers', name: 'Spring', folder: folder.id, filters: {} };
  await views().manage('saveView', args, false, true);
  assert.equal(destination.url, '/plugins/stash-tier-maker/performers/' + id);
  assert.equal(destination.state.libraryPath.performers, folder.id);
  assert.equal(views().browser.hidden, true);
});

test('New tier list waits for a choice and offers every board type', () => {
  const { render } = setup();
  const choices = [];
  const button = () =>
    render((ui) => ui.NewTierListButton({ create: (kind) => choices.push(kind) })).children;
  for (const name of ['Scenes', 'Performers', 'Studios']) {
    const [trigger, closed] = button();
    assert.equal(closed, false);
    const count = choices.length;
    trigger.props.onClick();
    assert.equal(choices.length, count);
    const dialog = button()[1];
    const options = dialog.children[0].children;
    options.find((option) => option.children.includes(name)).props.onClick();
    assert.equal(choices.at(-1), name.toLowerCase());
  }
  assert.equal(choices.length, 3);
});

test('accepting just a title can be reverted or saved without reopening the candidate session', async () => {
  const { render, calls } = setup();
  const saved = { id: 'a'.repeat(32), name: 'My picks', kind: 'scenes', filters: { q: 'Festival' } };
  const props = {
    selection: { kind: saved.kind, view: saved.id, filters: {} },
    history: { location: {}, push: assert.fail, replace: assert.fail },
    library: { views: [saved], folders: [] },
    setLibrary() {},
  };
  const session = {
    saved,
    editing: saved,
    activeFilters: saved.filters,
    dialog: '',
    close() {},
    setError() {},
    setBusy() {},
    report: assert.fail,
  };
  const views = () => render((ui) => ui.useTierViews(props, session));
  assert.equal(views().filterAction, undefined);
  const { rules, source } = views();
  const title = source.suggest(rules);
  views().applyRules(rules, title);
  assert.equal(views().dirty, true);
  assert.equal(views().filterAction.label, 'Save name');
  assert.equal(views().title, title);
  views()
    .items.find((item) => item.label === 'Revert changes')
    .run();
  assert.equal(views().dirty, false);
  assert.equal(views().filterAction, undefined);
  assert.equal(views().title, saved.name);
  views().applyRules(rules, title);
  assert.deepEqual(calls, []);
  assert.equal(await views().filterAction.run(), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].op, 'renameView');
  assert.equal(calls[0].id, saved.id);
  assert.equal(calls[0].name, title);
});

test('list actions describe the pending edits independently of board placements', () => {
  const editing = { id: 'a'.repeat(32), name: 'My picks', kind: 'scenes', filters: { q: 'Spring' } };
  const filters = { q: 'Summer' };
  for (const [view, list, proposedTitle, expected] of [
    ['all', undefined, '', undefined],
    ['draft', undefined, '', 'Save as tier list…'],
    ['draft', editing, '', 'Save filters'],
    ['draft', editing, 'Summer picks', 'Save changes'],
  ]) {
    const { render } = setup();
    const props = {
      selection: { kind: 'scenes', view, filters },
      history: { location: { state: { proposedTitle } } },
      library: { views: [editing], folders: [] },
    };
    const session = { dialog: '', editing: list, activeFilters: view === 'all' ? {} : filters };
    const views = () => render((ui) => ui.useTierViews(props, session));
    assert.equal(views().filterAction?.label, expected);
    session.saving = true;
    assert.equal(views().filterAction?.label, expected);
  }
});
