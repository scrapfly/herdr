const SWATCHES = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];

export function swatch(id, chosen, theme) {
  if (typeof chosen === "string") {
    if (chosen.startsWith("#")) return chosen;
    if (theme[chosen]) return theme[chosen];
  }
  const hash = [...id].reduce((sum, char) => (sum * 31 + char.codePointAt(0)) >>> 0, 0);
  return theme[SWATCHES[hash % SWATCHES.length]];
}

export function groupByMachine(spaces, known) {
  const remote = new Set([...known, ...spaces.map((space) => space.machine)].filter(Boolean));
  return [null, ...[...remote].sort()].map((machine) => ({
    machine,
    spaces: spaces.filter((space) => (space.machine ?? null) === machine),
  }));
}

export function machineProblem(state, layout) {
  if (state && state !== "connected") return state.replaceAll("_", " ");
  return layout === "unavailable" ? "not connected" : null;
}

const ACCENTS = { blue: "accent", cyan: "ansi6", green: "ansi2", orange: "ansi3", purple: "ansi5", pink: "ansi1" };

export function accentName(settings) {
  return Object.hasOwn(ACCENTS, settings?.accent) ? ACCENTS[settings.accent] : ACCENTS.blue;
}

export function rowHeight(settings) {
  return settings?.compact === true ? 22 : 28;
}

export const ICONS = ["folder", "globe", "star", "home", "briefcase", "flag", "bookmark", "cloud", "lab", "book", "box", "server"];
export const COLORS = ["ansi1", "ansi2", "ansi3", "ansi4", "ansi5", "ansi6"];

const SAVED_ICON = /^data\/spaces-sidebar\/icons\/[a-z0-9-]+\.(svg|png|jpe?g)$/;
const EMOJI = /^(?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*)$/u;

export function iconSpec(icon) {
  if (typeof icon === "string" && SAVED_ICON.test(icon)) return { image: icon };
  if (typeof icon?.tint === "string" && SAVED_ICON.test(icon.tint) && icon.tint.endsWith(".svg")) return { tint: icon.tint };
  if (typeof icon === "string" && EMOJI.test(icon)) return { text: icon };
  return { name: ICONS.includes(icon) ? icon : "folder" };
}

export function folderColor(value, theme) {
  if (/^#[0-9a-f]{6}$/i.test(value)) return value;
  return COLORS.includes(value) ? theme[value] : theme.muted;
}
