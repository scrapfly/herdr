import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  colorSpace,
  createFolder,
  deleteFolder,
  moveItem,
  renameFolder,
  styleFolder,
  toggleFolder,
} from "../scrapfly-workspace/mods/scrapfly-spaces/edits.js";
import { ICONS, groupByMachine, iconSpec, rowHeight } from "../scrapfly-workspace/mods/scrapfly-spaces/model.js";
import { dropAt, folderMachines, listRows, readTree } from "../scrapfly-workspace/mods/scrapfly-spaces/tree.js";

const FOLDERS = "space.folders";
const PARENTS = "space.folders.parents";
const STYLES = "space.folders.styles";
const COLORS = "space.colors";

const machineOf = (id) => (id.includes("/") ? id.split("/")[0] : null);
const open = (...ids) => ids.map((id) => ({ id, machine: machineOf(id), status: "idle", active: false }));
const folder = (id, spaces = [], extra = {}) => ({ id, name: id, folded: false, on: null, spaces, ...extra });
const space = (id) => ({ kind: "space", id });
const inside = (id) => ({ kind: "folder", id, place: "inside" });
const before = (kind, id) => ({ kind, id, place: "before" });
const after = (kind, id) => ({ kind, id, place: "after" });

function freeze(value) {
  if (typeof value === "object" && value !== null) Object.values(Object.freeze(value)).forEach(freeze);
  return value;
}

const raw = (state) => ({ folders: state[FOLDERS], parents: state[PARENTS], styles: state[STYLES] });

function apply(state, writes, check = () => {}) {
  assert.ok(writes, "the edit was refused");
  return writes.reduce((current, [key, value]) => {
    const next = freeze({ ...current, [key]: value });
    check(next);
    return next;
  }, freeze(state));
}

const rootOf = (state) => state[FOLDERS]?.root ?? [];
const listed = (state) => rootOf(state).flatMap((entry) => (typeof entry === "string" ? entry : entry?.spaces ?? []));

function assertSound(state, earlier = []) {
  const spaces = listed(state);
  assert.equal(new Set(spaces).size, spaces.length, `a space is listed twice: ${spaces}`);
  assert.deepEqual(earlier.filter((id) => !spaces.includes(id)), [], "a space was lost");
  const folders = rootOf(state).filter((entry) => typeof entry !== "string");
  const byId = new Map(folders.map((entry) => [entry.id, entry]));
  assert.equal(byId.size, folders.length, "two folders share an ID");
  for (const entry of folders) {
    for (const id of entry.spaces) assert.equal(machineOf(id), entry.on, `${id} is in a folder of another machine`);
  }
  const parents = state[PARENTS] ?? {};
  for (const [child, parent] of Object.entries(parents)) {
    assert.ok(byId.has(child) && byId.has(parent), `the link ${child} -> ${parent} points to a missing folder`);
    assert.equal(byId.get(child).on, byId.get(parent).on, `the link ${child} -> ${parent} crosses machines`);
    const seen = new Set();
    for (let at = child; at; at = parents[at]) {
      assert.ok(!seen.has(at), `${child} is inside itself`);
      seen.add(at);
    }
  }
  for (const id of Object.values(state[FOLDERS]?.projects ?? {})) assert.ok(byId.has(id), `a project points to the missing folder ${id}`);
  for (const id of Object.keys(state[STYLES] ?? {})) assert.ok(byId.has(id), `a style is left for the missing folder ${id}`);
}

const rowsOf = (state, spaces, machine = null) =>
  listRows(readTree(raw(state)), spaces.filter((item) => item.machine === machine), machine);

const draw = (state, spaces, machine) => rowsOf(state, spaces, machine).map((row) =>
  "  ".repeat(row.depth) + (row.space ? row.space.id : `${row.folder.name}/${row.folder.folded ? ` (${row.count})` : ""}`));

test("a person builds, nests, styles and closes folders, and deleting the outer one keeps every space", () => {
  const spaces = open("api", "web", "docs", "blog");
  const live = spaces.map((item) => item.id);
  let state = {};
  const step = (edit, drawn) => {
    const earlier = listed(state);
    state = apply(state, edit(raw(state)), (next) => assertSound(next, earlier));
    assert.deepEqual(draw(state, spaces), drawn);
  };

  assert.deepEqual(draw(state, spaces), ["api", "web", "docs", "blog"]);
  step((data) => createFolder(data, { id: "w", name: "  Work " }, live), ["Work/", "api", "web", "docs", "blog"]);
  step((data) => moveItem(data, space("web"), inside("w"), live), ["Work/", "  web", "api", "docs", "blog"]);
  step((data) => moveItem(data, space("docs"), inside("w"), live), ["Work/", "  web", "  docs", "api", "blog"]);
  step((data) => moveItem(data, space("api"), before("space", "docs"), live), ["Work/", "  web", "  api", "  docs", "blog"]);
  step((data) => createFolder(data, { id: "c", name: "Clients", parent: "w" }, live),
    ["Work/", "  Clients/", "  web", "  api", "  docs", "blog"]);
  step((data) => moveItem(data, space("docs"), inside("c"), live), ["Work/", "  Clients/", "    docs", "  web", "  api", "blog"]);
  step((data) => renameFolder(data, "w", "Day job"), ["Day job/", "  Clients/", "    docs", "  web", "  api", "blog"]);
  step((data) => styleFolder(data, "w", { color: "ansi2" }), draw(state, spaces));
  step((data) => styleFolder(data, "c", { icon: "globe" }), draw(state, spaces));
  step(() => colorSpace(state[COLORS], "web", "ansi4"), draw(state, spaces));
  step((data) => toggleFolder(data, "w"), ["Day job/ (3)", "blog"]);
  step((data) => deleteFolder(data, "w"), ["Clients/", "  docs", "web", "api", "blog"]);
  assert.deepEqual(state[STYLES], { c: { icon: "globe" } });
  assert.deepEqual(state[COLORS], { web: "ansi4" });
});

test("deleting a nested folder hands its spaces, folders and projects to the folder around it", () => {
  const spaces = open("a", "b", "c");
  const state = {
    [FOLDERS]: { root: [folder("outer", ["a"]), folder("middle", ["b"]), folder("inner", ["c"])], projects: { shop: "middle", site: "inner" } },
    [PARENTS]: { middle: "outer", inner: "middle" },
    [STYLES]: { middle: { color: "ansi1" }, inner: { color: "ansi2" } },
  };
  const next = apply(state, deleteFolder(raw(state), "middle"), (each) => assertSound(each, ["a", "b", "c"]));
  assert.deepEqual(draw(next, spaces), ["outer/", "  inner/", "    c", "  a", "  b"]);
  assert.deepEqual(next[FOLDERS].projects, { shop: "outer", site: "inner" });
  assert.deepEqual(next[STYLES], { inner: { color: "ansi2" } });
  const last = apply(next, deleteFolder(raw(next), "outer"), (each) => assertSound(each, ["a", "b", "c"]));
  assert.deepEqual(last[FOLDERS].projects, { site: "inner" });
});

test("a new folder made from a space takes its place and opens the folder around it", () => {
  const spaces = open("a", "b", "c");
  const live = ["a", "b", "c"];
  const state = { [FOLDERS]: { root: ["a", "b", folder("w", ["c"], { folded: true })], projects: {} } };
  const loose = apply(state, createFolder(raw(state), { id: "n", name: "", space: "b" }, live), assertSound);
  assert.deepEqual(draw(loose, spaces), ["a", "Folder/", "  b", "w/ (1)"]);
  const nested = apply(state, createFolder(raw(state), { id: "n", name: "New", space: "c" }, live), assertSound);
  assert.deepEqual(draw(nested, spaces), ["a", "b", "w/", "  New/", "    c"]);
});

test("dragging among spaces that were never saved moves only the dragged one", () => {
  const spaces = open("a", "b", "c", "d");
  const live = ["server/x", "a", "b", "c", "d"];
  const moved = apply({}, moveItem(raw({}), space("a"), after("space", "c"), live), assertSound);
  assert.deepEqual(draw(moved, spaces), ["b", "c", "a", "d"]);
  const state = { [FOLDERS]: { root: [folder("w")], projects: {} } };
  const between = apply(state, moveItem(raw(state), { kind: "folder", id: "w" }, before("space", "c"), live), assertSound);
  assert.deepEqual(draw(between, spaces), ["a", "b", "w/", "c", "d"]);
});

test("hundreds of random edit sequences never lose, repeat or misplace a space or leave a dead link", () => {
  const all = open("a", "b", "c", "d", "server/a", "server/b", "server/c", "laptop/a");
  const starts = [
    {},
    {
      [FOLDERS]: {
        root: ["b", folder("s1", ["a", "closed"]), folder("s2", ["server/a", "server/closed"], { on: "server", folded: true }), folder("s3", ["c"]), "server/b"],
        projects: { shop: "s1", site: "s3", remote: "s2" },
      },
      [PARENTS]: { s3: "s1" },
      [STYLES]: { s1: { color: "ansi1" }, s3: { icon: "star" } },
      [COLORS]: { a: "ansi2" },
    },
  ];
  const applied = { create: 0, move: 0, delete: 0, toggle: 0, style: 0, color: 0 };

  for (let seed = 1; seed <= 400; seed++) {
    let random = seed;
    const below = (limit) => {
      random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
      return Math.floor((random / 2 ** 32) * limit);
    };
    const pick = (list) => list[below(list.length)];
    let state = freeze(structuredClone(starts[seed % 2]));
    for (let turn = 0; turn < 30; turn++) {
      const spaces = all.filter(() => below(8) > 0);
      const live = spaces.map((item) => item.id);
      const folders = rootOf(state).filter((entry) => typeof entry !== "string");
      const ids = folders.map((entry) => entry.id);
      const item = () => (ids.length > 0 && below(2) ? { kind: "folder", id: pick(ids) } : space(pick(all).id));
      const on = ({ kind, id }) => (kind === "space" ? machineOf(id) : folders.find((entry) => entry.id === id).on);
      const kind = pick(["create", "create", "move", "move", "move", "move", "move", "delete", "toggle", "style", "color"]);
      const label = `seed ${seed}, turn ${turn}, ${kind}`;
      let writes;
      if (kind === "create") {
        const where = pick([{ machine: pick([null, "server", "laptop"]) }, { parent: pick(ids) }, { space: pick(all).id }]);
        writes = createFolder(raw(state), { id: `n${turn}`, name: `New ${turn}`, ...where }, live);
      } else if (kind === "move") {
        const source = item();
        const target = { ...item(), place: pick(["before", "inside", "after"]) };
        writes = moveItem(raw(state), source, target, live);
        if (on(source) !== on(target)) assert.equal(writes, null, `${label}: moved across machines`);
      } else if (kind === "delete") writes = deleteFolder(raw(state), pick(ids) ?? "none");
      else if (kind === "toggle") writes = toggleFolder(raw(state), pick(ids) ?? "none");
      else if (kind === "style") writes = styleFolder(raw(state), pick(ids) ?? "none", { color: pick(["ansi1", "ansi2", null]) });
      else writes = colorSpace(state[COLORS], pick(all).id, pick(["ansi1", null]));
      if (!writes) continue;
      applied[kind] += 1;
      const earlier = listed(state);
      try {
        state = apply(state, writes, (next) => assertSound(next, earlier));
        const opened = { ...state, [FOLDERS]: state[FOLDERS] && { ...state[FOLDERS], root: rootOf(state).map((entry) => (typeof entry === "string" ? entry : { ...entry, folded: false })) } };
        const drawn = [null, "server", "laptop"].flatMap((machine) => rowsOf(opened, spaces, machine).flatMap((row) => row.space?.id ?? []));
        assert.deepEqual(drawn.sort(), [...live].sort());
      } catch (error) {
        error.message = `${label}: ${error.message}`;
        throw error;
      }
    }
  }
  for (const [kind, count] of Object.entries(applied)) assert.ok(count > 300, `${kind} was applied only ${count} times`);
});

test("saved data this version doesn't understand survives every edit", () => {
  const unknown = [{ kind: "divider", label: "Later" }, 42, null, ["odd"], { id: "future", spaces: "all" }];
  const [divider, number, nothing, list, future] = unknown;
  const state = freeze({
    [FOLDERS]: {
      version: 7,
      root: [
        "closed", divider, number,
        folder("w", ["a", "gone"], { note: "keep" }),
        nothing, list,
        folder("n", ["c"], { pinned: true }),
        "b", future,
      ],
      projects: { shop: "w", odd: 5 },
    },
    [PARENTS]: { n: "w", ghost: "elsewhere" },
    [STYLES]: { w: { color: "ansi1", icon: "rocket", glow: 2 }, n: { icon: "comet" }, ghost: { shape: "round" } },
  });
  const live = ["a", "b", "c", "d"];
  const wrapper = { kind: "folder", id: "w" };
  const nested = { kind: "folder", id: "n" };
  for (const [title, edit, deleted] of [
    ["create a folder", (data) => createFolder(data, { id: "x", name: "X" }, live)],
    ["create a nested folder", (data) => createFolder(data, { id: "x", name: "X", parent: "n" }, live)],
    ["create a folder from a space", (data) => createFolder(data, { id: "x", name: "X", space: "a" }, live)],
    ["rename", (data) => renameFolder(data, "w", "Renamed")],
    ["toggle", (data) => toggleFolder(data, "w")],
    ["move a space out", (data) => moveItem(data, space("a"), before("space", "b"), live)],
    ["move a space in", (data) => moveItem(data, space("b"), inside("n"), live)],
    ["move a space next to one never saved", (data) => moveItem(data, space("a"), after("space", "d"), live)],
    ["move a folder out", (data) => moveItem(data, nested, before("folder", "w"), live)],
    ["move the outer folder", (data) => moveItem(data, wrapper, after("space", "b"), live)],
    ["color", (data) => styleFolder(data, "w", { color: "ansi3" })],
    ["clear the color", (data) => styleFolder(data, "w", { color: null })],
    ["delete the nested folder", (data) => deleteFolder(data, "n"), "n"],
    ["delete the outer folder", (data) => deleteFolder(data, "w"), "w"],
  ]) {
    const writes = edit(raw(state));
    assert.ok(writes?.length > 0, title);
    const next = apply(state, writes);
    const { version, root, projects } = next[FOLDERS];
    const isKnown = (entry) => typeof entry === "string" || ["w", "n", "x"].includes(entry?.id);
    assert.deepEqual(root.filter((entry) => !isKnown(entry)), unknown, title);
    assert.equal(version, 7, title);
    assert.equal(projects.odd, 5, title);
    assert.equal(next[PARENTS].ghost, "elsewhere", title);
    assert.deepEqual(next[STYLES].ghost, { shape: "round" }, title);
    const spaces = root.filter(isKnown).flatMap((entry) => (typeof entry === "string" ? entry : entry.spaces));
    for (const id of ["a", "b", "c", "closed", "gone"]) assert.equal(spaces.filter((item) => item === id).length, 1, `${title}: ${id}`);
    if (deleted !== "w") {
      assert.equal(root.find((entry) => entry?.id === "w").note, "keep", title);
      assert.equal(next[STYLES].w.icon, "rocket", title);
      assert.equal(next[STYLES].w.glow, 2, title);
    }
    if (deleted !== "n") {
      assert.equal(root.find((entry) => entry?.id === "n").pinned, true, title);
      assert.deepEqual(next[STYLES].n, { icon: "comet" }, title);
    }
  }
  assert.deepEqual(colorSpace({ a: "ansi1", gone: "plaid" }, "a", null), [[COLORS, { gone: "plaid" }]]);
});

test("moves across machines, into a folder's own insides or to something gone are refused", () => {
  const live = ["a", "b", "server/a"];
  const data = freeze({
    folders: {
      root: ["b", folder("w", ["a"]), folder("n"), folder("deep"), folder("r", ["server/a"], { on: "server" }), "closed"],
      projects: {},
    },
    parents: { n: "w", deep: "n" },
  });
  const wrapper = { kind: "folder", id: "w" };
  for (const [title, source, target] of [
    ["a local space into a remote folder", space("a"), inside("r")],
    ["a remote space into a local folder", space("server/a"), inside("w")],
    ["a remote space next to a local one", space("server/a"), before("space", "b")],
    ["a local folder into a remote one", wrapper, inside("r")],
    ["a remote folder next to a local one", { kind: "folder", id: "r" }, after("folder", "w")],
    ["a folder into itself", wrapper, inside("w")],
    ["a folder into its child", wrapper, inside("n")],
    ["a folder into its grandchild", wrapper, inside("deep")],
    ["a folder next to its grandchild", wrapper, before("folder", "deep")],
    ["a folder next to a space in it", wrapper, before("space", "a")],
    ["a closed space", space("closed"), inside("w")],
    ["a space next to a closed one", space("a"), before("space", "closed")],
    ["a deleted folder", { kind: "folder", id: "gone" }, inside("w")],
    ["a space into a deleted folder", space("a"), inside("gone")],
    ["a space into a space", space("a"), inside("b")],
  ]) {
    assert.equal(moveItem(data, source, target, live), null, title);
  }
  assert.equal(createFolder(data, { id: "x", name: "X", parent: "gone" }, live), null);
  assert.equal(createFolder(data, { id: "x", name: "X", space: "closed" }, live), null);
  for (const name of ["", "   ", "\n\t"]) assert.equal(renameFolder(data, "w", name), null, JSON.stringify(name));
});

const EDITS = {
  create: (data) => createFolder(data, { id: "x", name: "X" }, ["a", "b"]),
  "create from a space": (data) => createFolder(data, { id: "x", name: "X", space: "a" }, ["a", "b"]),
  rename: (data) => renameFolder(data, "w", "Renamed"),
  toggle: (data) => toggleFolder(data, "w"),
  delete: (data) => deleteFolder(data, "w"),
  move: (data) => moveItem(data, space("b"), inside("w"), ["a", "b"]),
  style: (data) => styleFolder(data, "w", { color: "ansi1" }),
};

test("no edit overwrites saved data that can't be read, and the list falls back to Herdr's order", () => {
  const good = { folders: { root: ["b", folder("w", ["a"])], projects: {} }, parents: {}, styles: {} };
  for (const [title, edit] of Object.entries(EDITS)) assert.ok(edit(good)?.length > 0, `${title} works on good data`);
  for (const broken of [
    { folders: { root: { w: folder("w") } } },
    { folders: { root: "b" } },
    { folders: [folder("w", ["a"])] },
    { folders: "none" },
    { parents: [["n", "w"]] },
    { parents: "none" },
    { styles: [] },
  ]) {
    const data = freeze({ ...good, ...broken });
    for (const [title, edit] of Object.entries(EDITS)) assert.equal(edit(data), null, `${title} on ${JSON.stringify(broken)}`);
    if (!("folders" in broken)) continue;
    assert.deepEqual(listRows(readTree(data), open("a", "b"), null).map((row) => row.space?.id), ["a", "b"]);
  }
  for (const colors of [[], "red", 5]) assert.equal(colorSpace(colors, "a", "ansi1"), null);
});

test("renaming, toggling, deleting or styling a folder that is gone is refused", () => {
  const data = { folders: { root: ["b", "a"], projects: {} } };
  for (const title of ["rename", "toggle", "delete", "move", "style"]) assert.equal(EDITS[title](data), null, title);
});

test("a nested folder is saved before the link that puts it in its parent", () => {
  const data = { folders: { root: [folder("w", ["a"])], projects: {} } };
  for (const where of [{ parent: "w" }, { space: "a" }]) {
    const writes = createFolder(data, { id: "x", name: "X", ...where }, ["a"]);
    assert.deepEqual(writes.map(([key]) => key), [FOLDERS, PARENTS]);
    assert.deepEqual(writes[1][1], { x: "w" });
  }
});

test("a space another mod saved in two places is drawn once, and moving it leaves one copy", () => {
  const state = { [FOLDERS]: { root: [folder("w", ["a"]), "a", folder("n", ["a", "b"])], projects: {} } };
  const spaces = open("a", "b");
  assert.deepEqual(draw(state, spaces), ["w/", "  a", "n/", "  b"]);
  const next = apply(state, moveItem(raw(state), space("a"), after("space", "b"), ["a", "b"]), assertSound);
  assert.deepEqual(draw(next, spaces), ["w/", "n/", "  b", "  a"]);
});

test("a remote folder saved without its machine stays on that machine after its last space moves out", () => {
  const spaces = open("server/a", "server/b");
  const state = { [FOLDERS]: { root: [{ id: "r", name: "Remote", spaces: ["server/a"] }, "server/b"], projects: {} } };
  const next = apply(state, moveItem(raw(state), space("server/a"), after("space", "server/b"), ["server/a", "server/b"]), assertSound);
  assert.deepEqual(draw(next, spaces, "server"), ["Remote/", "server/b", "server/a"]);
  assert.deepEqual(draw(next, spaces), []);
});

test("two folders saved inside each other are both drawn, and one can be moved into the other", () => {
  const spaces = open("a", "b");
  const state = { [FOLDERS]: { root: [folder("w", ["a"]), folder("n", ["b"])], projects: {} }, [PARENTS]: { w: "n", n: "w" } };
  assert.deepEqual(draw(state, spaces), ["w/", "  a", "n/", "  b"]);
  const next = apply(state, moveItem(raw(state), { kind: "folder", id: "n" }, inside("w"), ["a", "b"]));
  assert.deepEqual(draw(next, spaces), ["w/", "  n/", "    b", "  a"]);
});

test("folders on a machine that was removed are still drawn, even with none of its spaces left", () => {
  const state = { [FOLDERS]: { root: [folder("w", ["a"]), folder("old", ["gone/a"], { on: "gone" })], projects: {} } };
  const spaces = open("a");
  const tree = readTree(raw(state));
  const drawn = groupByMachine(spaces, folderMachines(tree)).map(({ machine, spaces: own }) => [
    machine,
    listRows(tree, own, machine).flatMap((row) => (row.folder ? [row.folder.id] : [])),
  ]);
  assert.deepEqual(drawn, [[null, ["w"]], ["gone", ["old"]]]);
});

test("without saved folders every machine lists its spaces in Herdr's order", () => {
  const spaces = open("c", "server/b", "a", "server/a", "b");
  for (const { machine, spaces: own } of groupByMachine(spaces, [])) {
    for (const data of [{}, { folders: null, parents: null, styles: null }]) {
      assert.deepEqual(listRows(readTree(data), own, machine), own.map((item) => ({ space: item, depth: 0 })));
    }
  }
});

test("folders are drawn on their own machine, nested ones first, and spaces saved nowhere come last", () => {
  const spaces = open("new", "a", "b", "c", "server/a", "server/new");
  const state = {
    [FOLDERS]: {
      root: [folder("w", ["a", "gone"]), folder("empty"), "b", folder("n", ["c"]), folder("r", ["server/a"], { on: "server" })],
      projects: {},
    },
    [PARENTS]: { n: "w" },
  };
  assert.deepEqual(draw(state, spaces), ["w/", "  n/", "    c", "  a", "empty/", "b", "new"]);
  assert.deepEqual(draw(state, spaces, "server"), ["r/", "  server/a", "server/new"]);
  assert.deepEqual(rowsOf(state, spaces).filter((row) => row.folder).map((row) => row.filled), [true, true, false]);
});

test("a closed folder counts every open space in it and shows the status that most needs the user", () => {
  const state = { [FOLDERS]: { root: [folder("w", ["a", "gone"], { folded: true }), folder("n", ["b", "c"])], projects: {} }, [PARENTS]: { n: "w" } };
  for (const [statuses, expected] of [
    [["done", "working", "blocked"], "blocked"],
    [["done", "idle", "working"], "working"],
    [["idle", "idle", "done"], "done"],
    [["idle", "idle", "unknown"], null],
  ]) {
    const spaces = open("a", "b", "c").map((item, index) => ({ ...item, status: statuses[index] }));
    const rows = rowsOf(state, spaces);
    assert.deepEqual(rows.map(({ count, status }) => ({ count, status })), [{ count: 3, status: expected }]);
  }
});

test("only the folder that hides the active space is marked active", () => {
  const spaces = open("a", "b").map((item) => ({ ...item, active: item.id === "b" }));
  const marked = (outer, inner) => {
    const root = [folder("w", ["a"], { folded: outer }), folder("n", ["b"], { folded: inner }), folder("other", [], { folded: true })];
    const state = { [FOLDERS]: { root, projects: {} }, [PARENTS]: { n: "w" } };
    return rowsOf(state, spaces).filter((row) => row.active || row.space?.active).map((row) => (row.folder ?? row.space).id);
  };
  assert.deepEqual(marked(true, false), ["w"]);
  assert.deepEqual(marked(false, true), ["n"]);
  assert.deepEqual(marked(false, false), ["b"]);
});

for (const [title, settings] of [["normal", null], ["compact", { compact: true }]]) {
  test(`a drag in ${title} rows lands before, inside or after the row under the pointer`, () => {
    const height = rowHeight(settings);
    const state = {
      [FOLDERS]: {
        root: [folder("full", ["a"]), folder("nested"), folder("empty"), folder("closed", ["b"], { folded: true }), "c"],
        projects: {},
      },
      [PARENTS]: { nested: "full" },
    };
    const spaces = open("a", "b", "c", "server/a");
    const entries = [{ machine: null }, ...rowsOf(state, spaces), { machine: "server" }, ...rowsOf(state, spaces, "server")];
    const ids = entries.map((entry) => ("machine" in entry ? `machine ${entry.machine}` : (entry.space ?? entry.folder).id));
    assert.deepEqual(ids, ["machine null", "full", "nested", "a", "empty", "closed", "c", "machine server", "server/a"]);
    const at = (id, part) => {
      const index = ids.indexOf(id);
      const headers = ids.slice(0, index).filter((item) => item.startsWith("machine")).length;
      return headers * 28 + (index - headers) * height + part * (id.startsWith("machine") ? 28 : height);
    };
    const places = (id, source) => [0, 0.2, 0.3, 0.45, 0.55, 0.7, 0.8, 0.99].map((part) => {
      const hit = dropAt(entries, at(id, part), height, source);
      if (hit) assert.equal(hit.id, id);
      return hit?.place ?? null;
    });
    const thirds = ["before", "before", "inside", "inside", "inside", "inside", "after", "after"];
    const halves = ["before", "before", "before", "before", "after", "after", "after", "after"];
    const whole = Array(8).fill("inside");
    const none = Array(8).fill(null);
    const other = { kind: "folder", id: "other" };
    for (const source of [space("moving"), other]) {
      assert.deepEqual(places("a", source), halves);
      assert.deepEqual(places("server/a", source), halves);
      assert.deepEqual(places("empty", source), thirds);
      assert.deepEqual(places("closed", source), thirds);
      assert.deepEqual(places("full", source), ["before", "before", ...whole.slice(2)]);
      assert.deepEqual(places("machine null", source), none);
      assert.deepEqual(places("machine server", source), none);
    }
    assert.deepEqual(places("nested", space("moving")), whole);
    assert.deepEqual(places("nested", other), thirds);
    assert.deepEqual(places("c", space("c")), none);
    assert.deepEqual(places("closed", { kind: "folder", id: "closed" }), none);
    assert.equal(dropAt(entries, -1, height, other), null);
    assert.equal(dropAt(entries, 2 * 28 + 7 * height, height, other), null);
  });
}

test("a saved image or tint is drawn only from the icons folder, anything else is a plain folder", () => {
  const saved = "data/spaces-sidebar/icons/";
  for (const name of ["shop-2.svg", "shop.png", "shop.jpg", "shop.jpeg"]) {
    assert.deepEqual(iconSpec(saved + name), { image: saved + name });
  }
  assert.deepEqual(iconSpec({ tint: `${saved}shop.svg` }), { tint: `${saved}shop.svg` });
  assert.deepEqual(iconSpec("star"), { name: "star" });
  for (const path of [
    `${saved}../../secret.svg`,
    `../${saved}shop.svg`,
    `${saved}nested/shop.svg`,
    `/${saved}shop.svg`,
    "/etc/shop.svg",
    `http://example.com/${saved}shop.svg`,
    "https://example.com/shop.png",
    `${saved}shop.gif`,
    `${saved}shop.svg.js`,
    `${saved}shop`,
  ]) {
    assert.deepEqual(iconSpec(path), { name: "folder" }, path);
    assert.deepEqual(iconSpec({ tint: path }), { name: "folder" }, `tint ${path}`);
  }
  assert.deepEqual(iconSpec({ tint: `${saved}shop.png` }), { name: "folder" });
  for (const icon of ["rocket", undefined, null, 5, {}]) assert.deepEqual(iconSpec(icon), { name: "folder" }, String(icon));
});

test("every icon a person can pick has a drawing", () => {
  for (const name of ICONS) {
    assert.match(readFileSync(new URL(`../scrapfly-workspace/mods/scrapfly-spaces/icons/${name}.svg`, import.meta.url), "utf8"), /<svg/, name);
  }
});
