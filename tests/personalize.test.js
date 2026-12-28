import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { beforeEach, test } from "node:test";
import { agentMessage, shownUrl, withNote } from "../scrapfly-panel/mods/scrapfly/cli.js";
import {
  lastOptions,
  readSettings,
  SAVED_MAX,
  savedList,
  savedName,
  SCENES,
  tinted,
} from "../scrapfly-panel/mods/scrapfly/model.js";

const app = { data: new Map(), notices: [], writes: [], focuses: 0, props: {}, home: "", exec: () => {} };
globalThis.fakeHerdr = app;

const APP_MODULES = ["herdr", "gpui-kit", "gpui-base"];
const FAKE_APP = `data:text/javascript,${encodeURIComponent(`
  const app = globalThis.fakeHerdr;
  export const shared = (key) => app.data.has(key) ? JSON.parse(app.data.get(key)) : undefined;
  export const setShared = (key, value) => { app.writes.push(key); app.data.set(key, JSON.stringify(value)); };
  export const props = () => app.props;
  export const checking = () => true;
  export const window = () => null;
  export const agents = () => [], spaces = () => [], keys = () => [], layout = () => null;
  export const appHome = () => app.home, closeOverlay = () => {}, run = () => {}, exec = (...args) => app.exec(...args), nextCommand = () => {};
  export class View {}
  export const notify = (notice) => app.notices.push(notice);
  export const settings = () => ({ dark: false });
  export const theme = () => ({});
  export const div = () => {}, image = div, svg = div, h_flex = div, v_flex = div;
  export const Input = {}, Editor = {}, EditorState = { new: () => ({}) };
  export const ScrollHandle = { new: () => ({}) };
  export const InputState = { new: () => {
    let text = "";
    return { value: () => text, set_value: (next) => { text = next; }, on() {}, focus: () => app.focuses++ };
  } };
`)}`;
registerHooks({
  resolve: (specifier, context, next) =>
    APP_MODULES.includes(specifier) ? { url: FAKE_APP, shortCircuit: true } : next(specifier, context),
});

const { shared, setShared } = await import("herdr");
const { InputState } = await import("gpui-base");
const { watchCredits } = await import("../scrapfly-panel/mods/scrapfly/credits.js");
const { Saved } = await import("../scrapfly-panel/mods/scrapfly/saved.js");
const { currentSettings, remember, restored, Settings } = await import("../scrapfly-panel/mods/scrapfly/settings.js");
const { default: Scrapfly } = await import("../scrapfly-panel/mods/scrapfly/main.js");

const PAGE_URL = "https://web-scraping.dev/products";
const SAVED_KEY = "scrapfly.saved";
const SETTINGS_KEY = "scrapfly.settings";
const LAST_KEY = "scrapfly.last";
const PLAIN = { renderJs: false, unblocker: false };
const cx = { notify() {} };

const DEFAULTS = { scene: "web", accent: "blue", compact: false, label: "", message: "", lowCredits: null };
const CHOSEN = { scene: "sea", accent: "green", compact: true, label: "Team Nile", message: "Keep it short", lowCredits: 500 };

const item = (number, extra) => ({ id: `s${number}`, name: `Page ${number}`, url: `https://example.com/${number}`, ...PLAIN, ...extra });

function savedTab() {
  const panel = { url: InputState.new(), options: PLAIN, keyboard: { visit() {} } };
  const saved = new Saved(panel);
  const type = (url, options = PLAIN) => {
    panel.url.set_value(url);
    panel.options = options;
  };
  const save = (url, options) => {
    type(url, options);
    saved.save(cx);
  };
  const rename = (entry, name) => {
    saved.rename(cx, entry);
    saved.name.set_value(name);
    saved.commit(cx);
  };
  return { saved, type, save, rename };
}

function view(props = {}) {
  app.props = props;
  const scrapfly = new Scrapfly();
  scrapfly.init({}, { focus_handle: () => ({ focus: () => app.focuses++, is_focused: () => false }) });
  return scrapfly;
}

beforeEach(() => {
  app.data.clear();
  app.notices.length = 0;
  app.writes.length = 0;
  app.focuses = 0;
});

test("missing or broken saved settings open the panel with its defaults", () => {
  for (const value of [undefined, null, "broken", 42, true, [], [CHOSEN], {}]) {
    assert.deepEqual(readSettings(value), DEFAULTS, JSON.stringify(value));
  }
});

test("one bad setting falls back alone and the user's other choices stay", () => {
  assert.deepEqual(readSettings(CHOSEN), CHOSEN);
  for (const [field, values] of Object.entries({
    scene: ["moon", 1, null],
    accent: ["ansi2", "constructor", null],
    compact: ["yes", 1, null],
    label: [42, ["Team"], null],
    message: [{ text: "hi" }, null],
    lowCredits: [0, -5, 1.5, "500", null],
  })) {
    for (const value of values) {
      assert.deepEqual(readSettings({ ...CHOSEN, [field]: value }), { ...CHOSEN, [field]: DEFAULTS[field] }, `${field}: ${JSON.stringify(value)}`);
    }
  }
});

test("a label keeps 24 characters and a message 500, and a plain emoji counts as one character", () => {
  for (const [field, max] of [["label", 24], ["message", 500]]) {
    for (const character of ["a", "\u{1f98a}"]) {
      const full = character.repeat(max);
      assert.equal(readSettings({ [field]: full })[field], full);
      assert.equal(readSettings({ [field]: `  ${full}${character}` })[field], full);
    }
    const word = "a".repeat(max - 1);
    assert.equal(readSettings({ [field]: `${word} b` })[field], word);
  }
});

test("settings typed in the page are saved together, and a bad credits level keeps the last good one", () => {
  setShared(SETTINGS_KEY, { ...CHOSEN, scene: "moon" });
  const page = new Settings({ account: null });
  page.load();
  page.fields.label.set_value(`  ${"\u{1f98a}".repeat(30)}`);
  page.fields.message.set_value("Answer in French");
  page.fields.lowCredits.set_value("lots");
  page.commit(cx);
  const expected = { ...CHOSEN, scene: "web", label: "\u{1f98a}".repeat(24), message: "Answer in French" };
  assert.deepEqual(currentSettings(), expected);
  assert.match(page.levelError, /whole number/);
  page.fields.lowCredits.set_value("");
  page.commit(cx);
  assert.deepEqual(currentSettings(), { ...expected, lowCredits: null });
  assert.equal(page.levelError, null);
});

const themes = Object.fromEntries(["day", "night"].map((name) => {
  const { colors, ansi } = JSON.parse(readFileSync(new URL(`../scrapfly-workspace/themes/scrapfly-${name}.json`, import.meta.url), "utf8"));
  return [name, Object.freeze({ ...colors, ...Object.fromEntries(ansi.map((color, index) => [`ansi${index}`, color])) })];
}));
const ACCENT_COLORS = { blue: "accent", cyan: "ansi6", green: "ansi2", orange: "ansi3", purple: "ansi5", pink: "ansi1" };

test("an accent recolors only the accent and the main buttons, and blue keeps the theme as it is", () => {
  for (const [name, theme] of Object.entries(themes)) {
    const before = { ...theme };
    for (const [accent, key] of Object.entries(ACCENT_COLORS).slice(1)) {
      const expected = { ...before, accent: before[key], solid: before[key], solid_foreground: before.accent_foreground };
      assert.deepEqual(tinted(theme, { accent }), expected, `${name} ${accent}`);
    }
    for (const accent of ["blue", "gold", undefined]) assert.deepEqual(tinted(theme, { accent }), before, `${name} ${accent}`);
    assert.deepEqual(theme, before);
  }
});

function luminance(hex) {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(first, second) {
  const [dark, light] = [luminance(first), luminance(second)].sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
}

test("text on every accent fill is readable by day and by night", () => {
  assert.equal(Math.round(contrast("#000000", "#ffffff")), 21);
  for (const [name, theme] of Object.entries(themes)) {
    for (const accent of Object.keys(ACCENT_COLORS)) {
      const t = tinted(theme, { accent });
      for (const [fill, text] of [[t.solid, t.solid_foreground], [t.accent, t.accent_foreground]]) {
        const ratio = contrast(fill, text);
        assert.ok(ratio >= 4.5, `${name} ${accent}: ${text} on ${fill} is ${ratio.toFixed(2)}`);
      }
    }
  }
});

test("every scene has a day and a night banner in both copies of the panel", () => {
  for (const copy of ["scrapfly-panel", "scrapfly-workspace"]) {
    for (const scene of SCENES.filter((name) => name !== "off")) {
      for (const time of ["day", "night"]) {
        const file = `../${copy}/mods/scrapfly/art/banner-${scene}-${time}.png`;
        assert.ok(existsSync(new URL(file, import.meta.url)), file);
      }
    }
  }
});

test("the last tab and options come back, and broken ones fall back one by one", () => {
  const defaults = { tab: "scrape", renderJs: false, unblocker: false, maxPages: 10, maxCredits: 50 };
  for (const value of [undefined, null, "broken", 42, []]) assert.deepEqual(lastOptions(value), defaults, JSON.stringify(value));
  const last = { tab: "crawls", renderJs: true, unblocker: true, maxPages: 30, maxCredits: 200 };
  assert.deepEqual(lastOptions(last), last);
  for (const [field, values] of Object.entries({
    tab: ["gone", null],
    renderJs: ["true", 1],
    unblocker: ["true", 1],
    maxPages: [0, -1, 2.5, "30", null],
    maxCredits: [0, -1, 2.5, "200", null],
  })) {
    for (const value of values) {
      assert.deepEqual(lastOptions({ ...last, [field]: value }), { ...last, [field]: defaults[field] }, `${field}: ${JSON.stringify(value)}`);
    }
  }
  setShared(LAST_KEY, { ...last, tab: "gone" });
  remember("maxPages", 75);
  assert.deepEqual(restored(), { ...last, tab: "scrape", maxPages: 75 });
});

test("saving a scrape again moves it to the top under the name the user gave it", () => {
  const { saved, save, rename } = savedTab();
  save(PAGE_URL);
  save("https://example.com/");
  assert.deepEqual(saved.list().map((entry) => entry.name), ["example.com", "web-scraping.dev/products"]);
  const [, products] = saved.list();
  rename(products, "Shop");
  save(PAGE_URL);
  assert.deepEqual(saved.list().map(({ id, name }) => [id, name])[0], [products.id, "Shop"]);
  assert.equal(saved.list().length, 2);

  save(PAGE_URL, { renderJs: true, unblocker: false });
  save(PAGE_URL, { renderJs: false, unblocker: true });
  assert.deepEqual(saved.list().map(({ name, renderJs, unblocker }) => [name, renderJs, unblocker]), [
    ["web-scraping.dev/products", false, true],
    ["web-scraping.dev/products", true, false],
    ["Shop", false, false],
    ["example.com", false, false],
  ]);
  assert.equal(new Set(saved.list().map((entry) => entry.id)).size, 4);
});

test("the 21st saved scrape is refused until one is removed, and a saved one can still move up", () => {
  assert.equal(SAVED_MAX, 20);
  const { saved, save } = savedTab();
  for (let number = 1; number <= 20; number++) save(`https://example.com/${number}`);
  assert.equal(saved.list().length, 20);
  assert.equal(saved.notice(), null);
  const full = saved.list();

  save(PAGE_URL);
  assert.deepEqual(saved.list(), full);
  assert.match(saved.notice(), /20 saved scrapes/);

  save("https://example.com/1");
  assert.equal(saved.list()[0].url, "https://example.com/1");
  assert.equal(saved.list().length, 20);

  saved.remove(cx, full[0].id);
  save(PAGE_URL);
  assert.equal(saved.list()[0].url, PAGE_URL);
  assert.equal(saved.list().length, 20);
});

test("an unreadable saved item is skipped and kept through every write", () => {
  for (const value of [undefined, null, []]) assert.deepEqual(savedList(value), []);
  for (const bad of [
    null,
    "https://example.com/",
    item(2, { id: 2 }),
    item(2, { name: undefined }),
    item(2, { renderJs: "yes" }),
    item(2, { unblocker: undefined }),
    item(2, { url: "javascript:alert(1)" }),
    item(2, { url: "--output=/tmp/page.md" }),
  ]) {
    setShared(SAVED_KEY, [item(1), bad, item(3)]);
    const skipped = shared(SAVED_KEY)[1];
    const { saved, save, rename } = savedTab();
    assert.deepEqual(saved.list(), [item(1), item(3)], JSON.stringify(bad));
    save(PAGE_URL);
    rename(item(1), "Shop");
    saved.remove(cx, "s3");
    assert.deepEqual(shared(SAVED_KEY).map((entry) => entry?.url ?? entry), [PAGE_URL, item(1).url, skipped?.url ?? skipped], JSON.stringify(bad));
    assert.deepEqual(shared(SAVED_KEY).at(-1), skipped, JSON.stringify(bad));
  }
  for (const value of ["broken", 42, { 0: item(1) }]) assert.equal(savedList(value), null, JSON.stringify(value));
});

test("an address with a login is never saved, and an @ elsewhere is fine", () => {
  const { saved, type, save } = savedTab();
  for (const url of [
    "https://user:TOP-SECRET@example.com/",
    "HTTPS://TOP-SECRET@example.com",
    "https://user:TOP%40SECRET@example.com/page",
    "https://example.com/?next=https://user:TOP-SECRET@web-scraping.dev/",
    "https://example.com/?next=https%3A%2F%2Fuser%3ATOP-SECRET%40web-scraping.dev",
  ]) {
    type(url);
    assert.equal(saved.canSave(), false, url);
    assert.match(saved.notice(), /contains a login/, url);
    save(url);
    assert.deepEqual(saved.list(), [], url);
    assert.deepEqual(savedList([item(1), item(2, { url })]), [item(1)], url);
  }
  save("https://example.com/@shop?mail=ops@example.com");
  assert.equal(saved.list().length, 1);
});

test("the values in an address's query never show in the saved list", () => {
  const { saved, save } = savedTab();
  for (const [url, name, shown] of [
    ["https://example.com/a?token=TOP-SECRET&page=2", "example.com/a", "https://example.com/a?…"],
    ["https://example.com?TOP-SECRET", "example.com", "https://example.com?…"],
    ["https://example.com/a/#token=TOP-SECRET", "example.com/a", "https://example.com/a/#…"],
    ["https://example.com/a?next=https://web-scraping.dev/?key=TOP-SECRET#TOP-SECRET", "example.com/a", "https://example.com/a?…"],
    ["https://example.com/a?key=TOP-SECRET\nTOP-SECRET", "example.com/a", "https://example.com/a?…"],
  ]) {
    assert.equal(savedName(url), name);
    assert.equal(shownUrl(url), shown);
  }
  save("web-scraping.dev/products?token=TOP-SECRET");
  assert.equal(saved.list()[0].name, "web-scraping.dev/products");
  assert.equal(saved.list()[0].url, `${PAGE_URL}?token=TOP-SECRET`);
});

test("a personal note is sent as one line that can't pass for an option or a command", () => {
  const message = agentMessage({ url: PAGE_URL, status: 200 }, "/tmp/page.md");
  for (const [note, sent] of [
    ["--json", "--json"],
    ["/clear", "/clear"],
    ["!ls", "!ls"],
    ["$(id)", "$(id)"],
    ["Short answers\n/clear\r\n!ls\u2028--json", "Short answers /clear !ls --json"],
  ]) {
    assert.equal(withNote(readSettings({ message: note }).message, message), `Note: ${sent} ${message}`);
  }
  for (const note of ["", " \n ", undefined]) assert.equal(withNote(readSettings({ message: note }).message, message), message);
});

test("low credits are announced once, also after a restart, and again after a recovery", async () => {
  const read = (remaining, watch = watchCredits) => {
    watch({ remaining }, 100);
    return app.notices.length;
  };
  assert.equal(read(100), 0);
  assert.equal(read(99), 1);
  assert.match(app.notices[0].body, /^99 credits/);
  assert.equal(read(98), 1);
  const restarted = await import("../scrapfly-panel/mods/scrapfly/credits.js?restarted");
  assert.notEqual(restarted.watchCredits, watchCredits);
  assert.equal(read(97, restarted.watchCredits), 1);
  assert.equal(read(5000), 1);
  assert.equal(read(0), 2);
});

test("low credits stay silent without an account or with the warning off, and a failed read doesn't repeat it", () => {
  watchCredits(null, 100);
  watchCredits({ remaining: 0 }, null);
  assert.equal(app.notices.length, 0);
  watchCredits({ remaining: 5 }, 100);
  watchCredits(null, 100);
  watchCredits({ remaining: 5 }, 100);
  assert.equal(app.notices.length, 1);
});

test("a new credits level warns right away when the account is already below it", () => {
  const page = new Settings({ account: { remaining: 300 } });
  const setLevel = (text) => {
    page.load();
    page.fields.lowCredits.set_value(text);
    page.commit(cx);
    return app.notices.length;
  };
  assert.equal(setLevel("200"), 0);
  assert.equal(setLevel("400"), 1);
  assert.equal(setLevel("400"), 1);
  assert.equal(setLevel("500"), 2);
  assert.equal(setLevel(""), 2);
});

test("text typed in the settings page is saved when the panel goes away", () => {
  setShared(SETTINGS_KEY, CHOSEN);
  const panel = view();
  panel.toggleSettings(cx);
  panel.settings.fields.label.set_value("Team Delta");
  panel.settings.fields.message.set_value("Answer in French");
  panel.settings.fields.lowCredits.set_value("lots");
  panel.close(cx);
  assert.deepEqual(currentSettings(), { ...CHOSEN, label: "Team Delta", message: "Answer in French" });
});

test("a rename still being typed is saved when the panel goes away, without taking the keyboard", () => {
  setShared(SAVED_KEY, [item(1), item(2)]);
  const panel = view();
  panel.saved.rename(cx, item(2));
  panel.saved.name.set_value("Shop");
  app.focuses = 0;
  panel.close(cx);
  assert.deepEqual(shared(SAVED_KEY), [item(1), item(2, { name: "Shop" })]);
  assert.equal(app.focuses, 0);
});

test("closing a panel with nothing left to save writes nothing", () => {
  setShared(SETTINGS_KEY, CHOSEN);
  setShared(SAVED_KEY, [item(1)]);
  app.writes.length = 0;
  view().close(cx);
  const panel = view();
  panel.toggleSettings(cx);
  panel.saved.rename(cx, item(1));
  panel.close(cx);
  assert.deepEqual(app.writes, []);
});

test("closing the launcher button does nothing", () => {
  view({ button: true }).close(cx);
  assert.deepEqual(app.writes, []);
});

function background() {
  const jobs = [];
  const cx = { notify() {}, spawn: (job) => jobs.push(job(cx)) };
  const settle = async () => {
    while (jobs.length) await jobs.shift();
  };
  return { cx, settle };
}

const cliFailure = (error) => async () => ({ code: 1, stdout: "", stderr: JSON.stringify({ error }) });

test("the log in screen goes away when a retry fails for another reason", async () => {
  const panel = view();
  const work = background();
  app.exec = cliFailure({ message: "missing API key" });
  panel.loadAccount(work.cx);
  await work.settle();
  assert.equal(panel.gate, "login");
  app.exec = async () => { throw new Error("network is down"); };
  panel.loadAccount(work.cx);
  await work.settle();
  assert.equal(panel.gate, null);
  assert.equal(panel.accountError, "network is down");
});

test("an address or crawl ID typed while the last one is being sent stays in its field", async () => {
  const id = "0f9b3c1e-2d4a-4b6c-8e7f-123456789abc";
  for (const next of [null, "https://web-scraping.dev/reviews"]) {
    const { crawls } = view();
    const work = background();
    app.exec = async () => ({ code: 0, stdout: JSON.stringify({ success: true, data: { crawler_uuid: id } }) });
    crawls.url.set_value(PAGE_URL);
    crawls.maxPages.set_value("5");
    crawls.maxCredits.set_value("50");
    crawls.start(work.cx);
    if (next) crawls.url.set_value(next);
    await work.settle();
    assert.equal(crawls.startError, null);
    assert.equal(crawls.url.value(), next ?? "");
  }
  const state = { urls_visited: 1, urls_extracted: 1, urls_failed: 0, urls_skipped: 0, urls_to_crawl: 0, api_credit_used: 1, duration: 1 };
  for (const next of [null, "another"]) {
    const { crawls } = view();
    const work = background();
    app.exec = async () => ({ code: 0, stdout: JSON.stringify({ success: true, data: { terminal: "done", status: { state } } }) });
    crawls.crawlId.set_value(id);
    crawls.add(work.cx);
    if (next) crawls.crawlId.set_value(next);
    await work.settle();
    assert.equal(crawls.addError, null);
    assert.equal(crawls.crawlId.value(), next ?? "");
  }
});

test("Done closes the name field even when the press already saved the name", () => {
  setShared(SAVED_KEY, [item(1)]);
  const { saved } = savedTab();
  saved.rename(cx, item(1));
  saved.name.set_value("Shop");
  saved.press();
  saved.commit(cx);
  saved.rename(cx, item(1));
  assert.equal(saved.renaming, null);
  assert.equal(shared(SAVED_KEY)[0].name, "Shop");
  saved.press();
  saved.rename(cx, item(1));
  assert.equal(saved.renaming, "s1");
});

test("a scrape whose output can't be read says where the page was saved", async (t) => {
  app.home = mkdtempSync(`${tmpdir()}/scrapfly-`);
  t.after(() => {
    rmSync(app.home, { recursive: true });
    app.home = "";
  });
  for (const written of [true, false]) {
    const panel = view();
    const work = background();
    let file;
    app.exec = async (_command, args) => {
      if (args[0] === "scrape") {
        file = args.at(-1);
        if (written) writeFileSync(file, "page");
      }
      return { code: 0, stdout: '{"success": true, "da' };
    };
    panel.scrapeUrl(`${PAGE_URL}?saved=${written}`, PLAIN, work.cx);
    await work.settle();
    assert.equal(panel.scraping, null);
    assert.equal(panel.scrapeError.hint, written ? `The page was saved to ${file}` : null);
    if (written) rmSync(file);
  }
});
