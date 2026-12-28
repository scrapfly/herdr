const STATUS_MARKS = /^(?:\s*(?:\[ [!.] \]|[^\p{L}\p{N}\s]+(?=\s|$)))*/u;
const PATH_OR_HOST = /^(?:[~/]|[a-z]:\\|[^\s@]+@[^\s@]+)/i;
const ACCENTS = { blue: "accent", cyan: "ansi6", green: "ansi2", orange: "ansi3", purple: "ansi5", pink: "ansi1" };

export function accentName(settings) {
  return Object.hasOwn(ACCENTS, settings?.accent) ? ACCENTS[settings.accent] : ACCENTS.blue;
}

export function findNode(root, id) {
  const pending = [root];
  while (pending.length > 0) {
    const node = pending.pop();
    if (node?.id === id) return node;
    pending.push(...(node?.children ?? []));
  }
  return null;
}

function liveTitle({ title, terminal, program }) {
  const task = (title ?? "").replace(STATUS_MARKS, "").trim();
  const itself = [terminal, program.key, program.name].map((word) => word?.toLowerCase());
  return PATH_OR_HOST.test(task) || itself.includes(task.toLowerCase()) ? "" : task;
}

export function tabName(tab, lead) {
  if (tab.named) return tab.name;
  const program = lead?.program;
  return (program?.agent && liveTitle(lead)) || program?.name || "Terminal";
}

export function barPadding(lightsX = 16, sidebarWidth, zoom) {
  return Math.max(8, (lightsX + 64) / zoom - sidebarWidth);
}

export function moveIndex(tabs, targetId) {
  return tabs.findIndex((tab) => tab.id === targetId) + 1;
}
