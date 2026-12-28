import { addCrawl, cleanUrl, CRAWL_START_TIMEOUT_MS, fileStamp, hideLogin, SCRAPE_TIMEOUT_MS, shownUrl, updateCrawl } from "./cli.js";

export const DASHBOARD = "https://scrapfly.io/dashboard";
export const repeatedClick = (event) => event?.click_count > 1;
const RESULT_KEPT_MS = 7 * 24 * 60 * 60 * 1000;

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
export const SCENES = ["web", "orbit", "sea", "harbor", "off"];
export const ACCENTS = { blue: "accent", cyan: "ansi6", green: "ansi2", orange: "ansi3", purple: "ansi5", pink: "ansi1" };
const LABEL_MAX = 24;
const MESSAGE_MAX = 500;

const oneOf = (value, list) => (list.includes(value) ? value : list[0]);
const shortText = (value, max) => (typeof value === "string" ? Array.from(value.trim()).slice(0, max).join("").trim() : "");

export function readSettings(value) {
  const saved = isObject(value) ? value : {};
  return {
    scene: oneOf(saved.scene, SCENES),
    accent: oneOf(saved.accent, Object.keys(ACCENTS)),
    compact: saved.compact === true,
    label: shortText(saved.label, LABEL_MAX),
    message: shortText(saved.message, MESSAGE_MAX),
    lowCredits: Number.isSafeInteger(saved.lowCredits) && saved.lowCredits > 0 ? saved.lowCredits : null,
  };
}

export const accentName = (settings) => ACCENTS[readSettings(settings).accent];

export function tinted(theme, settings) {
  const name = accentName(settings);
  if (name === "accent") return theme;
  return { ...theme, accent: theme[name], solid: theme[name], solid_foreground: theme.accent_foreground };
}

export function lastOptions(value) {
  const last = isObject(value) ? value : {};
  const count = (key, fallback) => (Number.isSafeInteger(last[key]) && last[key] > 0 ? last[key] : fallback);
  return {
    tab: oneOf(last.tab, ["scrape", "crawls", "browsers"]),
    renderJs: last.renderJs === true,
    unblocker: last.unblocker === true,
    maxPages: count("maxPages", 10),
    maxCredits: count("maxCredits", 50),
  };
}

export const isLow = (remaining, level) => level !== null && remaining < level;

export const SAVED_MAX = 20;

export const hasLogin = (url) => hideLogin(url) !== url;
export const savedName = (url) => url.replace(/^[a-z]+:\/\//i, "").replace(/[?#].*/s, "").replace(/\/$/, "");

export const isSaved = (item) =>
  isObject(item) &&
  ["id", "name", "url"].every((key) => typeof item[key] === "string") &&
  typeof item.renderJs === "boolean" &&
  typeof item.unblocker === "boolean" &&
  cleanUrl(item.url) === item.url &&
  !hasLogin(item.url);

export const withSkipped = (stored, list, isValid) =>
  Array.isArray(stored) ? [...list, ...stored.filter((item) => !isValid(item))] : list;

export function savedList(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value.filter(isSaved) : null;
}

export function saveScrape(list, entry) {
  const same = list.find((item) => item.url === entry.url && item.renderJs === entry.renderJs && item.unblocker === entry.unblocker);
  if (same) return [same, ...list.filter((item) => item !== same)];
  return list.length < SAVED_MAX ? [entry, ...list] : null;
}

export const isCrawl = (crawl) =>
  isObject(crawl) &&
  typeof crawl.id === "string" &&
  ["running", "done", "failed", "cancelled"].includes(crawl.state) &&
  (crawl.url === undefined || typeof crawl.url === "string");

export function crawlList(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value.filter(isCrawl) : null;
}

const isStart = (start) => isObject(start) && typeof start.url === "string" && typeof start.startedAt === "number";

function records(value, isValid) {
  if (value === undefined || value === null) return {};
  return isObject(value) && Object.values(value).every(isValid) ? value : null;
}

export const pendingStarts = (value) => records(value, isStart);
export const scrapeRecords = (value) => records(value, (record) => isStart(record) && typeof record.file === "string");

export function leftoverState(record, now, size, lastSize) {
  const late = now - record.startedAt > SCRAPE_TIMEOUT_MS;
  if (size !== null && (late || (size > 0 && size === lastSize))) return "finished";
  return late ? "lost" : "running";
}

const isDoubtful = (start, now) => Boolean(start.failed) || now - start.startedAt > CRAWL_START_TIMEOUT_MS;

export function splitStarts(pending, now) {
  const entries = Object.entries(pending);
  return {
    starting: entries.filter(([, start]) => !isDoubtful(start, now)),
    doubtful: entries.filter(([, start]) => isDoubtful(start, now)),
  };
}

export function isStarting(pending, url, now, known = new Map()) {
  return splitStarts(pending, now).starting.some(([key, start]) =>
    known.has(key) ? known.get(key) === hideLogin(url) : shownUrl(start.url) === shownUrl(url));
}

export function canRemove(crawl, statusFailed) {
  return crawl.state !== "running" || statusFailed;
}

export function positiveInt(text) {
  const value = Number(text.trim());
  return /^\d+$/.test(text.trim()) && Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function formatDuration(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
}

export function oldResultFiles(names, now, keep = 20) {
  const cutoff = fileStamp(new Date(now - RESULT_KEPT_MS));
  return names
    .filter((name) => /^[a-z0-9][a-z0-9.-]*-\d{8}-\d{6}\.md$/.test(name))
    .sort((a, b) => b.slice(-18).localeCompare(a.slice(-18)))
    .slice(keep)
    .filter((name) => name.slice(-18, -3) < cutoff);
}

export function localAgents(agents, spaces) {
  const local = new Set(spaces.filter((space) => space.machine === null).map((space) => space.id));
  return agents.filter((agent) => local.has(agent.space)).sort((a, b) => Number(b.focused) - Number(a.focused));
}

function layoutPath(node, matches) {
  if (!node) return null;
  if (matches(node.content)) return [node];
  for (const child of [...(node.children ?? []), ...(node.floating ?? [])]) {
    const path = layoutPath(child, matches);
    if (path) return [node, ...path];
  }
  return null;
}

const isPanel = (content) => content?.mod === "scrapfly" && !content.props?.button;
const isWorkspaceList = (content) => ["scrapfly-spaces", "scrapfly-agents"].includes(content?.mod);

export const hasWorkspaceList = (root) => layoutPath(root, isWorkspaceList) !== null;

function stackShows(stack) {
  const visible = (stack.children ?? []).filter((child) => !child.hidden);
  return (visible.find((child) => child.id === stack.active) ?? visible[0])?.id;
}

function hideTarget(path) {
  let index = path.length - 1;
  while (index > 1) {
    const visible = (path[index - 1].children ?? []).filter((child) => !child.hidden);
    if (visible.length !== 1 || visible[0] !== path[index]) break;
    index--;
  }
  return path[index].id;
}

export function panelAction(root) {
  const path = layoutPath(root, isPanel);
  if (!path) return { shown: null, commands: [["mod.open", { name: "scrapfly" }]] };
  const shows = path.filter((node) => node.hidden).map((node) => ["layout.show", { id: node.id }]);
  const selects = path.slice(0, -1).flatMap((node, index) => {
    const child = path[index + 1];
    return node.type === "stack" && node.children?.includes(child) && stackShows(node) !== child.id
      ? [["layout.select", { stack: node.id, child: child.id }]]
      : [];
  });
  if (!shows.length && !selects.length) return { shown: true, commands: [["layout.hide", { id: hideTarget(path) }]] };
  return { shown: false, commands: [...shows, ...selects] };
}

export function putCrawl(list, crawl) {
  return list.some((item) => item.id === crawl.id) ? updateCrawl(list, crawl) : addCrawl(list, crawl);
}

export function pressKey(armed, event, stop, view) {
  if (event.is_held || armed?.key === event.key) return armed;
  return { key: event.key, stop, view, drawn: false };
}

export function releaseActivates(armed, key, stop, view) {
  return Boolean(armed?.drawn) && armed.key === key && armed.stop === stop && armed.view === view;
}

export function nextStop(stops, current, place, by) {
  const count = stops.length;
  if (!count) return undefined;
  const found = stops.indexOf(current);
  let index;
  if (found >= 0) index = found + by;
  else if (current === null) index = by > 0 ? 0 : -1;
  else index = by > 0 ? place : place - 1;
  return stops[((index % count) + count) % count];
}

export function entryStop(stops, last, control) {
  return [last, control].find((stop) => stops.includes(stop)) ?? stops[0];
}

export function stopsBefore(previous, stops, stop) {
  return previous.slice(0, Math.max(0, previous.indexOf(stop))).filter((item) => stops.includes(item)).length;
}
