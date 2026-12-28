import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { checking, focused, hc, machines, props, run, settings as appSettings, shared, spaces, theme, window as appWindow } from "herdr";
import { accentName, folderColor, groupByMachine, iconSpec, machineProblem, rowHeight, swatch } from "./model.js";
import { moveItem, toggleFolder } from "./edits.js";
import { Overlay, openFolderMenu, openNameDialog, openSpaceMenu } from "./overlay.js";
import { saved, write } from "./store.js";
import { HEADER_HEIGHT, dropAt, folderMachines, listRows, readable, readTree } from "./tree.js";

const MACHINES_MS = 15_000;
const DRAG_PX = 4;
const MARKED = ["working", "blocked", "done"];
const ICON_PATH = "mods/scrapfly-spaces/icons";

export default class ScrapflySpaces extends View {
  init(_props, cx) {
    const own = props();
    this.overlay = own?.view ? new Overlay(own) : null;
    if (this.overlay) return;
    this.listed = [];
    this.scroll = ScrollHandle.new();
    this.shown = "";
    this.entries = [];
    this.drag = null;
    this.moved = false;
    this.keys = cx.focus_handle();
    if (checking()) return;
    this.loadMachines(cx);
    cx.timer.every(MACHINES_MS, (cx) => {
      if (appWindow()?.visible !== false) this.loadMachines(cx);
    });
  }

  loadMachines(cx) {
    cx.spawn(async (cx) => {
      try {
        const response = await hc(["machine", "ls", "--json"]);
        if (response.code !== 0) throw new Error(response.stderr.trim() || response.stdout.trim() || `hc exited with code ${response.code}`);
        this.listed = JSON.parse(response.stdout).machines.filter((machine) => !machine.temporary);
        cx.notify();
      } catch (error) {
        console.log(`scrapfly-spaces: could not list machines: ${error?.message ?? error}`);
      }
    });
  }

  press(source, event) {
    this.moved = false;
    this.drag = { source, start: event.position, target: null, active: false };
  }

  move(source, target) {
    return moveItem(saved(), source, target, spaces().map((space) => space.id));
  }

  track(event, cx) {
    const { drag } = this;
    if (!drag) return;
    if (event.pressed_button !== "left") {
      this.endDrag(cx);
      return;
    }
    if (!drag.active) {
      if (Math.hypot(event.position.x - drag.start.x, event.position.y - drag.start.y) < DRAG_PX) return;
      drag.active = true;
      this.moved = true;
      drag.back = focused();
      this.keys.focus();
    }
    const { x, y } = event.local_position;
    const within = x >= 0 && y >= 0 && x < event.bounds.width && y < event.bounds.height;
    const hit = within
      ? dropAt(this.entries, y / appSettings().zoom + this.scroll.offset().y, rowHeight(shared("scrapfly.settings")), drag.source)
      : null;
    const target = hit && this.move(drag.source, hit) ? hit : null;
    if (JSON.stringify(target) === JSON.stringify(drag.target)) return;
    drag.target = target;
    cx.notify();
  }

  endDrag(cx) {
    const { drag } = this;
    this.drag = null;
    if (!drag?.active) return null;
    if (this.keys.is_focused() && drag.back?.pane) run("pane.focus", { pane: drag.back.pane });
    else if (this.keys.is_focused() && drag.back?.terminal) run("pane.focus", { terminal: drag.back.terminal });
    cx.notify();
    return drag;
  }

  release(cx) {
    const drag = this.endDrag(cx);
    if (drag?.target) write(this.move(drag.source, drag.target));
  }

  add(t, id, machine) {
    return h_flex().id(id).size(20).flex_none().items_center().justify_center().cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .tooltip(machine === undefined ? "New space" : `New space on ${machine ?? "this computer"}`)
      .on_click((_event, cx) => {
        cx.stop_propagation();
        run("space.new", machine === undefined ? {} : { machine: machine ?? "" });
      })
      .child(svg("mods/workspace-chrome/plus.svg").size(12).flex_none().text_color(t.muted));
  }

  header(t, machine) {
    const { state, why } = this.listed.find((item) => item.name === machine) ?? {};
    const problem = machineProblem(state, machines().find((item) => item.name === machine)?.layout);
    const login = state === "needs_login" ? `hc machine login ${machine}` : null;
    const tip = [login && `Click to copy: ${login}`, problem && why].filter(Boolean).join(" · ");
    return h_flex().id(`machine-${machine ?? ""}`).h(HEADER_HEIGHT).flex_none().px(8).gap(8).items_center().overflow_hidden()
      .text_size(11).text_color(t.muted)
      .child(div().flex_1().min_w(0).truncate().child(machine ?? "This computer"))
      .when(Boolean(problem), (el) => el
        .child(div().min_w(0).truncate().text_color(t.blocked).child(problem)))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .when(Boolean(login), (el) => el.cursor_pointer()
        .on_click((_event, cx) => cx.write_to_clipboard(login)))
      .when(!problem, (el) => el.child(this.add(t, `new-on-${machine ?? ""}`, machine)));
  }

  newFolder(t) {
    return h_flex().id("folder-new").size(20).flex_none().items_center().justify_center().cursor_pointer()
      .hover((s) => s.bg(t.hover)).tooltip("New folder")
      .on_click(() => openNameDialog({ machine: spaces().find((space) => space.active)?.machine ?? null }))
      .child(svg(`${ICON_PATH}/folder.svg`).size(12).flex_none().text_color(t.muted));
  }

  line(t, look, source, depth, selected) {
    const target = this.drag?.target;
    const place = target?.kind === source.kind && target.id === source.id ? target.place : null;
    const edge = () => div().absolute().left(0).right(0).h(2).bg(t[look.accent]);
    return h_flex().id(`${source.kind}-${source.id}`).relative().h(look.height).flex_none().pl(8 + 12 * depth).pr(8).gap(8).items_center().overflow_hidden().cursor_pointer()
      .text_size(12.8).text_color(t.foreground)
      .border(1).border_dashed().border_color(selected ? t[look.accent] : t.chrome)
      .when(selected, (el) => el.bg(t.selected))
      .when(!selected, (el) => el.hover((s) => s.bg(t.hover)))
      .on_mouse_down("left", (event) => this.press(source, event))
      .when(place === "inside", (el) => el.border(2).border_color(t[look.accent]))
      .when(place === "before", (el) => el.child(edge().top(0)))
      .when(place === "after", (el) => el.child(edge().bottom(0)));
  }

  row(t, look, { space, depth }) {
    return this.line(t, look, { kind: "space", id: space.id }, depth, space.active)
      .on_click((event) => {
        if (!this.moved) run(event.click_count === 2 ? "space.rename" : "space.select", { id: space.id });
      })
      .on_mouse_down("right", () => openSpaceMenu(space.id))
      .child(div().size(12).flex_none().bg(swatch(space.id, shared("space.colors")?.[space.id], t)))
      .child(div().flex_1().min_w(0).truncate().child(space.name))
      .when(Boolean(space.branch), (el) => el
        .child(div().min_w(0).max_w(96).truncate().text_size(11).text_color(t.dim).child(space.branch)))
      .when(MARKED.includes(space.status), (el) => el.child(div().size(6).flex_none().bg(t[space.status])));
  }

  icon(style, color) {
    const spec = iconSpec(style?.icon);
    if (spec.image) return image(spec.image).size(12).flex_none();
    if (spec.text) return div().w(12).flex_none().text_size(11).child(spec.text);
    return svg(spec.tint ?? `${ICON_PATH}/${spec.name}.svg`).size(12).flex_none().text_color(color);
  }

  folder(t, look, { folder, depth, count, status, active }) {
    const style = look.styles?.[folder.id];
    return this.line(t, look, { kind: "folder", id: folder.id }, depth, active)
      .on_click((event) => {
        if (this.moved) return;
        write(toggleFolder(saved(), folder.id));
        if (event.click_count === 2) openNameDialog({ mode: "rename", id: folder.id });
      })
      .on_mouse_down("right", () => openFolderMenu(folder.id))
      .child(svg(`${ICON_PATH}/chevron-${folder.folded ? "closed" : "open"}.svg`).size(12).flex_none().text_color(t.muted))
      .child(this.icon(style, folderColor(style?.color, t)))
      .child(div().flex_1().min_w(0).truncate().child(folder.name))
      .when(folder.folded, (el) => el.child(div().flex_none().text_size(11).text_color(t.muted).child(String(count))))
      .when(folder.folded && Boolean(status), (el) => el.child(div().size(6).flex_none().bg(t[status])));
  }

  entry(t, look, entry) {
    if (entry.space) return this.row(t, look, entry);
    if (entry.folder) return this.folder(t, look, entry);
    return this.header(t, entry.machine);
  }

  render() {
    if (this.overlay) return this.overlay.render();
    const t = theme();
    const settings = shared("scrapfly.settings");
    const stored = saved();
    const tree = readTree(stored);
    const look = { height: rowHeight(settings), accent: accentName(settings), styles: readable(stored) ? stored.styles : null };
    const groups = groupByMachine(spaces(), [...this.listed.map((machine) => machine.name), ...folderMachines(tree)]);
    const entries = groups.flatMap((group) => [
      ...(groups.length > 1 ? [{ machine: group.machine }] : []),
      ...listRows(tree, group.spaces, group.machine),
    ]);
    this.entries = entries;
    const active = entries.findIndex((entry) => entry.space?.active || entry.active);
    const reveal = () => {
      if (active >= 0) this.scroll.scroll_to_item(active);
    };
    const shown = (entries[active]?.space ?? entries[active]?.folder)?.id;
    if (shown !== this.shown) {
      this.shown = shown;
      reveal();
    }
    return v_flex().size_full().min_h(0).bg(t.chrome).border_r(1).border_dashed().border_color(t.border)
      .child(h_flex().h(28).flex_none().pl(12).pr(4).gap(4).items_center().overflow_hidden()
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted).child("SPACES"))
        .when(readable(stored), (el) => el.child(this.newFolder(t)))
        .child(this.add(t, "space-new")))
      .child(v_flex().flex_1().min_h(0)
        .on_window_mouse_move((event, cx) => this.track(event, cx))
        .on_window_mouse_up("left", (_event, cx) => this.release(cx))
        .child(v_flex().id("space-list").flex_1().min_h(0).px(4).pb(8).overflow_y_scrollbar().track_scroll(this.scroll)
          .on_size_change((_size, cx) => {
            reveal();
            cx.notify();
          })
          .children(entries.map((entry) => this.entry(t, look, entry)))))
      .child(div().id("drag-keys").size(0).track_focus(this.keys)
        .on_key_down((event, cx) => {
          if (event.key === "escape") this.endDrag(cx);
        }));
  }
}
