import assert from "node:assert/strict";
import { registerHooks } from "node:module";

export const app = {
  data: new Map(),
  notices: [],
  writes: [],
  calls: [],
  cli: {},
  focuses: 0,
  props: {},
  home: "",
  checking: true,
  agents: [],
  spaces: [],
  layout: null,
  running: 0,
  waiting: 0,
  exec: () => {},
  element,
  forever: () => {
    app.waiting++;
    return new Promise(() => {});
  },
};
globalThis.fakeHerdr = app;

const APP_MODULES = ["herdr", "gpui-kit", "gpui-base"];
const FAKE_APP = `data:text/javascript,${encodeURIComponent(`
  const app = globalThis.fakeHerdr;
  export const shared = (key) => app.data.has(key) ? JSON.parse(app.data.get(key)) : undefined;
  export const setShared = (key, value) => { app.writes.push(key); app.data.set(key, JSON.stringify(value)); };
  export const props = () => app.props;
  export const checking = () => app.checking;
  export const window = () => null;
  export const agents = () => app.agents, spaces = () => app.spaces, keys = () => [], layout = () => app.layout;
  export const appHome = () => app.home, closeOverlay = () => {}, run = () => {}, exec = (...args) => app.exec(...args), nextCommand = () => app.forever();
  export class View {}
  export const notify = (notice) => app.notices.push(notice);
  export const settings = () => ({ dark: false });
  export const theme = () => ({});
  export const div = () => app.element(), image = div, svg = div, h_flex = div, v_flex = div;
  export const Input = { new: (state) => app.element(state) }, Editor = { new: () => app.element() };
  export const ScrollHandle = { new: () => ({ scroll_to_item() {}, offset: () => ({ y: 0 }) }) };
  export const InputState = { new: ({ value = "", placeholder = "" } = {}) => {
    let text = value;
    const listeners = {};
    return {
      placeholder,
      value: () => text,
      set_value: (next) => { text = next; },
      on: (name, listener) => { listeners[name] = listener; },
      emit: (name, cx) => listeners[name]?.({}, cx),
      focus: () => app.focuses++,
    };
  } };
  export const EditorState = InputState;
`)}`;
registerHooks({
  resolve: (specifier, context, next) =>
    APP_MODULES.includes(specifier) ? { url: FAKE_APP, shortCircuit: true } : next(specifier, context),
});

const { default: Scrapfly } = await import("../scrapfly-panel/mods/scrapfly/main.js");

function element(input = null) {
  const node = { input, tip: null, items: [], handlers: {} };
  const el = new Proxy({ node }, {
    get: (target, name) => name === "node" ? target.node : (...args) => {
      if (name === "child") node.items.push(args[0]);
      else if (name === "children") node.items.push(...args[0]);
      else if (name === "when" && args[0]) args[1](el);
      else if (name === "tooltip") node.tip = args[0];
      else if (name === "on_action") node.handlers[args[0]] = args[1];
      else if (name.startsWith("on_")) node.handlers[name] = args.at(-1);
      return el;
    },
  });
  return el;
}

const nodesIn = (node) => [node, ...node.items.flatMap((item) => (item?.node ? nodesIn(item.node) : []))];
const labelOf = (node) => node.items.map((item) => (item?.node ? labelOf(item.node) : String(item))).filter(Boolean).join(" ");
const textOf = (node) => nodesIn(node).flatMap(({ tip, items }) => [tip, ...items.filter((item) => !item?.node)]).filter(Boolean).join("\n");

export function resetApp() {
  app.data.clear();
  for (const list of [app.notices, app.writes, app.calls, app.agents, app.spaces]) list.length = 0;
  Object.assign(app, { focuses: 0, props: {}, layout: null, running: 0, waiting: 0, cli: {} });
}

export const success = (data) => ({ code: 0, stdout: JSON.stringify({ success: true, data }), stderr: "" });
export const failure = (error) => ({ code: 1, stdout: "", stderr: JSON.stringify({ error }) });

export async function fakeCli(command, args) {
  const name = command === "hc" || !["crawl", "browser"].includes(args[0]) ? args[0] : `${args[0]} ${args[1]}`;
  app.calls.push({ name, command, args });
  const answer = app.cli[name];
  assert.ok(answer, `unexpected call: ${command} ${args.join(" ")}`);
  const response = typeof answer === "function" ? await answer(args) : answer;
  if (response instanceof Error) throw response;
  return response;
}

export const callsTo = (name) => app.calls.filter((call) => call.name === name).map((call) => call.args);

export function paused() {
  const { promise, resolve } = Promise.withResolvers();
  return {
    reply: () => {
      app.waiting++;
      return promise;
    },
    answer: (response) => {
      app.waiting--;
      resolve(response);
    },
  };
}

export async function settle() {
  const deadline = performance.now() + 5000;
  do {
    assert.ok(performance.now() < deadline, "the panel is still busy");
    await new Promise(setImmediate);
  } while (app.running > app.waiting);
}

export async function openPanel() {
  const timers = [];
  let focused = false;
  let drawn = null;
  let writes = 0;
  const cx = {
    copied: null,
    notify: () => { drawn = null; },
    stop_propagation() {},
    bind_keys() {},
    write_to_clipboard: (text) => { cx.copied = text; },
    focus_handle: () => ({ focus: () => { focused = true; }, is_focused: () => focused }),
    timer: { every: (_ms, run) => timers.push(run) },
    spawn: (job) => {
      app.running++;
      job(cx).finally(() => app.running--);
    },
  };
  app.checking = false;
  const view = new Scrapfly();
  view.init({}, cx);
  app.checking = true;

  const screen = () => {
    if (!drawn || writes !== app.writes.length) {
      writes = app.writes.length;
      drawn = view.render().node;
    }
    return drawn;
  };
  const rowWith = (text) => nodesIn(screen())
    .filter((node) => textOf(node).includes(text) && nodesIn(node).some((inner) => inner.handlers.on_click)).at(-1);
  const find = (label, row) => {
    const area = row ? rowWith(row) : screen();
    return area && nodesIn(area).find((node) => node.handlers.on_click && [labelOf(node), node.tip].includes(label));
  };
  const button = (label, row) => {
    const found = find(label, row);
    assert.ok(found, `no "${label}" button${row ? ` beside ${row}` : ""} in:\n${textOf(screen())}`);
    return { click: (event = { click_count: 1 }) => found.handlers.on_click(event, cx) };
  };
  const field = (placeholder) => {
    const found = nodesIn(screen()).find((node) => node.input?.placeholder === placeholder);
    assert.ok(found, `no "${placeholder}" field`);
    return found.input;
  };

  const panel = {
    text: () => textOf(screen()),
    has: (label, row) => Boolean(find(label, row)),
    button,
    copied: () => cx.copied,
    type: (placeholder, text) => field(placeholder).set_value(text),
    submit: (placeholder) => field(placeholder).emit("submit", cx),
    click: async (label, row) => {
      button(label, row).click();
      await settle();
    },
    doubleClick: async (label, next) => {
      button(label).click({ click_count: 1 });
      button(next).click({ click_count: 2 });
      await settle();
    },
    pressEnter: async (label) => {
      const focusedOn = () => {
        const node = find(label);
        return node?.handlers.on_key_down && node;
      };
      for (let step = 0; !focusedOn(); step++) {
        assert.ok(step < 100, `Tab never reaches "${label}"`);
        screen().handlers["scrapfly.next"]({}, cx);
      }
      focusedOn().handlers.on_key_down({ key: "enter" }, cx);
      focusedOn().handlers.on_key_up({ key: "enter" }, cx);
      await settle();
    },
    tick: async () => {
      for (const run of timers) run(cx);
      await settle();
    },
    close: () => view.close(cx),
  };
  await settle();
  return panel;
}
