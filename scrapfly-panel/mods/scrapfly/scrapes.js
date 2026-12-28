import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { setShared, shared } from "herdr";
import { readdir, readFile } from "fs/promises";
import { agentMessage, shownUrl } from "./cli.js";
import { DASHBOARD, leftoverState, repeatedClick, scrapeRecords } from "./model.js";

const SCRAPES_KEY = "scrapfly.scrapes";
const UNREADABLE = "The unfinished scrape list can't be read";
const owned = new Set();

async function sizeOf(file) {
  const cut = file.lastIndexOf("/");
  const names = await readdir(file.slice(0, cut));
  return names.includes(file.slice(cut + 1)) ? (await readFile(file)).length : null;
}

export class Scrapes {
  constructor(panel) {
    this.panel = panel;
    this.states = new Map();
    this.sizes = new Map();
    this.shownStates = "[]";
    this.checking = false;
  }

  records() {
    return scrapeRecords(shared(SCRAPES_KEY));
  }

  write(change) {
    const records = this.records();
    if (records) setShared(SCRAPES_KEY, change(records));
  }

  refusal() {
    return this.records() ? null : { message: `${UNREADABLE}, so nothing was scraped. Clear it first.`, hint: null };
  }

  add(url, file) {
    const key = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    owned.add(key);
    this.write((records) => ({ ...records, [key]: { url: shownUrl(url), startedAt: Date.now(), file } }));
    return key;
  }

  forget(key) {
    owned.delete(key);
    this.write(({ [key]: _gone, ...rest }) => rest);
  }

  release(key) {
    owned.delete(key);
  }

  leftovers() {
    return Object.entries(this.records() ?? {}).filter(([key]) => !owned.has(key));
  }

  files() {
    const records = this.records();
    return records && new Set(Object.values(records).map((record) => record.file));
  }

  watch(cx) {
    this.show(cx);
    if (this.checking) return;
    const waiting = this.leftovers().filter(([key]) => !["finished", "unknown"].includes(this.states.get(key)));
    if (!waiting.length) return;
    this.checking = true;
    cx.spawn(async (cx) => {
      for (const [key, record] of waiting) await this.check(key, record);
      this.checking = false;
      this.show(cx);
    });
  }

  async check(key, record) {
    try {
      const size = await sizeOf(record.file);
      this.states.set(key, leftoverState(record, Date.now(), size, this.sizes.get(key)));
      this.sizes.set(key, size);
    } catch (error) {
      console.log(`scrapfly: could not check ${record.file} for scrape ${key}: ${error?.message ?? error}`);
      this.states.set(key, "unknown");
    }
  }

  show(cx) {
    const states = JSON.stringify(this.leftovers().map(([key]) => [key, this.states.get(key)]));
    if (states !== this.shownStates) {
      this.shownStates = states;
      cx.notify();
    }
  }

  line(t, key, record) {
    const panel = this.panel;
    const state = this.states.get(key);
    const id = `sf-scrape-${key}`;
    const url = shownUrl(record.url);
    const text = {
      finished: `The scrape of ${url} finished after the panel closed.`,
      running: `The scrape of ${url} is still running.`,
      lost: `The scrape of ${url} may have used credits. No result file was saved.`,
      unknown: `Couldn't check for the result of the scrape of ${url}.`,
    }[state];
    const dismiss = () => panel.button(t, `${id}-dismiss`, "Dismiss", (event, cx) => {
      if (repeatedClick(event)) return;
      this.forget(key);
      cx.notify();
    });
    const dashboard = () => panel.button(t, `${id}-dashboard`, "Dashboard", (_event, cx) => cx.open_url(DASHBOARD), { tip: DASHBOARD });
    return v_flex().flex_none().p(8).gap(4).border(1).border_dashed().border_color(t.border).bg(t.surface)
      .child(div().text_size(12).text_color(state === "lost" || state === "unknown" ? t.ansi3 : t.muted).child(text))
      .when(state === "finished", (el) => el
        .child(h_flex().id(`${id}-path`).min_w(0).tooltip(record.file)
          .child(div().min_w(0).truncate().text_size(11).text_color(t.dim).child(`Saved to ${record.file}`)))
        .child(h_flex().gap(6).flex_wrap()
          .child(panel.sendButton(t, `${id}-send`, key))
          .child(panel.copyButton(t, `${id}-copy`, "Copy path", record.file))
          .child(dismiss()))
        .child(panel.sendPanel(t, `${id}-send`, key, () => agentMessage({ url }, record.file))))
      .when(state === "lost" || state === "unknown", (el) => el.child(h_flex().gap(6).child(dashboard()).child(dismiss())));
  }

  lines(t) {
    if (!this.records()) {
      return [() => h_flex().flex_none().gap(8).items_center()
        .child(div().flex_1().min_w(0).text_size(12).text_color(t.ansi1).child(UNREADABLE))
        .child(this.panel.button(t, "sf-scrapes-clear", "Clear list", (_event, cx) => {
          if (!this.records()) setShared(SCRAPES_KEY, {});
          cx.notify();
        }))];
    }
    return this.leftovers().filter(([key]) => this.states.has(key)).map(([key, record]) => () => this.line(t, key, record));
  }
}
