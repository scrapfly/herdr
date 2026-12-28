const GROUPS = ["blocked", "working", "done", "idle"];
const STATUS_MARKS = /^(?:\s*(?:\[ [!.] \]|[^\p{L}\p{N}\s]+(?=\s|$)))*/u;
const PATH_OR_HOST = /^(?:[~/]|[a-z]:\\|[^\s@]+@[^\s@]+)/i;
const TIME_UNITS = [["d", 1440], ["h", 60], ["m", 1]];
const ACCENTS = { blue: "accent", cyan: "ansi6", green: "ansi2", orange: "ansi3", purple: "ansi5", pink: "ansi1" };

export function accentName(settings) {
  return Object.hasOwn(ACCENTS, settings?.accent) ? ACCENTS[settings.accent] : ACCENTS.blue;
}

export function rowHeight(settings) {
  return settings?.compact === true ? 22 : 28;
}

export function groupAgents(agents) {
  const unpinned = agents.filter((agent) => !agent.pinned);
  return [
    { status: "pinned", agents: agents.filter((agent) => agent.pinned) },
    ...GROUPS.map((status) => ({
      status,
      agents: unpinned.filter((agent) => (GROUPS.includes(agent.status) ? agent.status : "idle") === status),
    })),
  ].filter((group) => group.agents.length > 0);
}

function taskTitle({ title, address, program }) {
  const task = (title ?? "").replace(STATUS_MARKS, "").trim();
  const itself = [address, program.key, program.name].map((word) => word?.toLowerCase());
  return PATH_OR_HOST.test(task) || itself.includes(task.toLowerCase()) ? "" : task;
}

export function agentName(agent, sharesTab = false) {
  const tab = agent.tab_name === String(agent.tab_index) ? "" : agent.tab_name;
  const [first, second] = sharesTab ? [taskTitle(agent), tab] : [tab, taskTitle(agent)];
  return agent.pane_name || first || second || agent.space_name || agent.program.name;
}

export function elapsed(since, now) {
  if (since === null || since === undefined) return "";
  const minutes = Math.floor((now - since) / 60_000);
  const unit = TIME_UNITS.find(([, size]) => minutes >= size);
  return unit ? `${Math.floor(minutes / unit[1])}${unit[0]}` : "<1m";
}
