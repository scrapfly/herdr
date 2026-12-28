import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, ScrollHandle } from "gpui-base";
import { exec, setShared, shared } from "herdr";
import { addCrawl, cancelCrawl, cleanUrl, closeBrowser, crawlMessage, hideLogin, isCrawlId, listBrowsers, readCrawl, shownUrl, startCrawl, stopNote, updateCrawl } from "./cli.js";
import { canRemove, crawlList, DASHBOARD, formatDuration, isCrawl, isStarting, pendingStarts, positiveInt, putCrawl, splitStarts, withSkipped } from "./model.js";
import { remember, restored } from "./settings.js";

const CRAWLS_KEY = "scrapfly.crawls";
const PENDING_KEY = "scrapfly.pending";
const CRAWL_MS = 5000;
const BROWSERS_MS = 15_000;
const GATE_KINDS = ["login", "missing"];
const STOP_KINDS = [...GATE_KINDS, "quota"];
const NOTHING_STARTED = [...STOP_KINDS, "rate"];
const UNREADABLE = "The saved crawl list can't be read";
const startedUrls = new Map();
const repeatedClick = (event) => event?.click_count > 1;

export class Crawls {
  constructor(panel) {
    this.panel = panel;
    this.scroll = ScrollHandle.new();
    this.url = InputState.new({ placeholder: "https://example.com" });
    const last = restored();
    this.maxPages = InputState.new({ value: String(last.maxPages) });
    this.maxCredits = InputState.new({ value: String(last.maxCredits) });
    this.crawlId = InputState.new({ placeholder: "Add a crawl by its ID" });
    for (const state of [this.url, this.maxPages, this.maxCredits]) state.on("submit", (_event, cx) => this.start(cx));
    for (const field of ["maxPages", "maxCredits"]) {
      this[field].on("change", () => {
        const value = positiveInt(this[field].value());
        if (value) remember(field, value);
      });
    }
    this.crawlId.on("submit", (_event, cx) => this.add(cx));
    this.starting = false;
    this.adding = false;
    this.startError = null;
    this.addError = null;
    this.pollErrors = new Map();
    this.cancelErrors = new Map();
    this.startKey = null;
    this.shownStarts = "";
    this.cancelling = new Set();
    this.confirm = null;
    this.polling = false;
    this.stopped = false;
    this.polledAt = 0;
  }

  list() {
    return crawlList(shared(CRAWLS_KEY));
  }

  pending() {
    return pendingStarts(shared(PENDING_KEY));
  }

  write(change) {
    const list = this.list();
    if (list) setShared(CRAWLS_KEY, withSkipped(shared(CRAWLS_KEY), change(list), isCrawl));
    return Boolean(list);
  }

  writePending(change) {
    const pending = this.pending();
    if (pending) setShared(PENDING_KEY, change(pending));
    return Boolean(pending);
  }

  forgetStart(key) {
    startedUrls.delete(key);
    this.writePending(({ [key]: _gone, ...rest }) => rest);
  }

  markFailed(key, record) {
    this.writePending((pending) => (pending[key] ? { ...pending, [key]: { ...record, failed: true } } : pending));
  }

  clearUnreadable(cx) {
    if (!this.list()) setShared(CRAWLS_KEY, []);
    if (!this.pending()) setShared(PENDING_KEY, {});
    cx.notify();
  }

  unreadable() {
    return !this.list() || !this.pending();
  }

  starts() {
    return splitStarts(this.pending() ?? {}, Date.now());
  }

  watchStarts(cx) {
    const shown = JSON.stringify(Object.values(this.starts()).map((entries) => entries.map(([key]) => key)));
    if (shown !== this.shownStarts) {
      this.shownStarts = shown;
      cx.notify();
    }
  }

  running() {
    return (this.list() ?? []).filter((crawl) => crawl.state === "running").length;
  }

  tick(cx) {
    if (Date.now() - this.polledAt >= CRAWL_MS) this.poll(cx);
  }

  resume(cx) {
    this.stopped = false;
    this.poll(cx);
  }

  poll(cx) {
    if (this.polling || this.stopped) return;
    const running = (this.list() ?? []).filter((crawl) => crawl.state === "running");
    if (!running.length) return;
    this.polling = true;
    cx.spawn(async (cx) => {
      for (const { id } of running) {
        if (!(await this.read(cx, id))) break;
      }
      this.polling = false;
      this.polledAt = Date.now();
      cx.notify();
    });
  }

  async read(cx, id) {
    try {
      const crawl = await readCrawl(exec, id);
      this.write((list) => updateCrawl(list, crawl));
      this.pollErrors.delete(id);
      if (this.confirm === `remove:${id}`) this.confirm = null;
      if (crawl.state !== "running") {
        this.cancelErrors.delete(id);
        this.panel.loadAccount(cx);
      }
    } catch (error) {
      this.pollErrors.set(id, this.panel.problem(error).message);
      if (STOP_KINDS.includes(error?.kind)) this.stopped = true;
    }
    cx.notify();
    return !this.stopped;
  }

  start(cx) {
    if (this.starting) return;
    const typed = this.url.value();
    const url = cleanUrl(typed);
    const maxPages = positiveInt(this.maxPages.value());
    const maxCredits = positiveInt(this.maxCredits.value());
    const invalid = !url ? "Enter a web address, like https://example.com"
      : !maxPages || !maxCredits ? "Max pages and Max credits must be whole numbers above 0"
      : this.unreadable() ? `${UNREADABLE}, so nothing was started. Clear it first.`
      : isStarting(this.pending(), url, Date.now(), startedUrls) ? `A crawl of ${shownUrl(url)} is already starting. Wait for it to finish.` : null;
    this.startError = invalid ? { message: invalid, hint: null } : null;
    if (invalid) {
      cx.notify();
      return;
    }
    this.starting = true;
    const key = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const record = { url: shownUrl(url), startedAt: Date.now() };
    startedUrls.set(key, hideLogin(url));
    this.startKey = key;
    this.writePending((pending) => ({ ...pending, [key]: record }));
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const crawl = await startCrawl(exec, url, { maxPages, maxCredits });
        this.stopped = false;
        if (this.write((list) => addCrawl(list, { id: crawl.id, url: record.url, state: "running" }))) {
          this.forgetStart(key);
          if (this.url.value() === typed) this.url.set_value("");
        } else {
          this.markFailed(key, record);
          this.startError = { message: `Crawl ${crawl.id} started, but ${UNREADABLE.toLowerCase()}. Clear it, then add the crawl by this ID.`, hint: null };
        }
      } catch (error) {
        this.startError = this.panel.problem(error);
        if (error?.refused || NOTHING_STARTED.includes(error?.kind)) this.forgetStart(key);
        else this.markFailed(key, record);
      }
      this.starting = false;
      cx.notify();
    });
  }

  add(cx) {
    if (this.adding) return;
    const typed = this.crawlId.value();
    const id = typed.trim();
    const invalid = !isCrawlId(id) ? "That isn't a crawl ID" : !this.list() ? `${UNREADABLE}. Clear it first.` : null;
    this.addError = invalid ? { message: invalid, hint: null } : null;
    if (this.addError) {
      cx.notify();
      return;
    }
    this.adding = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const crawl = await readCrawl(exec, id);
        this.stopped = false;
        if (this.write((list) => putCrawl(list, crawl))) {
          if (this.crawlId.value() === typed) this.crawlId.set_value("");
        } else this.addError = { message: `${UNREADABLE}. Clear it first.`, hint: null };
      } catch (error) {
        this.addError = this.panel.problem(error);
      }
      this.adding = false;
      cx.notify();
    });
  }

  cancel(cx, id) {
    if (this.cancelling.has(id)) return;
    this.cancelErrors.delete(id);
    if (this.confirm !== `cancel:${id}`) {
      this.confirm = `cancel:${id}`;
      cx.notify();
      return;
    }
    this.confirm = null;
    this.cancelling.add(id);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await cancelCrawl(exec, id);
        await this.read(cx, id);
      } catch (error) {
        this.cancelErrors.set(id, this.panel.problem(error).message);
      }
      this.cancelling.delete(id);
      cx.notify();
    });
  }

  remove(cx, id) {
    const running = this.list()?.some((crawl) => crawl.id === id && crawl.state === "running");
    if (running && this.confirm !== `remove:${id}`) {
      this.confirm = `remove:${id}`;
      cx.notify();
      return;
    }
    this.confirm = null;
    this.write((list) => list.filter((crawl) => crawl.id !== id || !canRemove(crawl, this.pollErrors.has(id))));
    this.pollErrors.delete(id);
    this.cancelErrors.delete(id);
    cx.notify();
  }

  row(t, crawl) {
    const panel = this.panel;
    const running = crawl.state === "running";
    const color = { running: t.working, done: t.done, failed: t.ansi1 }[crawl.state] ?? t.muted;
    const pollError = this.pollErrors.get(crawl.id);
    const errors = [pollError, running ? this.cancelErrors.get(crawl.id) : null].filter(Boolean);
    const note = stopNote(crawl);
    const counts = crawl.visited === undefined ? "Waiting for status"
      : `${crawl.visited} visited · ${crawl.failed} failed · ${crawl.queued} queued · ${crawl.credits} ${crawl.credits === 1 ? "credit" : "credits"}`;
    const id = `sf-crawl-${crawl.id}`;
    const address = crawl.url ? shownUrl(crawl.url) : crawl.id;
    const cancelling = this.cancelling.has(crawl.id);
    return v_flex().flex_none().p(8).gap(4).border(1).border_dashed().border_color(t.border).bg(t.surface)
      .child(h_flex().gap(8).items_center()
        .child(h_flex().id(`${id}-url`).flex_1().min_w(0).tooltip(address)
          .child(div().min_w(0).truncate().text_size(12).text_color(t.foreground).child(address)))
        .child(div().flex_none().text_size(11).text_color(color).child(crawl.state)))
      .child(div().text_size(11).text_color(t.muted).child(counts))
      .when(Boolean(note), (el) => el.child(div().text_size(11).text_color(t.ansi3).child(`Stopped early: ${note}`)))
      .children(errors.map((error) => div().text_size(11).text_color(t.ansi1).child(error)))
      .child(h_flex().gap(6).flex_wrap()
        .when(running, (el) => el.child(panel.button(t, `${id}-cancel`,
          cancelling ? "Cancelling…" : this.confirm === `cancel:${crawl.id}` ? "Confirm cancel" : "Cancel",
          (event, cx) => {
            if (!repeatedClick(event)) this.cancel(cx, crawl.id);
          }, { disabled: cancelling })))
        .when(crawl.state === "done", (el) => el.child(panel.sendButton(t, `${id}-send`, crawl.id)))
        .when(canRemove(crawl, Boolean(pollError)), (el) => el.child(panel.button(t, `${id}-remove`, this.confirm === `remove:${crawl.id}` ? "Confirm remove" : "Remove",
          (event, cx) => {
            if (!running || !repeatedClick(event)) this.remove(cx, crawl.id);
          },
          { tip: running ? "Removes it from this list only. It may still be running." : "Removes it from this list only" })))
        .child(panel.copyButton(t, `${id}-copy`, "Copy ID", crawl.id)))
      .when(crawl.state === "done", (el) => el.child(panel.sendPanel(t, `${id}-send`, crawl.id,
        () => crawlMessage({ ...crawl, url: crawl.url ?? crawl.id }))));
  }

  startLine(t, [key, start], doubtful) {
    const id = `sf-start-${key}`;
    return v_flex().flex_none().p(8).gap(4).border(1).border_dashed().border_color(t.border).bg(t.surface)
      .child(div().text_size(12).text_color(doubtful ? t.ansi3 : t.muted).child(doubtful
        ? `This crawl may have started: ${shownUrl(start.url)}. Check your dashboard before starting it again.`
        : `Starting a crawl of ${shownUrl(start.url)}…`))
      .when(doubtful, (el) => el.child(h_flex().gap(6)
        .child(this.panel.button(t, `${id}-dashboard`, "Dashboard", (_event, cx) => cx.open_url(DASHBOARD), { tip: DASHBOARD }))
        .child(this.panel.button(t, `${id}-dismiss`, "Dismiss", (_event, cx) => {
          this.forgetStart(key);
          cx.notify();
        }))));
  }

  unreadableLine(t) {
    return h_flex().flex_none().gap(8).items_center()
      .child(div().flex_1().min_w(0).text_size(12).text_color(t.ansi1).child(UNREADABLE))
      .child(this.panel.button(t, "sf-crawl-clear", "Clear list", (_event, cx) => this.clearUnreadable(cx)));
  }

  render(t) {
    const panel = this.panel;
    const list = this.list();
    const { starting, doubtful } = this.starts();
    const elsewhere = starting.filter(([key]) => !this.starting || key !== this.startKey);
    const labelled = (label, state) => h_flex().flex_1().min_w(110).gap(6).items_center()
      .child(div().flex_none().text_size(11).text_color(t.muted).child(label))
      .child(panel.field(t, state));
    const area = v_flex().id("sf-crawls").flex_1().min_h(0).overflow_y_scrollbar().p(10).gap(8);
    return panel.keyboard.scroller(area, this.scroll, [
      () => h_flex().flex_none().child(panel.field(t, this.url)),
      () => h_flex().flex_none().flex_wrap().gap(8).items_center()
        .child(labelled("Max pages", this.maxPages))
        .child(labelled("Max credits", this.maxCredits))
        .child(panel.button(t, "sf-crawl-start", this.starting ? "Starting…" : "Start", (_event, cx) => this.start(cx),
          { primary: true, disabled: this.starting })),
      this.startError && (() => panel.failure(t, this.startError)),
      () => h_flex().flex_none().gap(6).items_center()
        .child(panel.field(t, this.crawlId))
        .child(panel.button(t, "sf-crawl-add", this.adding ? "Adding…" : "Add", (_event, cx) => this.add(cx), { disabled: this.adding })),
      this.addError && (() => panel.failure(t, this.addError)),
      ...elsewhere.map((start) => () => this.startLine(t, start, false)),
      ...doubtful.map((start) => () => this.startLine(t, start, true)),
      this.unreadable() && (() => this.unreadableLine(t)),
      list?.length === 0 && !starting.length && !doubtful.length && (() => div().py(12).text_size(12).text_color(t.dim).child("No crawls yet")),
      ...(list ?? []).map((crawl) => () => this.row(t, crawl)),
    ]);
  }
}

export class Browsers {
  constructor(panel) {
    this.panel = panel;
    this.scroll = ScrollHandle.new();
    this.sessions = null;
    this.error = null;
    this.seq = 0;
    this.loading = false;
    this.loadedAt = 0;
    this.confirm = null;
    this.closing = new Set();
    this.closeErrors = new Map();
  }

  tick(cx) {
    if (!this.loading && Date.now() - this.loadedAt >= BROWSERS_MS) this.load(cx);
  }

  load(cx) {
    const seq = ++this.seq;
    this.loading = true;
    this.loadedAt = Date.now();
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const sessions = await listBrowsers(exec);
        if (seq !== this.seq) return;
        this.sessions = sessions;
        this.error = null;
      } catch (error) {
        if (seq !== this.seq) return;
        if (GATE_KINDS.includes(error?.kind)) this.sessions = null;
        this.error = this.panel.problem(error);
      }
      this.loading = false;
      cx.notify();
    });
  }

  close(cx, id) {
    if (this.closing.has(id)) return;
    if (this.confirm !== id) {
      this.confirm = id;
      cx.notify();
      return;
    }
    this.confirm = null;
    this.closing.add(id);
    this.closeErrors.delete(id);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await closeBrowser(exec, id);
        this.load(cx);
      } catch (error) {
        this.closeErrors.set(id, this.panel.problem(error).message);
      }
      this.closing.delete(id);
      cx.notify();
    });
  }

  row(t, session) {
    const id = `sf-browser-${session.id}`;
    const closing = this.closing.has(session.id);
    const error = this.closeErrors.get(session.id);
    return v_flex().flex_none().p(8).gap(4).border(1).border_dashed().border_color(t.border).bg(t.surface)
      .child(h_flex().gap(8).items_center()
        .child(h_flex().id(`${id}-id`).flex_none().tooltip(session.id)
          .child(div().text_size(12).text_color(t.foreground).child(session.id.slice(0, 8))))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted)
          .child(`${session.pool} · ${formatDuration(session.runtimeMs)}`))
        .child(this.panel.button(t, `${id}-close`, closing ? "Closing…" : this.confirm === session.id ? "Confirm close" : "Close",
          (event, cx) => {
            if (!repeatedClick(event)) this.close(cx, session.id);
          }, { disabled: closing })))
      .when(Boolean(error), (el) => el.child(div().text_size(11).text_color(t.ansi1).child(error)));
  }

  render(t) {
    const sessions = this.sessions;
    const area = v_flex().id("sf-browsers").flex_1().min_h(0).overflow_y_scrollbar().p(10).gap(8);
    return this.panel.keyboard.scroller(area, this.scroll, [
      this.error && (() => this.panel.failure(t, this.error)),
      !sessions && !this.error && (() => div().text_size(12).text_color(t.dim).child("Loading browsers…")),
      sessions?.length === 0 && (() => div().py(12).text_size(12).text_color(t.dim).child("No active cloud browsers")),
      ...(sessions ?? []).map((session) => () => this.row(t, session)),
    ]);
  }
}
