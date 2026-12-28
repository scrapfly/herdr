import { cleanName, folderMachine, isFolder, isWithin, machineOf, plain, readable, readTree } from "./tree.js";

const KEYS = { folders: "space.folders", parents: "space.folders.parents", styles: "space.folders.styles" };

export function newId() {
  return `fd${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function open(raw) {
  const copy = (value, empty) => (value == null ? empty : JSON.parse(JSON.stringify(value)));
  const folders = copy(raw.folders, { root: [], projects: {} });
  folders.root ??= [];
  return { folders, parents: copy(raw.parents, {}), styles: copy(raw.styles, {}) };
}

function edit(raw, order, change) {
  if (!readable(raw)) return null;
  const before = open(raw);
  const next = open(raw);
  if (change(next, readTree(raw)) === false) return null;
  return order
    .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(next[key]))
    .map((key) => [KEYS[key], next[key]]);
}

const rootIndex = (root, kind, id) => root.findIndex((entry) => (kind === "space" ? entry === id : isFolder(entry) && entry.id === id));

const entryOf = (root, id) => root[rootIndex(root, "folder", id)];

function takeSpace(folders, id) {
  folders.root = folders.root.filter((entry) => entry !== id);
  for (const entry of folders.root) {
    if (!isFolder(entry) || !entry.spaces?.includes(id)) continue;
    entry.on = folderMachine(entry);
    entry.spaces = entry.spaces.filter((space) => space !== id);
  }
}

export function createFolder(raw, { id, name, parent = null, machine = null, space = null }, live) {
  return edit(raw, ["folders", "parents"], (next, tree) => {
    if (space && !live.includes(space)) return false;
    if (parent && !tree.folders.has(parent)) return false;
    const under = space ? tree.home.get(space) ?? null : parent;
    const on = space ? machineOf(space) : parent ? tree.folders.get(parent).on : machine;
    const slot = space ? rootIndex(next.folders.root, "space", space) : -1;
    if (space) takeSpace(next.folders, space);
    const folder = { id, name: cleanName(name), folded: false, on, spaces: space ? [space] : [] };
    next.folders.root.splice(slot < 0 ? next.folders.root.length : slot, 0, folder);
    if (!under) return true;
    next.parents[id] = under;
    entryOf(next.folders.root, under).folded = false;
    return true;
  });
}

export function renameFolder(raw, id, name) {
  if (!String(name).trim()) return null;
  return edit(raw, ["folders"], (next, tree) => {
    if (!tree.folders.has(id)) return false;
    entryOf(next.folders.root, id).name = cleanName(name);
    return true;
  });
}

export function toggleFolder(raw, id) {
  return edit(raw, ["folders"], (next, tree) => {
    if (!tree.folders.has(id)) return false;
    const entry = entryOf(next.folders.root, id);
    entry.folded = !entry.folded;
    return true;
  });
}

export function deleteFolder(raw, id) {
  return edit(raw, ["parents", "styles", "folders"], (next, tree) => {
    const folder = tree.folders.get(id);
    if (!folder) return false;
    const { parent } = folder;
    const { root, projects } = next.folders;
    const isGone = (entry) => isFolder(entry) && entry.id === id;
    const listed = root.filter(isGone).flatMap((entry) => entry.spaces ?? []);
    const released = [...new Set(listed)].filter((space) => (tree.home.get(space) ?? id) === id);
    const children = [...tree.folders.values()].filter((item) => item.parent === id).map((item) => item.id);
    const moved = root.filter((entry) => isFolder(entry) && children.includes(entry.id));
    const keep = (entry) => !isGone(entry) && !moved.includes(entry);
    const slot = root.slice(0, rootIndex(root, "folder", id)).filter(keep).length;
    next.folders.root = root.filter(keep);
    next.folders.root.splice(slot, 0, ...moved, ...(parent ? [] : released));
    if (parent) {
      const entry = entryOf(next.folders.root, parent);
      entry.spaces = [...new Set([...(entry.spaces ?? []), ...released])];
    }
    delete next.parents[id];
    for (const [child, above] of Object.entries(next.parents)) {
      if (above !== id) continue;
      if (parent && children.includes(child)) next.parents[child] = parent;
      else delete next.parents[child];
    }
    for (const [project, target] of Object.entries(plain(projects) ? projects : {})) {
      if (target !== id) continue;
      if (parent) projects[project] = parent;
      else delete projects[project];
    }
    delete next.styles[id];
    return true;
  });
}

export function moveItem(raw, source, target, live) {
  return edit(raw, ["folders", "parents"], (next, tree) => {
    const exists = ({ kind, id }) => (kind === "space" ? live.includes(id) : tree.folders.has(id));
    if (!exists(source) || !exists(target) || (source.kind === target.kind && source.id === target.id)) return false;
    const machine = ({ kind, id }) => (kind === "space" ? machineOf(id) : tree.folders.get(id).on);
    if (machine(source) !== machine(target)) return false;
    const inside = target.place === "inside";
    if (inside && target.kind !== "folder") return false;
    const container = inside
      ? target.id
      : (target.kind === "space" ? tree.home.get(target.id) : tree.folders.get(target.id).parent) ?? null;
    if (source.kind === "folder" && container && (isWithin(tree, container, source.id) || target.kind === "space")) return false;
    if (source.kind === "space" && !inside && target.kind === "folder" && container) return false;
    const entry = source.kind === "space" ? source.id : entryOf(next.folders.root, source.id);
    if (source.kind === "space") takeSpace(next.folders, source.id);
    else next.folders.root.splice(next.folders.root.indexOf(entry), 1);
    let list = next.folders.root;
    if (source.kind === "space" && container && (inside || target.kind === "space")) {
      const folder = entryOf(next.folders.root, container);
      folder.on = machine(source);
      list = folder.spaces ??= [];
    }
    if (!inside && target.kind === "space" && !container && !tree.home.has(target.id)) {
      list.push(...live.filter((id) => machineOf(id) === machine(source) && !tree.home.has(id) && id !== source.id));
    }
    let index = list.length;
    if (!inside) {
      index = list === next.folders.root ? rootIndex(list, target.kind, target.id) : list.indexOf(target.id);
      if (index < 0) return false;
      if (target.place === "after") index += 1;
    }
    list.splice(index, 0, entry);
    if (source.kind === "folder") {
      let top = container;
      while (top && tree.folders.get(top).parent) top = tree.folders.get(top).parent;
      if (top) delete next.parents[top];
      if (container) next.parents[source.id] = container;
      else delete next.parents[source.id];
    }
    return true;
  });
}

export function styleFolder(raw, id, patch) {
  return edit(raw, ["styles"], (next, tree) => {
    if (!tree.folders.has(id)) return false;
    const style = { ...next.styles[id], ...patch };
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) delete style[key];
    }
    if (Object.keys(style).length > 0) next.styles[id] = style;
    else delete next.styles[id];
    return true;
  });
}

export function colorSpace(colors, id, color) {
  if (colors != null && !plain(colors)) return null;
  const next = { ...colors, [id]: color };
  if (color === null) delete next[id];
  return [["space.colors", next]];
}
