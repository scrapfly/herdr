import assert from "node:assert/strict";
import { test } from "node:test";
import { accentName, agentName, elapsed, groupAgents, rowHeight } from "../scrapfly-workspace/mods/scrapfly-agents/model.js";
import { groupByMachine, machineProblem, swatch } from "../scrapfly-workspace/mods/scrapfly-spaces/model.js";
import { barPadding, findNode, moveIndex, tabName } from "../scrapfly-workspace/mods/scrapfly-tabs/model.js";

const AGENT = { key: "scout", name: "Scout Agent", agent: true };
const SHELL = { key: "shell", name: "zsh", agent: false };
const unnamed = { id: "t2", name: "2", named: false };
const pane = (title, program = AGENT) => ({ terminal: "term-7", title, program });

test("a tab the user named keeps that name while its agent reports a live title", () => {
  assert.equal(tabName({ id: "t1", name: "Release", named: true }, pane("\u2733 Fix login")), "Release");
});

test("an unnamed tab follows its agent's task without the status mark in front", () => {
  for (const [title, name] of [
    ["Fix login", "Fix login"],
    ["\u2733 Fix login", "Fix login"],
    ["\u280b - Fix login", "Fix login"],
    ["[ ! ] Fix login", "Fix login"],
    ["[ . ] Fix login", "Fix login"],
    ["\u2733 [web] Fix login", "[web] Fix login"],
    ["\u2733 Mail ops@example.com about /etc/hosts", "Mail ops@example.com about /etc/hosts"],
    ["\u2733 \u0625\u0635\u0644\u0627\u062d \u0627\u0644\u062f\u062e\u0648\u0644", "\u0625\u0635\u0644\u0627\u062d \u0627\u0644\u062f\u062e\u0648\u0644"],
    ["\u280b \u4fee\u590d\u767b\u5f55", "\u4fee\u590d\u767b\u5f55"],
  ]) {
    assert.equal(tabName(unnamed, pane(title)), name, title);
  }
});

test("an unnamed tab shows the agent's name when its title says nothing about the task", () => {
  for (const title of [
    "",
    undefined,
    "\u2733 ",
    "~/projects/shop",
    "\u2733 ~/projects/shop",
    "/srv/shop",
    "C:\\work\\shop",
    "dev@server",
    "dev@server: ~/shop",
    "\u2733 Scout Agent",
    "scout",
    "term-7",
  ]) {
    assert.equal(tabName(unnamed, pane(title)), "Scout Agent", String(title));
  }
});

test("a tab without an agent shows its program, and one without a pane shows Terminal", () => {
  assert.equal(tabName(unnamed, pane("npm run build", SHELL)), "zsh");
  assert.equal(tabName(unnamed, undefined), "Terminal");
});

test("the side panel is found inside nested blocks, and a layout without one has none", () => {
  const body = { id: "panel-body", type: "stack", active: "changes", children: [{ id: "files" }, { id: "changes" }] };
  const panel = { id: "panel", type: "column", hidden: true, children: [{ type: "block" }, body] };
  const root = { type: "row", children: [{ id: "sidebar", type: "block" }, { type: "column", children: [{ id: "tabs" }, panel] }] };
  assert.equal(findNode(root, "panel"), panel);
  assert.equal(findNode(root, "panel-body"), body);
  assert.equal(findNode({ type: "row", children: [{ id: "sidebar" }] }, "panel"), null);
  assert.equal(findNode(null, "panel"), null);
});

test("a dragged tab lands in the place of the tab it is dropped on, in both directions", () => {
  const tabs = ["a", "b", "c", "d"].map((id) => ({ id }));
  const drop = (dragged, target) => {
    const position = moveIndex(tabs, target);
    const order = tabs.map((tab) => tab.id).filter((id) => id !== dragged);
    order.splice(position - 1, 0, dragged);
    return { position, order: order.join("") };
  };
  assert.deepEqual(drop("a", "c"), { position: 3, order: "bcad" });
  assert.deepEqual(drop("a", "d"), { position: 4, order: "bcda" });
  assert.deepEqual(drop("d", "b"), { position: 2, order: "adbc" });
  assert.deepEqual(drop("d", "a"), { position: 1, order: "dabc" });
});

test("the tab bar starts past the macOS window buttons when the sidebar is hidden or narrow", () => {
  assert.equal(barPadding(16, 0, 1), 80);
  assert.equal(barPadding(undefined, 0, 1), 80);
  assert.equal(barPadding(24, 0, 1), 88);
  assert.equal(barPadding(16, 44, 1), 36);
});

test("the tab bar keeps its 8 px edge when the sidebar already covers the window buttons", () => {
  assert.equal(barPadding(16, 240, 1), 8);
  assert.equal(barPadding(16, 72, 1), 8);
  assert.equal(barPadding(16, 71, 1), 9);
});

test("the space left for the window buttons follows the zoom", () => {
  assert.equal(barPadding(16, 0, 2), 40);
  assert.equal(barPadding(16, 0, 0.5), 160);
  assert.equal(barPadding(16, 100, 0.5), 60);
  assert.equal(barPadding(16, 44, 2), 8);
});

const groupIds = (spaces, known) => groupByMachine(spaces, known).map((group) => [group.machine, group.spaces.map((space) => space.id)]);

test("spaces on this computer alone make a single group in their own order", () => {
  assert.deepEqual(groupIds([{ id: "z", machine: null }, { id: "a", machine: null }], []), [[null, ["z", "a"]]]);
});

test("this computer comes first, then every machine by name, with or without spaces", () => {
  const spaces = [
    { id: "web/2", machine: "web" },
    { id: "local", machine: null },
    { id: "gone/1", machine: "gone" },
    { id: "web/1", machine: "web" },
  ];
  const expected = [[null, ["local"]], ["build", []], ["gone", ["gone/1"]], ["web", ["web/2", "web/1"]]];
  assert.deepEqual(groupIds(spaces, ["web", "build"]), expected);
  assert.deepEqual(groupIds(spaces, ["build", "web"]), expected);
  assert.deepEqual(groupIds([spaces[0]], ["web"]), [[null, []], ["web", ["web/2"]]]);
});

test("a machine that can't be used says why, and a working or loading one says nothing", () => {
  assert.equal(machineProblem("needs_login", "unavailable"), "needs login");
  assert.equal(machineProblem("disconnected", "ready"), "disconnected");
  assert.equal(machineProblem("connected", "unavailable"), "not connected");
  assert.equal(machineProblem(undefined, "unavailable"), "not connected");
  assert.equal(machineProblem("connected", "ready"), null);
  assert.equal(machineProblem(undefined, "loading"), null);
});

const themeColors = (name) => Object.fromEntries(["ansi1", "ansi2", "ansi3", "ansi4", "ansi5", "ansi6"].map((key) => [key, `${name}-${key}`]));

test("a space keeps its saved color, as an exact hex or as the current theme's color", () => {
  assert.equal(swatch("s1", "#f97316", themeColors("day")), "#f97316");
  assert.equal(swatch("s1", "ansi5", themeColors("day")), "day-ansi5");
  assert.equal(swatch("s1", "ansi5", themeColors("night")), "night-ansi5");
});

test("a space without a usable saved color always gets the same one, and spaces differ", () => {
  const day = themeColors("day");
  const ids = Array.from({ length: 30 }, (_, index) => `server/space-${index}`);
  for (const id of ids) {
    const color = swatch(id, undefined, day);
    assert.ok(Object.values(day).includes(color), id);
    assert.equal(swatch(id, "old-theme-color", day), color);
    assert.equal(swatch(id, { color: "#f00" }, day), color);
    assert.equal(swatch(id, 7, day), color);
    assert.equal(swatch(id, undefined, themeColors("night")), color.replace("day", "night"));
  }
  assert.ok(new Set(ids.map((id) => swatch(id, undefined, day))).size > 1);
});

test("agents that need the user come first, empty groups are left out and an unknown status counts as idle", () => {
  const agents = [
    { address: "1", status: "idle" },
    { address: "2", status: "working" },
    { address: "3", status: "paused" },
    { address: "4", status: "blocked" },
    { address: "5", status: "working" },
  ];
  const groups = (list) => groupAgents(list).map((group) => [group.status, group.agents.map((agent) => agent.address)]);
  assert.deepEqual(groups(agents), [["blocked", ["4"]], ["working", ["2", "5"]], ["idle", ["1", "3"]]]);
  assert.deepEqual(groups([agents[0], { address: "6", status: "done" }]), [["done", ["6"]], ["idle", ["1"]]]);
  assert.deepEqual(groups([]), []);
});

test("an agent is called by its pane, then its named tab, its task, its space and its program", () => {
  const agent = { pane_name: "Reviewer", tab_name: "Release", tab_index: 2, title: "\u2733 Fix login", space_name: "shop", program: AGENT };
  assert.equal(agentName(agent), "Reviewer");
  assert.equal(agentName({ ...agent, pane_name: null }), "Release");
  const unnamedTab = { ...agent, pane_name: null, tab_name: "2" };
  assert.equal(agentName(unnamedTab), "Fix login");
  assert.equal(agentName({ ...unnamedTab, title: "\u280b \u4fee\u590d\u767b\u5f55" }), "\u4fee\u590d\u767b\u5f55");
  assert.equal(agentName({ ...unnamedTab, title: "\u2733 Scout Agent" }), "shop");
  assert.equal(agentName({ ...unnamedTab, title: "", space_name: "" }), "Scout Agent");
});

test("time in a state moves from minutes to hours to days exactly at each boundary", () => {
  const now = Date.UTC(2026, 0, 10);
  const minute = 60_000;
  const hour = 60 * minute;
  for (const [ago, text] of [
    [0, "<1m"],
    [minute - 1, "<1m"],
    [minute, "1m"],
    [hour - 1, "59m"],
    [hour, "1h"],
    [24 * hour - 1, "23h"],
    [24 * hour, "1d"],
    [48 * hour, "2d"],
    [-5 * minute, "<1m"],
  ]) {
    assert.equal(elapsed(now - ago, now), text, String(ago));
  }
  assert.equal(elapsed(null, now), "");
});

test("an agent's title that says nothing about its task is skipped for the space name", () => {
  for (const title of ["~/projects/shop", "\u2733 ~/projects/shop", "/srv/shop", "dev@server: ~/shop", "scout", "Scout Agent", "term-7", "\u2733"]) {
    assert.equal(agentName({ pane_name: null, tab_name: "2", tab_index: 2, space_name: "shop", address: "term-7", title, program: AGENT }), "shop", title);
  }
});

test("a tab the user named with digits keeps that name in the agents list", () => {
  assert.equal(agentName({ pane_name: null, tab_name: "404", tab_index: 2, space_name: "shop", address: "term-7", title: "Fix login", program: AGENT }), "404");
});

test("agents that share a tab show their own task, and the tab name only when they have none", () => {
  const agent = { pane_name: null, tab_name: "Release", tab_index: 1, space_name: "shop", address: "term-7", title: "Fix login", program: AGENT };
  assert.equal(agentName(agent, true), "Fix login");
  assert.equal(agentName({ ...agent, title: "" }, true), "Release");
  assert.equal(agentName({ ...agent, pane_name: "Reviewer" }, true), "Reviewer");
});

test("pinned agents come first, whatever their status, and only once", () => {
  const agent = (id, status, pinned = false) => ({ id, status, pinned });
  const groups = groupAgents([agent("a", "idle", true), agent("b", "blocked"), agent("c", "blocked", true), agent("d", "idle")]);
  assert.deepEqual(groups.map(({ status, agents }) => [status, agents.map(({ id }) => id)]), [["pinned", ["a", "c"]], ["blocked", ["b"]], ["idle", ["d"]]]);
});

test("the agents list falls back to blue and normal rows", () => {
  assert.deepEqual([null, {}, { accent: "toString" }, { accent: "orange" }].map(accentName), ["accent", "accent", "accent", "ansi3"]);
  assert.deepEqual([null, { compact: "yes" }, { compact: true }].map(rowHeight), [28, 28, 22]);
});
