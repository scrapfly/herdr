import { div, image } from "gpui-kit";
import { v_flex, h_flex, InputState, ScrollHandle } from "gpui-base";
import { layout, setShared, settings, shared, theme } from "herdr";
import { watchCredits, WARNED_KEY } from "./credits.js";
import { ACCENTS, hasWorkspaceList, lastOptions, positiveInt, readSettings, SCENES } from "./model.js";

const SETTINGS_KEY = "scrapfly.settings";
const ACCENT_NAMES = { blue: "Blue", cyan: "Cyan", green: "Green", orange: "Orange", purple: "Purple", pink: "Pink" };
const LAST_KEY = "scrapfly.last";
const SCENE_NAMES = { web: "Spider web", orbit: "Orbit", sea: "Sea", harbor: "Harbor", off: "Off" };

export const currentSettings = () => readSettings(shared(SETTINGS_KEY));

function write(key, field, value) {
  const current = shared(key);
  setShared(key, { ...current, [field]: value });
}

export const restored = () => lastOptions(shared(LAST_KEY));

export function remember(field, value) {
  if (restored()[field] !== value) write(LAST_KEY, field, value);
}

export function picture(scene, width, height) {
  return image(`mods/scrapfly/art/banner-${scene}-${settings().dark ? "night" : "day"}.png`)
    .absolute().top(0).w(width).h(height).flex_none()
    .when(scene === "orbit", (el) => el.right(0))
    .when(scene !== "orbit", (el) => el.left(0));
}

export class Settings {
  constructor(panel) {
    this.panel = panel;
    this.scroll = ScrollHandle.new();
    this.fields = {
      label: InputState.new({ placeholder: "Shown next to the title" }),
      message: InputState.new({ placeholder: "Sent before each result" }),
      lowCredits: InputState.new({ placeholder: "Credits, empty is off" }),
    };
    this.loaded = {};
    this.levelError = null;
    for (const [field, state] of Object.entries(this.fields)) state.on("submit", (_event, cx) => this.commitField(field, cx));
  }

  load() {
    this.levelError = null;
    const current = currentSettings();
    for (const [field, state] of Object.entries(this.fields)) {
      this.loaded[field] = String(current[field] ?? "");
      state.set_value(this.loaded[field]);
    }
  }

  commit(cx) {
    for (const field of Object.keys(this.fields)) this.commitField(field, cx);
  }

  commitField(field, cx) {
    const text = this.fields[field].value();
    if (text === this.loaded[field]) return;
    const level = field === "lowCredits";
    const value = readSettings({ [field]: level ? positiveInt(text) : text })[field];
    if (level) {
      this.levelError = value === null && text.trim() ? "Enter a whole number of credits, or leave it empty" : null;
      if (this.levelError) {
        cx.notify();
        return;
      }
      if (currentSettings().lowCredits !== value) {
        this.set(field, value, cx);
        setShared(WARNED_KEY, false);
        watchCredits(this.panel.accountError ? null : this.panel.account, value);
      }
    } else this.set(field, value, cx);
    this.loaded[field] = String(value ?? "");
    this.fields[field].set_value(this.loaded[field]);
  }

  set(field, value, cx) {
    if (currentSettings()[field] !== value) write(SETTINGS_KEY, field, value);
    cx.notify();
  }

  choice(t, id, selected, label, preview, pick) {
    const el = v_flex().id(id).flex_none().p(3).gap(3).items_center().cursor_pointer()
      .border(1).border_dashed().border_color(selected ? t.accent : t.border)
      .when(selected, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover))
      .when(Boolean(preview), (el) => el.child(preview))
      .child(div().px(3).text_size(11).text_color(selected ? t.foreground : t.muted).child(label));
    return this.panel.keyboard.control(t, el, id, pick);
  }

  swatch(t, id, selected, color, name, pick) {
    const el = h_flex().id(id).size(20).flex_none().items_center().justify_center().cursor_pointer()
      .border(1).border_dashed().border_color(selected ? t.foreground : t.border)
      .when(selected, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover)).tooltip(name)
      .child(div().size(12).flex_none().bg(color));
    return this.panel.keyboard.control(t, el, id, pick);
  }

  section(t, title, children) {
    return v_flex().flex_none().gap(6)
      .child(div().text_size(11).text_color(t.muted).child(title))
      .child(h_flex().flex_wrap().gap(6).items_center().children(children));
  }

  textSection(t, title, field) {
    return v_flex().flex_none().gap(6)
      .child(div().text_size(11).text_color(t.muted).child(title))
      .child(h_flex().child(this.panel.field(t, this.fields[field], (cx) => this.commitField(field, cx))));
  }

  render(t) {
    const current = currentSettings();
    const area = v_flex().id("sf-settings").flex_1().min_h(0).overflow_y_scrollbar().p(10).gap(12);
    return this.panel.keyboard.scroller(area, this.scroll, [
      () => h_flex().flex_none().gap(8).items_center()
        .child(this.panel.button(t, "sf-back", "Back", (_event, cx) => this.panel.toggleSettings(cx)))
        .child(div().text_size(13).font_semibold().text_color(t.foreground).child("Settings")),
      () => this.section(t, "Scene", SCENES.map((scene) => this.choice(t, `sf-scene-${scene}`, current.scene === scene, SCENE_NAMES[scene],
        scene === "off" ? null : div().w(96).h(30).overflow_hidden().child(picture(scene, 192, 30)),
        (_event, cx) => this.set("scene", scene, cx)))),
      () => this.section(t, "Accent", Object.entries(ACCENTS).map(([accent, color]) => this.swatch(t, `sf-accent-${accent}`,
        current.accent === accent, theme()[color], ACCENT_NAMES[accent], (_event, cx) => this.set("accent", accent, cx)))),
      hasWorkspaceList(layout()) && (() => this.section(t, "Rows", [false, true].map((compact) => this.choice(t, `sf-rows-${compact ? "compact" : "normal"}`,
        current.compact === compact, compact ? "Compact" : "Normal", null, (_event, cx) => this.set("compact", compact, cx))))),
      () => this.textSection(t, "Your name or team", "label"),
      () => this.textSection(t, "Message to the agent", "message"),
      () => this.textSection(t, "Low credits warning", "lowCredits"),
      this.levelError && (() => div().flex_none().text_size(11).text_color(t.ansi1).child(this.levelError)),
    ]);
  }
}
