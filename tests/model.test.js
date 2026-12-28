import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { resultFileName } from "../scrapfly-panel/mods/scrapfly/cli.js";
import {
  canRemove,
  crawlList,
  entryStop,
  isStarting,
  localAgents,
  nextStop,
  oldResultFiles,
  panelAction,
  pendingStarts,
  positiveInt,
  pressKey,
  putCrawl,
  releaseActivates,
  splitStarts,
  stopsBefore,
} from "../scrapfly-panel/mods/scrapfly/model.js";

const day = (number) => new Date(Date.UTC(2026, 0, number, 12));
const dailyResults = (count) => Array.from({ length: count }, (_, index) => resultFileName("https://example.com/", day(index + 1)));

test("cleanup deletes the oldest results by date and leaves the 20 newest", () => {
  const site = (number) => `https://${String.fromCharCode(123 - number)}.example.com/`;
  const names = Array.from({ length: 23 }, (_, index) => resultFileName(site(index + 1), day(index + 1)));
  const shuffled = [...names.slice(10), ...names.slice(0, 10)];
  assert.deepEqual(oldResultFiles(shuffled, day(23)).sort(), names.slice(0, 3).sort());
});

test("a result outside the 20 newest is kept for exactly 7 days and deleted a second later", () => {
  const names = dailyResults(21);
  const weekOld = day(8);
  assert.deepEqual(oldResultFiles(names, weekOld), []);
  assert.deepEqual(oldResultFiles(names, new Date(weekOld.getTime() + 1000)), [names[0]]);
});

test("cleanup deletes nothing when every result is recent or only 20 are left", () => {
  const recent = Array.from({ length: 30 }, (_, hour) =>
    resultFileName("https://example.com/", new Date(day(1).getTime() + hour * 3_600_000)));
  assert.deepEqual(oldResultFiles(recent, day(3)), []);
  assert.deepEqual(oldResultFiles(dailyResults(20), day(365)), []);
});

test("cleanup never picks a file the panel didn't write", () => {
  const foreign = ["notes.md", ".env", "example.com-2026.md", "example.com-20260101-120000.txt", "../example.com-20260101-120000.md"];
  assert.deepEqual(oldResultFiles(foreign, day(365), 0), []);
});

test("every scraped address gets a file name that stays in the folder and that cleanup recognizes", () => {
  for (const url of [
    "https://web-scraping.dev/products?page=2#top",
    "https://example.com/../../etc/passwd",
    "https://user:TOP-SECRET@example.com/private?token=TOP-SECRET",
    "https://\u0645\u062b\u0627\u0644/",
    `https://example.com/${"long-".repeat(100)}`,
  ]) {
    const name = resultFileName(url, day(1));
    assert.deepEqual(oldResultFiles([name], day(365), 0), [name]);
    assert.doesNotMatch(name, /[/\\]|\.\.|top-secret/i);
    assert.ok(name.length <= 100);
  }
});

test("adding a crawl by ID puts a new one first and updates a known one in place", () => {
  const list = [
    { id: "b", url: "https://example.com", state: "running", visited: 1 },
    { id: "a", url: "https://web-scraping.dev", state: "done", visited: 5 },
  ];
  assert.deepEqual(putCrawl(list, { id: "c", state: "running" }).map((crawl) => crawl.id), ["c", "b", "a"]);
  assert.deepEqual(putCrawl(list, { id: "b", state: "done", visited: 8 }), [
    { id: "b", url: "https://example.com", state: "done", visited: 8 },
    list[1],
  ]);
  assert.deepEqual(putCrawl(list, { id: "a", state: "running", visited: 2 }), list);
});

test("only agents on this computer are offered, the focused one first", () => {
  const spaces = [{ id: "local", machine: null }, { id: "remote", machine: "server" }];
  const agents = [
    { id: "idle", space: "local", focused: false },
    { id: "far", space: "remote", focused: true },
    { id: "current", space: "local", focused: true },
    { id: "orphan", space: "closed", focused: false },
  ];
  assert.deepEqual(localAgents(agents, spaces).map((agent) => agent.id), ["current", "idle"]);
});

test("a spending limit is read only from a plain whole number above zero", () => {
  assert.equal(positiveInt(" 250 "), 250);
  for (const text of ["", "0", "-5", "1.5", "1e3", "0x10", "10 pages", "99999999999999999999"]) {
    assert.equal(positiveInt(text), null, JSON.stringify(text));
  }
});

test("a saved crawl list that can't be read is told apart from an empty one", () => {
  assert.deepEqual(crawlList(undefined), []);
  assert.deepEqual(crawlList(null), []);
  const list = [{ id: "a", state: "done" }];
  assert.deepEqual(crawlList(list), list);
  for (const value of ["[]", {}]) assert.equal(crawlList(value), null, JSON.stringify(value));
  for (const bad of [null, { id: 1, state: "done" }, { id: "a", state: "paused" }, { id: "a", state: "done", url: 5 }]) {
    assert.deepEqual(crawlList([bad, ...list]), list, JSON.stringify(bad));
  }
  assert.deepEqual(pendingStarts(undefined), {});
  for (const value of [[], "x", { a: null }, { a: { url: "https://example.com" } }]) {
    assert.equal(pendingStarts(value), null, JSON.stringify(value));
  }
});

test("a recent start is starting, an old or failed one is doubtful", () => {
  const pending = {
    waiting: { url: "a", startedAt: 1000 },
    failed: { url: "b", startedAt: 1000, failed: true },
  };
  const keys = (now) => Object.values(splitStarts(pending, now)).map((entries) => entries.map(([key]) => key));
  assert.deepEqual(keys(161_000), [["waiting"], ["failed"]]);
  assert.deepEqual(keys(161_001), [[], ["waiting", "failed"]]);
});

test("a second start of the same address is refused only while the first is recent", () => {
  const pending = { one: { url: "a", startedAt: 1000 }, two: { url: "b", startedAt: 1000, failed: true } };
  assert.equal(isStarting(pending, "a", 161_000), true);
  assert.equal(isStarting(pending, "a", 161_001), false);
  assert.equal(isStarting(pending, "b", 2000), false);
  assert.equal(isStarting(pending, "c", 2000), false);
});

test("a running crawl can be removed only when its status can't be read", () => {
  assert.equal(canRemove({ state: "running" }, false), false);
  assert.equal(canRemove({ state: "running" }, true), true);
  assert.equal(canRemove({ state: "done" }, false), true);
});

const panel = (extra) => ({ id: "my-panel", type: "block", content: { mod: "scrapfly", props: { brand: true } }, ...extra });
const button = { id: "scrapfly-button", type: "block", content: { mod: "scrapfly", props: { button: true, brand: true } } };
const files = (extra) => ({ id: "files", type: "block", content: { mod: "files" }, ...extra });
const root = (...children) => ({ id: "root", type: "row", children });
const stack = (active, ...children) => root(button, { id: "side", type: "stack", active, children });

const OPEN = { shown: null, commands: [["mod.open", { name: "scrapfly" }]] };
const HIDE = { shown: true, commands: [["layout.hide", { id: "my-panel" }]] };
const SELECT = ["layout.select", { stack: "side", child: "my-panel" }];
const show = (id) => ["layout.show", { id }];

for (const [title, layout, expected] of [
  ["opens the floating window when there is no layout", null, OPEN],
  ["opens the floating window when the layout has no Scrapfly block", root(files()), OPEN],
  ["opens the floating window when the only Scrapfly block is the button itself", root(button, files()), OPEN],
  ["hides a docked panel by the ID the layout gave it", root(button, files(), panel()), HIDE],
  ["shows a hidden panel", root(button, panel({ hidden: true })), { shown: false, commands: [show("my-panel")] }],
  [
    "shows the hidden column around a panel",
    root(button, { id: "column", type: "column", hidden: true, children: [panel()] }),
    { shown: false, commands: [show("column")] },
  ],
  [
    "shows both a hidden panel and the hidden column around it",
    root(button, { id: "column", type: "column", hidden: true, children: [panel({ hidden: true })] }),
    { shown: false, commands: [show("column"), show("my-panel")] },
  ],
  ["brings forward a panel behind another tab of a stack", stack("files", files(), panel()), { shown: false, commands: [SELECT] }],
  [
    "shows and brings forward a hidden panel in a stack",
    stack("files", files(), panel({ hidden: true })),
    { shown: false, commands: [show("my-panel"), SELECT] },
  ],
  ["hides a panel that is the open tab of a stack", stack("my-panel", files(), panel()), HIDE],
  [
    "hides the stack when its other tabs are hidden",
    stack("files", files({ hidden: true }), panel()),
    { shown: true, commands: [["layout.hide", { id: "side" }]] },
  ],
  ["hides a panel the stack fell back to because its open tab is gone", stack("closed", panel(), files()), HIDE],
  ["brings forward a panel when the stack fell back to another tab", stack("closed", files(), panel()), { shown: false, commands: [SELECT] }],
  [
    "hides the whole column when the panel is all it holds",
    root(button, { id: "column", type: "column", children: [panel()] }),
    { shown: true, commands: [["layout.hide", { id: "column" }]] },
  ],
  [
    "hides the outermost wrapper that shows only the panel",
    root(button, { id: "outer", type: "row", children: [files({ hidden: true }), { id: "inner", type: "column", children: [panel()] }] }),
    { shown: true, commands: [["layout.hide", { id: "outer" }]] },
  ],
  ["hides only the panel when its column shows something else", root(button, { id: "column", type: "column", children: [files(), panel()] }), HIDE],
  ["never hides the whole layout", root(panel()), HIDE],
  ["hides a panel that floats over the layout", { ...root(button, files()), floating: [panel()] }, HIDE],
]) {
  test(`the Scrapfly button ${title}`, () => {
    assert.deepEqual(panelAction(layout), expected);
  });
}

test("the Scrapfly button hides and shows the panel of the layout we ship", () => {
  const layout = JSON.parse(readFileSync(new URL("../scrapfly-workspace/layouts/scrapfly.json", import.meta.url), "utf8"));
  assert.deepEqual(panelAction(layout), { shown: true, commands: [["layout.hide", { id: "scrapfly" }]] });
  layout.children.find((node) => node.id === "scrapfly").hidden = true;
  assert.deepEqual(panelAction(layout), { shown: false, commands: [show("scrapfly")] });
});

const press = (armed, stop, view = "0", key = "enter", is_held = false) => pressKey(armed, { key, is_held }, stop, view);
const redraw = (armed) => {
  if (armed) armed.drawn = true;
  return armed;
};

test("holding Enter activates the control once, when the key is released", () => {
  for (const is_held of [false, true]) {
    let armed = redraw(press(null, "start"));
    for (let repeat = 0; repeat < 5; repeat++) armed = redraw(press(armed, "start", "0", "enter", is_held));
    armed = press(armed, "start", "0", "enter", is_held);
    assert.equal(releaseActivates(armed, "enter", "start", "0"), true);
    assert.equal(releaseActivates(null, "enter", "start", "0"), false);
  }
});

test("a key pressed on one control and released on another activates neither", () => {
  const armed = redraw(press(null, "start"));
  assert.equal(releaseActivates(armed, "enter", "remove", "0"), false);
  const carried = redraw(press(null, "remove", "0", "enter", true));
  assert.equal(releaseActivates(carried, "enter", "remove", "0"), false);
});

test("releasing a different key than the one pressed doesn't activate the control", () => {
  const armed = redraw(press(null, "start"));
  assert.equal(releaseActivates(armed, "space", "start", "0"), false);
  assert.equal(releaseActivates(armed, "enter", "start", "0"), true);
});

test("a control that scrolled between press and release doesn't activate, even while the key repeats", () => {
  let armed = redraw(press(null, "remove", "0"));
  assert.equal(releaseActivates(armed, "enter", "remove", "-40"), false);
  armed = redraw(press(armed, "remove", "-40"));
  assert.equal(releaseActivates(armed, "enter", "remove", "-40"), false);
  armed = redraw(press(null, "remove", "-40"));
  assert.equal(releaseActivates(armed, "enter", "remove", "-40"), true);
});

test("a key released before the panel redraws doesn't activate the control", () => {
  const armed = press(null, "start");
  assert.equal(releaseActivates(armed, "enter", "start", "0"), false);
  assert.equal(releaseActivates(press(armed, "start"), "enter", "start", "0"), false);
});

test("Tab and Shift+Tab go through every stop and wrap at both ends", () => {
  const field = { name: "url" };
  const stops = ["refresh", field, "start"];
  const walk = (by) => {
    const visited = [];
    let current = null;
    for (let step = 0; step < 4; step++) {
      current = nextStop(stops, current, 0, by);
      visited.push(current);
    }
    return visited;
  };
  assert.deepEqual(walk(1), ["refresh", field, "start", "refresh"]);
  assert.deepEqual(walk(-1), ["start", field, "refresh", "start"]);
});

test("when the focused control disappears, Tab and Shift+Tab go to the ones that were next to it", () => {
  const drawn = ["refresh", "add", "remove", "copy"];
  for (const [gone, next, previous] of [
    ["refresh", "add", "copy"],
    ["add", "remove", "refresh"],
    ["remove", "copy", "add"],
    ["copy", "refresh", "remove"],
  ]) {
    const left = drawn.filter((stop) => stop !== gone);
    assert.equal(nextStop(left, gone, drawn.indexOf(gone), 1), next, `Tab after ${gone}`);
    assert.equal(nextStop(left, gone, drawn.indexOf(gone), -1), previous, `Shift+Tab after ${gone}`);
  }
});

test("a panel without controls has nowhere to move the keyboard to", () => {
  for (const by of [1, -1]) {
    assert.equal(nextStop([], null, 0, by), undefined);
    assert.equal(nextStop([], "start", 2, by), undefined);
  }
  assert.equal(entryStop([], "start", "start"), undefined);
});

test("entering the panel returns to the last used stop still drawn, else the last control, else the first", () => {
  const field = { name: "url" };
  const stops = ["refresh", field, "start"];
  assert.equal(entryStop(stops, field, "start"), field);
  assert.equal(entryStop(stops, { name: "closed" }, "start"), "start");
  assert.equal(entryStop(stops, "removed", "removed"), "refresh");
  assert.equal(entryStop(stops, null, null), "refresh");
});

test("when a whole row disappears, Tab and Shift+Tab go to the controls around it", () => {
  const drawn = ["refresh", "add", "c1-send", "c1-remove", "c2-send", "c2-remove"];
  for (const [row, next, previous] of [["c1", "c2-send", "add"], ["c2", "refresh", "c1-remove"]]) {
    const gone = `${row}-remove`;
    const left = drawn.filter((stop) => !stop.startsWith(row));
    const place = stopsBefore(drawn, left, gone);
    assert.equal(nextStop(left, gone, place, 1), next, `Tab after ${row}`);
    assert.equal(nextStop(left, gone, place, -1), previous, `Shift+Tab after ${row}`);
  }
});

test("a key still down when the keyboard moves on can't activate the next control", () => {
  const armed = { ...pressKey(null, { key: "enter", is_held: false }, "start", "0"), drawn: true, stop: null };
  const repeated = pressKey(armed, { key: "enter", is_held: false }, "remove", "0");
  assert.equal(releaseActivates(repeated, "enter", "remove", "0"), false);
});
