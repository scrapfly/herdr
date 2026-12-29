import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, ScrollHandle } from "gpui-base";
import { setShared, shared } from "herdr";
import { cleanUrl, hideLogin, shownUrl } from "./cli.js";
import { hasLogin, isSaved, SAVED_MAX, savedList, savedName, saveScrape, withSkipped } from "./model.js";

const SAVED_KEY = "scrapfly.saved";

export class Saved {
  constructor(panel) {
    this.panel = panel;
    this.scroll = ScrollHandle.new();
    this.name = InputState.new();
    this.name.on("submit", (_event, cx) => this.commit(cx));
    this.renaming = null;
    this.pressed = null;
    this.refused = null;
  }

  list() {
    return savedList(shared(SAVED_KEY));
  }

  change(change) {
    const list = this.list();
    if (list) this.store(change(list));
  }

  store(list) {
    setShared(SAVED_KEY, withSkipped(shared(SAVED_KEY), list, isSaved));
  }

  typed() {
    return cleanUrl(this.panel.url.value());
  }

  canSave() {
    const url = this.typed();
    return Boolean(url) && !hasLogin(url) && Boolean(this.list());
  }

  save(cx) {
    const list = this.list();
    const url = this.typed();
    if (!list || !url || hasLogin(url)) return;
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const next = saveScrape(list, { id, name: savedName(url), url, ...this.panel.options });
    this.refused = next ? null : url;
    if (next) this.store(next);
    cx.notify();
  }

  commit(cx) {
    const id = this.renaming;
    if (!id) return;
    this.renaming = null;
    const name = this.name.value().trim();
    if (name && this.list()?.some((item) => item.id === id && item.name !== name)) {
      this.change((list) => list.map((item) => (item.id === id ? { ...item, name } : item)));
    }
    if (this.panel.keyboard.field === this.name) this.panel.keyboard.visit(`sf-saved-${id}-rename`, cx);
    cx.notify();
  }

  press() {
    this.pressed = this.renaming;
  }

  rename(cx, item) {
    const done = this.renaming === item.id || this.pressed === item.id;
    this.pressed = null;
    this.commit(cx);
    if (done) return;
    this.renaming = item.id;
    this.name.set_value(item.name);
    this.panel.keyboard.visit(this.name, cx);
  }

  remove(cx, id) {
    if (this.renaming === id) this.renaming = null;
    this.refused = null;
    this.change((list) => list.filter((item) => item.id !== id));
    cx.notify();
  }

  notice() {
    const url = this.typed();
    if (url && hasLogin(url)) return "Not saved: this address contains a login.";
    if (url && url === this.refused) return `You have ${SAVED_MAX} saved scrapes. Remove one to save another.`;
    return null;
  }

  row(t, item) {
    const id = `sf-saved-${item.id}`;
    const busy = Boolean(this.panel.scraping);
    const details = [shownUrl(item.url), item.renderJs && "JavaScript", item.unblocker && "Unblocker"].filter(Boolean).join(" · ");
    const run = v_flex().id(`${id}-run`).flex_1().min_w(0).px(4)
      .when(busy, (el) => el.opacity(0.5))
      .when(!busy, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).tooltip("Scrape again. Costs credits."))
      .child(div().truncate().text_size(12).text_color(t.foreground).child(hideLogin(item.name)))
      .child(div().truncate().text_size(11).text_color(t.muted).child(details));
    return h_flex().flex_none().gap(6).items_center()
      .child(this.renaming === item.id ? this.panel.field(t, this.name, (cx) => this.commit(cx))
        : busy ? run
        : this.panel.keyboard.control(t, run, `${id}-run`, (_event, cx) => {
          this.commit(cx);
          this.panel.scrapeUrl(item.url, { renderJs: item.renderJs, unblocker: item.unblocker }, cx);
        }))
      .child(this.panel.button(t, `${id}-rename`, this.renaming === item.id ? "Done" : "Rename", (_event, cx) => this.rename(cx, item))
        .on_mouse_down("left", () => this.press()))
      .child(this.panel.button(t, `${id}-remove`, "Remove", (_event, cx) => this.remove(cx, item.id)));
  }

  unreadable(t) {
    return h_flex().flex_none().gap(8).items_center()
      .child(div().flex_1().min_w(0).text_size(12).text_color(t.ansi1).child("The saved scrapes can't be read"))
      .child(this.panel.button(t, "sf-saved-clear", "Clear list", (_event, cx) => {
        setShared(SAVED_KEY, []);
        cx.notify();
      }));
  }

  render(t) {
    const list = this.list();
    if (!list) return this.unreadable(t);
    const area = v_flex().id("sf-saved").flex_none().when(list.length > 3, (box) => box.h(150).overflow_y_scrollbar()).p(4).gap(4)
      .border(1).border_dashed().border_color(t.border).bg(t.surface);
    return this.panel.keyboard.scroller(area, this.scroll, list.map((item) => () => this.row(t, item)));
  }
}
