import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, InputState, Editor, EditorState, ScrollHandle } from "gpui-base";
import { agents, appHome, checking, closeOverlay, exec, layout, nextCommand, props, run, spaces, theme, window as appWindow } from "herdr";
import { mkdir, readdir, unlink } from "fs/promises";
import { agentMessage, cleanUrl, hideLogin, readAccount, resultFileName, scrape, withNote } from "./cli.js";
import { creditsStrip, watchCredits } from "./credits.js";
import { Keyboard } from "./focus.js";
import { DASHBOARD, localAgents, oldResultFiles, panelAction, tinted } from "./model.js";
import { Saved } from "./saved.js";
import { Scrapes } from "./scrapes.js";
import { currentSettings, picture, remember, restored, Settings } from "./settings.js";
import { Browsers, Crawls } from "./tabs.js";

const ACCOUNT_MS = 300_000;
const PREVIEW_CHARS = 20_000;
const SEND_TIMEOUT_MS = 90_000;
const OVERLAY_W = 520;
const OVERLAY_H = 640;
const GATES = {
  missing: { title: "The Scrapfly CLI isn't installed", detail: "Run this command to install it.", command: "curl -fsSL https://scrapfly.io/scrapfly-cli/install | sh" },
  login: { title: "Log in to Scrapfly", detail: "Run this command in a terminal.", command: "scrapfly auth login" },
};

const visible = () => appWindow()?.visible !== false;

export default class Scrapfly extends View {
  init(_props, cx) {
    this.brand = Boolean(props()?.brand);
    this.isButton = Boolean(props()?.button);
    if (this.isButton) {
      this.exit = InputState.new();
      this.keyboard = new Keyboard(cx);
      if (checking()) return;
      this.keyboard.attend(cx);
      this.listen(cx);
      return;
    }
    this.overlay = props()?.overlay ?? null;
    const last = restored();
    this.tab = last.tab;
    this.settingsOpen = false;
    this.gate = null;
    this.quota = false;
    this.account = null;
    this.accountError = null;
    this.accountSeq = 0;
    this.accountBusy = false;
    this.accountAt = 0;
    this.options = { renderJs: last.renderJs, unblocker: last.unblocker };
    this.scraping = null;
    this.result = null;
    this.scrapeError = null;
    this.picker = null;
    this.sending = false;
    this.sent = null;
    this.copied = null;
    this.url = InputState.new({ placeholder: "https://example.com" });
    this.url.on("submit", (_event, cx) => this.submit(cx));
    this.url.on("change", (_event, cx) => cx.notify());
    this.saved = new Saved(this);
    this.scrapes = new Scrapes(this);
    this.viewer = EditorState.new({ language: "text", readonly: true, line_numbers: false, folding: false, soft_wrap: true, font_size: 12 });
    this.crawls = new Crawls(this);
    this.browsers = new Browsers(this);
    this.settings = new Settings(this);
    this.keyboard = new Keyboard(cx);
    this.scrapeScroll = ScrollHandle.new();
    this.pickerScroll = ScrollHandle.new();
    if (checking()) return;
    this.keyboard.attend(cx);
    this.listen(cx);
    this.refresh(cx);
    cx.timer.every(1000, (cx) => this.tick(cx));
  }

  listen(cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        if ((await nextCommand()) === "focus") this.keyboard.enter(cx);
      }
    });
  }

  tick(cx) {
    if (!visible()) return;
    this.keyboard.bind(cx);
    if (this.scraping) cx.notify();
    this.crawls.watchStarts(cx);
    this.scrapes.watch(cx);
    if (this.gate || (!this.overlay && panelAction(layout()).shown === false)) return;
    this.crawls.tick(cx);
    if (this.tab === "browsers") this.browsers.tick(cx);
    if (Date.now() - this.accountAt >= ACCOUNT_MS) this.loadAccount(cx);
  }

  refresh(cx) {
    this.quota = false;
    this.loadAccount(cx);
    this.crawls.resume(cx);
    if (this.tab === "browsers") this.browsers.load(cx);
  }

  problem(error) {
    if (GATES[error?.kind]) this.gate = error.kind;
    if (error?.kind === "quota") this.quota = true;
    return { message: hideLogin(String(error?.message ?? error)), hint: error?.hint ? hideLogin(error.hint) : null };
  }

  loadAccount(cx) {
    const seq = ++this.accountSeq;
    this.accountAt = Date.now();
    this.accountBusy = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const account = await readAccount(exec);
        if (seq !== this.accountSeq) return;
        this.account = account;
        this.accountError = null;
        this.gate = null;
        watchCredits(account, currentSettings().lowCredits);
        if (!account.blocked) {
          this.quota = false;
          this.crawls.stopped = false;
        }
      } catch (error) {
        if (seq !== this.accountSeq) return;
        if (GATES[error?.kind]) this.account = null;
        this.gate = null;
        this.accountError = this.problem(error).message;
      }
      this.accountBusy = false;
      cx.notify();
    });
  }

  close(cx) {
    if (this.isButton) return;
    this.keyboard.field = null;
    this.scrapes.release(this.scraping?.key);
    this.saved.commit(cx);
    if (this.settingsOpen) this.settings.commit(cx);
  }

  openTab(tab, cx) {
    this.saved.commit(cx);
    this.tab = tab;
    remember("tab", tab);
    this.picker = null;
    this.copied = null;
    this.crawls.confirm = null;
    this.browsers.confirm = null;
    if (tab === "browsers") this.browsers.load(cx);
    cx.notify();
  }

  toggleSettings(cx) {
    this.saved.commit(cx);
    if (this.settingsOpen) this.settings.commit(cx);
    else this.settings.load();
    this.settingsOpen = !this.settingsOpen;
    this.picker = null;
    cx.notify();
  }

  submit(cx) {
    if (this.scraping) return;
    const url = cleanUrl(this.url.value());
    if (!url) {
      this.scrapeError = { message: "Enter a web address, like https://example.com", hint: null };
      cx.notify();
      return;
    }
    this.scrapeUrl(url, { ...this.options }, cx);
  }

  scrapeUrl(url, options, cx) {
    if (this.scraping) return;
    const refusal = this.scrapes.refusal();
    if (refusal) {
      this.scrapeError = refusal;
      cx.notify();
      return;
    }
    this.result = null;
    this.picker = null;
    this.sent = null;
    this.scrapeError = null;
    this.scraping = { url, startedAt: Date.now() };
    const folder = `${appHome()}/data/scrapfly`;
    const name = resultFileName(url, new Date());
    const file = `${folder}/${name}`;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await mkdir(folder, { recursive: true });
        this.scraping.key = this.scrapes.add(url, file);
        const result = await scrape(exec, url, { ...options, output: file });
        this.viewer.set_value(result.content.slice(0, PREVIEW_CHARS));
        this.result = { ...result, requested: url, file };
        await this.prune(folder, name);
      } catch (error) {
        this.scrapeError = this.problem(error);
        if (await this.wasSaved(folder, name)) this.scrapeError.hint = `The page was saved to ${file}`;
      }
      if (this.scraping.key) this.scrapes.forget(this.scraping.key);
      this.scraping = null;
      this.loadAccount(cx);
    });
  }

  async wasSaved(folder, name) {
    try {
      return (await readdir(folder)).includes(name);
    } catch (error) {
      console.log(`scrapfly: could not look for ${name} in ${folder}: ${error?.message ?? error}`);
      return false;
    }
  }

  async prune(folder, newest) {
    try {
      const names = await readdir(folder);
      const kept = this.scrapes.files();
      if (!kept) return;
      for (const name of oldResultFiles(names, new Date())) {
        if (name !== newest && !kept.has(`${folder}/${name}`)) await unlink(`${folder}/${name}`);
      }
    } catch (error) {
      console.log(`scrapfly: could not delete old result files in ${folder}: ${error?.message ?? error}`);
    }
  }

  send(cx, key, address, makeText) {
    if (this.sending) return;
    const agent = agents().find((item) => item.address === address);
    this.picker = null;
    if (!agent || agent.status === "blocked") {
      this.sent = { key, bad: true, text: agent ? "That agent is waiting on a question" : "That agent is gone" };
      cx.notify();
      return;
    }
    this.sending = true;
    this.sent = { key, bad: false, text: "Sending…" };
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const response = await exec("hc", ["send", address, withNote(currentSettings().message, makeText()), "--json"], { timeout: SEND_TIMEOUT_MS });
        this.sent = response.code === 0
          ? { key, bad: false, text: `Sent to ${agent.program.name}` }
          : { key, bad: true, text: response.stderr.trim() || response.stdout.trim() || `hc exited with code ${response.code}` };
      } catch (error) {
        const reason = String(error?.message ?? error);
        const late = /took longer than|timed out/i.test(reason);
        this.sent = { key, bad: true, text: late ? "No answer in time. The message may still arrive, so check the agent before sending again." : reason };
      }
      this.sending = false;
      cx.notify();
    });
  }

  launcher(t) {
    const { shown } = panelAction(layout());
    const tip = shown === null ? "Open or close Scrapfly" : shown ? "Hide Scrapfly" : "Show Scrapfly";
    const toggle = h_flex().id("sf-launch").size(26).flex_none().items_center().justify_center().cursor_pointer()
      .when(shown === true, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover)).tooltip(tip)
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      .child(svg("mods/scrapfly/scrapfly.svg").size(16).flex_none().text_color(t.accent));
    this.keyboard.start();
    const bar = h_flex().id("sf-launcher").size_full().items_center().justify_center().bg(t.chrome)
      .when(this.brand, (el) => el.border_b(1).border_dashed().border_color(t.border))
      .child(this.keyboard.control(t, toggle, "sf-launch", () => {
        for (const [command, args] of panelAction(layout()).commands) run(command, args);
      }, -1));
    return this.keyboard.root(bar, this.exit);
  }

  button(t, id, label, click, { primary = false, disabled = false, tip = null } = {}) {
    const el = h_flex().id(id).h(28).px(10).flex_none().items_center().justify_center().text_size(12)
      .when(primary, (el) => el.bg(t.solid).text_color(t.solid_foreground))
      .when(!primary, (el) => el.border(1).border_dashed().border_color(t.border).text_color(t.foreground))
      .when(disabled, (el) => el.opacity(0.5))
      .when(!disabled, (el) => el.cursor_pointer()
        .hover((s) => (primary ? s.opacity(0.85) : s.bg(t.hover))))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .child(label);
    return disabled ? el : this.keyboard.control(t, el, id, click);
  }

  field(t, state, leave) {
    const el = h_flex().h(30).flex_1().min_w(0).px(8).items_center().border(1).border_dashed().border_color(t.input).bg(t.background)
      .child(Input.new(state).flex_1().h_full().text_size(12).text_color(t.foreground));
    return this.keyboard.input(t, el, state, leave);
  }

  spinner(t) {
    return div().flex_none().text_size(13).text_color(t.working).frames(["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"], 90);
  }

  failure(t, error) {
    return v_flex().flex_none().gap(2)
      .child(div().text_size(12).text_color(t.ansi1).child(error.message))
      .when(Boolean(error.hint), (el) => el.child(div().text_size(11).text_color(t.muted).child(error.hint)));
  }

  sendButton(t, id, key) {
    return this.button(t, id, "Send to agent", (_event, cx) => {
      this.picker = this.picker === key ? null : key;
      cx.notify();
    }, { disabled: this.sending });
  }

  copyButton(t, id, label, text) {
    return this.button(t, id, this.copied === id ? "Copied" : label, (_event, cx) => {
      cx.write_to_clipboard(text);
      this.copied = id;
      cx.notify();
    });
  }

  sendPanel(t, id, key, makeText) {
    const list = this.picker === key ? localAgents(agents(), spaces()) : null;
    const sent = this.sent?.key === key ? this.sent : null;
    return v_flex().flex_none().gap(4)
      .when(Boolean(list), (el) => el.child(this.keyboard.scroller(v_flex().id(`${id}-agents`).when(list.length > 5, (box) => box.h(150).overflow_y_scrollbar()).p(4).gap(2)
        .border(1).border_dashed().border_color(t.border).bg(t.surface), this.pickerScroll, [
        list.length === 0 && (() => div().px(6).py(4).text_size(12).text_color(t.muted).child("No agents on this computer")),
        ...list.map((agent) => () => {
          const blocked = agent.status === "blocked";
          const rowId = `${id}-agent-${agent.address}`;
          const row = h_flex().id(rowId).flex_none().px(6).py(4).gap(8).items_center()
            .when(blocked, (row) => row.opacity(0.5).tooltip("Waiting on a question, so it can't take text"))
            .when(!blocked, (row) => row.cursor_pointer().hover((s) => s.bg(t.hover)))
            .child(div().flex_none().text_size(12).text_color(t.foreground).child(agent.program.name))
            .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted).child(`${agent.space_name} / ${agent.tab_name}`))
            .child(div().flex_none().text_size(11).text_color(t[agent.status] ?? t.dim).child(agent.status));
          return blocked ? row : this.keyboard.control(t, row, rowId, (_event, cx) => this.send(cx, key, agent.address, makeText));
        }),
      ])))
      .when(Boolean(sent), (el) => el.child(div().text_size(11).text_color(sent.bad ? t.ansi1 : t.muted).child(sent.text)));
  }

  header(t) {
    const refresh = h_flex().id("sf-refresh").size(24).flex_none().items_center().justify_center().cursor_pointer()
      .hover((s) => s.bg(t.hover)).tooltip("Refresh")
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      .child(this.accountBusy ? this.spinner(t) : div().text_size(14).text_color(t.muted).child("↻"));
    const gear = h_flex().id("sf-gear").size(24).flex_none().items_center().justify_center().cursor_pointer()
      .when(this.settingsOpen, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover)).tooltip(this.settingsOpen ? "Close settings" : "Settings")
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      .child(svg("mods/scrapfly/gear.svg").size(14).flex_none().text_color(this.settingsOpen ? t.accent : t.muted));
    return h_flex().h(40).flex_none().px(12).gap(8).items_center().border_b(1).border_dashed().border_color(t.border)
      .child(svg("mods/scrapfly/scrapfly.svg").size(18).flex_none().text_color(t.accent))
      .child(div().flex_none().text_size(13).font_semibold().text_color(t.foreground).child("Scrapfly"))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted).child(currentSettings().label))
      .child(this.keyboard.control(t, refresh, "sf-refresh", (_event, cx) => this.refresh(cx)))
      .child(this.keyboard.control(t, gear, "sf-gear", (_event, cx) => this.toggleSettings(cx)))
      .when(Boolean(this.overlay), (el) => el.child(this.keyboard.control(t, h_flex().id("sf-close").size(24).flex_none().items_center().justify_center()
        .cursor_pointer().hover((s) => s.bg(t.hover)).tooltip("Close")
        .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
        .child(div().text_size(14).text_color(t.muted).child("✕")), "sf-close", (_event, cx) => {
        this.saved.commit(cx);
        if (this.settingsOpen) this.settings.commit(cx);
        closeOverlay(this.overlay);
      })));
  }

  tabs(t) {
    const running = this.crawls.running();
    const items = [["scrape", "Scrape"], ["crawls", running ? `Crawls (${running} running)` : "Crawls"], ["browsers", "Browsers"]];
    return h_flex().flex_none().flex_wrap().px(8).py(6).gap(4).border_b(1).border_dashed().border_color(t.border)
      .children(items.map(([tab, label]) => this.keyboard.control(t, h_flex().id(`sf-tab-${tab}`).h(26).px(8).gap(5).items_center().cursor_pointer()
        .text_size(12).text_color(this.tab === tab ? t.foreground : t.muted)
        .when(this.tab === tab, (el) => el.bg(t.selected))
        .when(this.tab !== tab, (el) => el.hover((s) => s.bg(t.hover)))
        .child(svg(`mods/scrapfly/${tab}.svg`).size(14).flex_none().text_color(this.tab === tab ? t.accent : t.muted))
        .child(label), `sf-tab-${tab}`, (_event, cx) => this.openTab(tab, cx))));
  }

  blockedLine(t) {
    const text = this.account?.blocked === "suspended" ? "Your Scrapfly account is suspended." : "Your Scrapfly credits are used up.";
    return h_flex().flex_none().px(12).py(6).gap(8).items_center().border_b(1).border_dashed().border_color(t.border)
      .child(div().flex_1().min_w(0).text_size(12).text_color(t.ansi3).child(text))
      .child(this.button(t, "sf-dashboard", "Dashboard", (_event, cx) => cx.open_url(DASHBOARD), { tip: DASHBOARD }));
  }

  gateView(t, compact) {
    const gate = GATES[this.gate];
    return v_flex().gap(compact ? 4 : 10)
      .when(compact, (el) => el.flex_none().px(12).py(8).border_b(1).border_dashed().border_color(t.border))
      .when(!compact, (el) => el.flex_1().min_h(0).p(16).items_center().justify_center())
      .child(div().text_size(13).font_semibold().text_color(t.foreground).child(gate.title))
      .child(div().text_size(12).text_color(t.muted).child(gate.detail))
      .child(div().w_full().p(8).bg(t.raised).text_size(12).text_color(t.foreground).child(gate.command))
      .child(h_flex().gap(8)
        .child(this.button(t, "sf-gate-copy", "Copy", (_event, cx) => cx.write_to_clipboard(gate.command)))
        .child(this.button(t, "sf-gate-retry", this.accountBusy ? "Checking…" : "Try again", (_event, cx) => this.refresh(cx), { primary: true, disabled: this.accountBusy })));
  }

  toggle(t, key, label, tip) {
    const on = this.options[key];
    const el = h_flex().id(`sf-${key}`).h(24).gap(6).items_center().cursor_pointer().px(4)
      .hover((s) => s.bg(t.hover)).tooltip(tip)
      .child(h_flex().size(14).flex_none().items_center().justify_center().border(1).border_dashed().border_color(on ? t.accent : t.input)
        .when(on, (el) => el.bg(t.accent).child(div().text_size(10).text_color(t.accent_foreground).child("✓"))))
      .child(div().text_size(12).text_color(t.foreground).child(label));
    return this.keyboard.control(t, el, `sf-${key}`, (_event, cx) => {
      this.options[key] = !this.options[key];
      remember(key, this.options[key]);
      cx.notify();
    });
  }

  scrapeTab(t) {
    const result = this.result;
    const notice = this.saved.notice();
    const saved = this.saved.list();
    const tab = v_flex().id("sf-scrape-tab").flex_1().min_h(0).overflow_y_scrollbar().p(10).gap(8);
    return this.keyboard.scroller(tab, this.scrapeScroll, [
      () => h_flex().flex_none().gap(6).items_center()
        .child(this.field(t, this.url))
        .when(this.saved.canSave(), (row) => row.child(this.button(t, "sf-save", "Save", (_event, cx) => this.saved.save(cx))))
        .child(this.button(t, "sf-scrape", "Scrape", (_event, cx) => this.submit(cx), { primary: true, disabled: Boolean(this.scraping) })),
      notice && (() => div().flex_none().text_size(11).text_color(t.muted).child(notice)),
      ...this.scrapes.lines(t),
      (!saved || saved.length > 0) && (() => this.saved.render(t)),
      () => h_flex().flex_none().flex_wrap().gap(12)
        .child(this.toggle(t, "renderJs", "Render JavaScript", "Loads the page in a browser. Costs more credits."))
        .child(this.toggle(t, "unblocker", "Unblocker", "Gets past anti-bot protection. Costs more credits.")),
      this.scraping && (() => h_flex().flex_none().gap(8).items_center()
        .child(this.spinner(t))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(hideLogin(this.scraping.url)))
        .child(div().flex_none().text_size(12).text_color(t.dim).child(`${Math.floor((Date.now() - this.scraping.startedAt) / 1000)}s`))),
      this.scrapeError && (() => this.failure(t, this.scrapeError)),
      ...(result ? [
        () => div().flex_none().truncate().text_size(12).text_color(t.foreground).child(hideLogin(result.url)),
        () => h_flex().flex_none().flex_wrap().gap(10).text_size(11).text_color(t.muted)
          .child(div().text_color(result.ok ? t.muted : t.ansi1).child(`HTTP ${result.status}`))
          .child(`${result.cost} ${result.cost === 1 ? "credit" : "credits"}`)
          .child(`${result.duration.toFixed(1)}s`),
        () => div().flex_1().min_h(160).border(1).border_dashed().border_color(t.border).overflow_hidden()
          .child(Editor.new(this.viewer).size_full()),
        result.content.length > PREVIEW_CHARS && (() => div().flex_none().text_size(11).text_color(t.dim)
          .child(`Showing the first ${PREVIEW_CHARS} characters. The saved file has everything.`)),
        () => h_flex().id("sf-path").flex_none().min_w(0).tooltip(result.file)
          .child(div().min_w(0).truncate().text_size(11).text_color(t.dim).child(`Saved to ${result.file}`)),
        () => h_flex().flex_none().flex_wrap().gap(6)
          .child(this.sendButton(t, "sf-send", result))
          .child(this.button(t, "sf-copy", "Copy", (_event, cx) => cx.write_to_clipboard(result.content), { tip: "Copy all of the content" }))
          .when(result.logUrl.startsWith("https://scrapfly.io/"), (row) => row.child(
            this.button(t, "sf-log", "Open log", (_event, cx) => cx.open_url(result.logUrl)))),
        () => this.sendPanel(t, "sf-send", result,
          () => agentMessage({ ...result, url: result.requested }, result.file)),
      ] : []),
    ]);
  }

  body(t) {
    if (this.settingsOpen) return this.settings.render(t);
    if (this.gate && !this.result) return this.gateView(t, false);
    return v_flex().flex_1().min_h(0)
      .when(Boolean(this.gate), (el) => el.child(this.gateView(t, true)))
      .when(this.quota || Boolean(this.account?.blocked), (el) => el.child(this.blockedLine(t)))
      .child(this.tabs(t))
      .child(this.tab === "crawls" ? this.crawls.render(t) : this.tab === "browsers" ? this.browsers.render(t) : this.scrapeTab(t));
  }

  banner(scene) {
    return div().w_full().h(100).flex_none().overflow_hidden().child(picture(scene, 640, 100));
  }

  render() {
    const current = currentSettings();
    const t = tinted(theme(), current);
    const { scene } = current;
    if (this.isButton) return this.launcher(t);
    this.keyboard.start();
    const root = v_flex().id("sf-root").bg(t.chrome)
      .when(this.overlay, (el) => el.w(OVERLAY_W).h(OVERLAY_H).border(1).border_dashed().border_color(t.border))
      .when(!this.overlay, (el) => el.size_full())
      .when(this.brand && !this.overlay, (el) => el.border_l(1).border_dashed().border_color(t.border))
      .when(this.brand && !this.overlay && scene !== "off", (el) => el.child(this.banner(scene)))
      .child(this.header(t))
      .child(v_flex().flex_1().min_h(0)
        .when(Boolean(this.overlay), (el) => el.on_mouse_down("left", (_event, cx) => cx.stop_propagation()))
        .child(this.body(t))
        .when(Boolean(this.account) || !this.gate, (el) => el.child(creditsStrip(t, this.account, this.accountError, current.lowCredits))));
    return this.keyboard.root(root, this.url);
  }
}
