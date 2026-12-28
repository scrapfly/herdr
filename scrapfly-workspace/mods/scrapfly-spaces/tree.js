const MARKS = ["blocked", "working", "done"];
export const HEADER_HEIGHT = 28;

export const plain = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

export const isFolder = (entry) => plain(entry) && typeof entry.id === "string" && (entry.spaces == null || Array.isArray(entry.spaces));

export function machineOf(id) {
  const cut = id.indexOf("/");
  return cut < 0 ? null : id.slice(0, cut);
}

export function folderMachine(entry) {
  if (entry.on !== undefined) return entry.on;
  const first = entry.spaces?.find((id) => typeof id === "string");
  return first === undefined ? null : machineOf(first);
}

export function cleanName(name) {
  return [...String(name ?? "").replace(/\s+/g, " ").trim()].slice(0, 60).join("") || "Folder";
}

export function readable({ folders, parents, styles }) {
  return [folders, parents, styles].every((value) => value == null || plain(value)) && (folders?.root == null || Array.isArray(folders.root));
}

export function readTree({ folders, parents }) {
  const tree = { order: [], folders: new Map(), home: new Map() };
  for (const entry of Array.isArray(folders?.root) ? folders.root : []) {
    if (typeof entry === "string") {
      if (tree.home.has(entry)) continue;
      tree.home.set(entry, null);
      tree.order.push({ space: entry });
    } else if (isFolder(entry) && !tree.folders.has(entry.id)) {
      const on = folderMachine(entry);
      const spaces = [];
      for (const id of entry.spaces ?? []) {
        if (typeof id !== "string" || tree.home.has(id) || machineOf(id) !== on) continue;
        tree.home.set(id, entry.id);
        spaces.push(id);
      }
      tree.folders.set(entry.id, { id: entry.id, name: cleanName(entry.name), folded: Boolean(entry.folded), on, spaces, parent: null });
      tree.order.push({ folder: entry.id });
    }
  }
  const links = plain(parents) ? parents : {};
  const linked = (id) => {
    const parent = tree.folders.get(links[id]);
    return parent && parent.id !== id && parent.on === tree.folders.get(id).on ? parent.id : null;
  };
  for (const folder of tree.folders.values()) {
    const seen = new Set();
    let at = linked(folder.id);
    while (at && at !== folder.id && !seen.has(at)) {
      seen.add(at);
      at = linked(at);
    }
    folder.parent = at === folder.id ? null : linked(folder.id);
  }
  return tree;
}

export const folderMachines = (tree) => [...tree.folders.values()].map((folder) => folder.on);

export function isWithin(tree, id, ancestor) {
  for (let at = id; at; at = tree.folders.get(at)?.parent) {
    if (at === ancestor) return true;
  }
  return false;
}

export function listRows(tree, spaces, machine) {
  const live = new Map(spaces.map((space) => [space.id, space]));
  const folders = tree.order.flatMap((entry) => (entry.folder ? [tree.folders.get(entry.folder)] : []));
  const children = (folder) => folders.filter((item) => item.parent === folder.id);
  const own = (folder) => folder.spaces.flatMap((id) => live.get(id) ?? []);
  const inside = (folder) => [...children(folder).flatMap(inside), ...own(folder)];
  const rows = (folder, depth) => {
    const held = inside(folder);
    const row = {
      folder,
      depth,
      count: held.length,
      filled: children(folder).length + own(folder).length > 0,
      status: MARKS.find((status) => held.some((space) => space.status === status)) ?? null,
      active: folder.folded && held.some((space) => space.active),
    };
    if (folder.folded) return [row];
    return [
      row,
      ...children(folder).flatMap((child) => rows(child, depth + 1)),
      ...own(folder).map((space) => ({ space, depth: depth + 1 })),
    ];
  };
  return [
    ...tree.order.flatMap((entry) => {
      if (entry.space) return live.has(entry.space) ? [{ space: live.get(entry.space), depth: 0 }] : [];
      const folder = tree.folders.get(entry.folder);
      return !folder.parent && folder.on === machine ? rows(folder, 0) : [];
    }),
    ...spaces.filter((space) => !tree.home.has(space.id)).map((space) => ({ space, depth: 0 })),
  ];
}

export function dropAt(entries, y, height, source) {
  let top = 0;
  for (const entry of entries) {
    const size = "machine" in entry ? HEADER_HEIGHT : height;
    if (y >= top && y < top + size) {
      const at = (y - top) / size;
      const kind = entry.space ? "space" : entry.folder ? "folder" : null;
      const id = (entry.space ?? entry.folder)?.id;
      if (!kind || (kind === source.kind && id === source.id)) return null;
      if (kind === "space") return { kind, id, place: at < 0.5 ? "before" : "after" };
      if (source.kind === "space" && entry.folder.parent) return { kind, id, place: "inside" };
      if (at < 0.25) return { kind, id, place: "before" };
      const open = !entry.folder.folded && entry.filled;
      return { kind, id, place: at > 0.75 && !open ? "after" : "inside" };
    }
    top += size;
  }
  return null;
}
