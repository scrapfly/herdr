import { div } from "gpui-kit";
import { keys } from "herdr";
import { entryStop, nextStop, pressKey, releaseActivates, stopsBefore } from "./model.js";

const CONTEXT = "Scrapfly";
const TAB_KEYS = { tab: "scrapfly.next", "shift-tab": "scrapfly.previous" };
const HEARTBEAT_MS = 200;

const activates = (event) => (event.key === "enter" || event.key === "space") && !Object.values(event.modifiers ?? {}).some(Boolean);

export class Keyboard {
  constructor(cx) {
    this.handle = cx.focus_handle();
    this.listening = new WeakSet();
    this.stops = [];
    this.at = null;
    this.previous = [];
    this.drawn = false;
    this.field = null;
    this.armed = null;
    this.areas = new Map();
    this.last = null;
    this.held = false;
    this.savedKeys = null;
  }

  start() {
    if (this.stops.includes(this.field ?? this.at)) this.previous = this.stops;
    this.stops = [];
    this.drawn = false;
    this.areas.clear();
    if (this.armed) this.armed.drawn = true;
  }

  scroller(el, scroll, parts) {
    let index = 0;
    for (const part of parts) {
      if (!part) continue;
      const from = this.stops.length;
      el.child(part());
      for (const stop of this.stops.slice(from)) this.areas.set(stop, [...(this.areas.get(stop) ?? []), [scroll, index]]);
      index++;
    }
    return el.track_scroll(scroll);
  }

  reveal(stop) {
    for (const [scroll, index] of this.areas.get(stop) ?? []) scroll.scroll_to_item(index);
  }

  view(stop) {
    return (this.areas.get(stop) ?? []).map(([scroll]) => scroll.offset().y).join();
  }

  holder() {
    return div().absolute().size(0).track_focus(this.handle);
  }

  ring(el, t, inset = -3) {
    return el.child(div().absolute().top(inset).left(inset).right(inset).bottom(inset).border(2).border_color(t.accent));
  }

  control(t, el, id, activate, inset) {
    this.stops.push(id);
    el.on_click(activate);
    if (id !== this.at) return el;
    this.drawn = true;
    el.child(this.holder())
      .on_key_down((event, cx) => {
        if (!activates(event)) return;
        cx.stop_propagation();
        this.armed = pressKey(this.armed, event, id, this.view(id));
        this.reveal(id);
        cx.notify();
      })
      .on_key_up((event, cx) => {
        if (this.armed?.key !== event.key) return;
        cx.stop_propagation();
        const fire = releaseActivates(this.armed, event.key, id, this.view(id));
        this.armed = null;
        if (fire) activate(event, cx);
      });
    return this.handle.is_focused() && !this.field ? this.ring(el, t, inset) : el;
  }

  input(t, el, state, leave) {
    this.stops.push(state);
    if (!this.listening.has(state)) {
      this.listening.add(state);
      state.on("focus", (_event, cx) => {
        this.field = state;
        this.last = state;
        cx.notify();
      });
      state.on("blur", (_event, cx) => {
        if (this.field === state) this.field = null;
        leave?.(cx);
        cx.notify();
      });
    }
    return this.field === state ? this.ring(el, t) : el;
  }

  root(el, leave) {
    if (!this.drawn && this.handle.is_focused()) el.child(this.holder());
    return el.key_context(CONTEXT)
      .on_action("scrapfly.next", (_event, cx) => this.travel(1, cx))
      .on_action("scrapfly.previous", (_event, cx) => this.travel(-1, cx))
      .on_key_down((event, cx) => {
        if (event.key !== "escape") return;
        leave.focus();
        leave.blur();
        this.field = null;
        this.armed = null;
        cx.notify();
      })
      .on_key_up((event) => {
        if (this.armed?.key === event.key) this.armed = null;
      });
  }

  bind(cx) {
    const saved = JSON.stringify(keys());
    if (saved !== this.savedKeys) {
      cx.bind_keys(Object.entries(TAB_KEYS).map(([keystroke, action]) => ({ keystroke, action, context: CONTEXT })));
      this.savedKeys = saved;
    }
  }

  tend(cx) {
    const held = this.handle.is_focused();
    if (this.held && !held) {
      if (!this.field) this.armed = null;
      cx.notify();
    }
    this.held = held;
  }

  attend(cx) {
    this.bind(cx);
    cx.timer.every(HEARTBEAT_MS, (cx) => this.tend(cx));
  }

  travel(by, cx) {
    const current = this.field ?? (this.handle.is_focused() ? this.at : null);
    this.visit(nextStop(this.stops, current, stopsBefore(this.previous, this.stops, current), by), cx);
  }

  enter(cx) {
    this.visit(entryStop(this.stops, this.last, this.at), cx);
  }

  visit(stop, cx) {
    if (stop === undefined) return;
    if (this.armed) this.armed.stop = null;
    this.last = stop;
    if (typeof stop === "string") {
      this.at = stop;
      this.field = null;
      this.handle.focus();
      this.held = true;
    } else {
      this.field = stop;
      stop.focus();
    }
    this.reveal(stop);
    cx.notify();
  }
}
