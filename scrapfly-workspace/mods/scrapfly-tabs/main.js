import { View, div, image, svg } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import { layout, openOverlay, panes, run, settings, shared, spaces, theme, window as appWindow } from "herdr";
import { accentName, barPadding, findNode, moveIndex, tabName } from "./model.js";

const PANELS = [["files", "Files", "mods/files/file.svg"], ["changes", "Changes", "mods/changes/changes.svg"]];

const stop = (_event, cx) => cx.stop_propagation();

export default class ScrapflyTabs extends View {
  init() {
    this.scroll = ScrollHandle.new();
    this.dragged = null;
    this.shown = "";
  }

  button(t, id, tip, click) {
    return h_flex().id(id).h(26).min_w(26).flex_none().items_center().justify_center().cursor_pointer()
      .text_color(t.muted).hover((s) => s.bg(t.hover)).tooltip(tip)
      .on_mouse_down("left", stop).on_click(click);
  }

  tab(t, space, { tab, program, name }, accent) {
    const id = tab.id;
    return h_flex().id(`sft-${id}`).h(26).px(8).gap(8).flex_none().items_center().cursor_pointer()
      .border(1).border_dashed().border_color(tab.active ? accent : t.chrome)
      .text_color(tab.active ? t.foreground : t.muted)
      .when(tab.active, (el) => el.bg(t.selected))
      .when(!tab.active, (el) => el.hover((s) => s.bg(t.hover)))
      .on_mouse_down("left", (_event, cx) => {
        cx.stop_propagation();
        this.dragged = id;
      })
      .on_mouse_up("left", () => {
        if (this.dragged && this.dragged !== id) run("tab.move", { id: this.dragged, index: moveIndex(space.tabs, id) });
        this.dragged = null;
      })
      .on_click((event) => run(event.click_count === 2 ? "tab.rename" : "tab.select", { id }))
      .on_mouse_down("right", (_event, cx) => {
        cx.stop_propagation();
        openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id, space: space.id } } });
      })
      .when(Boolean(program?.icon), (el) => el.child(program.tint
        ? svg(program.icon).size(14).flex_none().text_color(t.muted)
        : image(program.icon).size(14).flex_none()))
      .child(div().max_w(170).truncate().child(name))
      .when(tab.zoomed, (el) => el.child(div().flex_none().text_color(t.dim).child("Z")))
      .when(tab.status === "working", (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(tab.status === "blocked" || tab.status === "done", (el) => el.child(div().size(6).flex_none().bg(t[tab.status])))
      .child(h_flex().id(`sft-close-${id}`).size(16).flex_none().items_center().justify_center()
        .when(tab.active, (el) => el.hover((s) => s.bg(t.hover)).tooltip("Close tab")
          .on_mouse_down("left", stop)
          .on_click((event, cx) => {
            cx.stop_propagation();
            if (event.click_count > 1) return;
            run("tab.close", { id });
          })
          .child(svg("mods/pane/close.svg").size(12).text_color(t.dim))));
  }

  panelToggles(t, root) {
    const panel = findNode(root, "panel");
    if (!panel) return [];
    const active = findNode(root, "panel-body")?.active;
    const enabled = shared("workspace.panels") ?? PANELS.map(([id]) => id);
    return PANELS.filter(([id]) => enabled.includes(id)).map(([id, label, icon]) => {
      const on = !panel.hidden && active === id;
      return this.button(t, `sft-panel-${id}`, `${on ? "Hide" : "Show"} ${label}`, () => {
        if (on) {
          run("layout.hide", { id: "panel" });
          return;
        }
        run("layout.select", { stack: "panel-body", child: id });
        run("layout.show", { id: "panel" });
      })
        .px(8).gap(4).text_color(on ? t.foreground : t.muted)
        .when(on, (el) => el.bg(t.selected))
        .child(svg(icon).size(14).flex_none())
        .child(label);
    });
  }

  windowButtons(t, maximized) {
    return [["minimize", "Minimize", "win-min"], ["maximize", maximized ? "Restore" : "Maximize", maximized ? "win-restore" : "win-max"], ["close", "Close window", "win-close"]]
      .map(([action, tip, icon]) => this.button(t, `sft-window-${action}`, tip, () => run(`window.${action}`))
        .child(svg(`mods/tabs/${icon}.svg`).size(16).flex_none()));
  }

  render() {
    const t = theme();
    const accent = t[accentName(shared("scrapfly.settings"))];
    const root = layout();
    const win = appWindow();
    const space = spaces().find((item) => item.active);
    const all = panes();
    const items = (space?.tabs ?? []).map((tab) => {
      const own = all.filter((pane) => pane.tab === tab.id);
      const lead = own.find((pane) => pane.program?.agent) ?? own[0];
      return { tab, program: lead?.program, name: tabName(tab, lead) };
    });
    const active = items.findIndex(({ tab }) => tab.active);
    const reveal = () => {
      if (active >= 0) this.scroll.scroll_to_item(active);
    };
    const shown = JSON.stringify([active, items[active]?.tab.id]);
    if (shown !== this.shown) {
      this.shown = shown;
      reveal();
    }
    let left = 8;
    if (win?.platform === "macos" && win.titlebar === "none" && !win.fullscreen) {
      const sidebar = findNode(root, "sidebar");
      const sidebarWidth = sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0;
      left = barPadding(root?.traffic_lights?.[0], sidebarWidth, settings().zoom);
    }
    return h_flex().id("sft-bar").size_full().min_w(0).pl(left).pr(8).gap(4).items_center().bg(t.chrome)
      .border_b(1).border_dashed().border_color(t.border).text_size(12.8)
      .on_window_mouse_move((event) => {
        if (event.pressed_button !== "left") this.dragged = null;
      })
      .child(h_flex().id("sft-scroll").flex_1().min_w(0).h_full().gap(4).items_center()
        .overflow_x_scrollbar().track_scroll(this.scroll)
        .on_size_change((_size, cx) => {
          reveal();
          cx.notify();
        })
        .children(items.map((item) => this.tab(t, space, item, accent))))
      .child(this.button(t, "sft-new", "New", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })).child("+"))
      .children(this.panelToggles(t, root))
      .children(win?.buttons ? this.windowButtons(t, win.maximized) : []);
  }
}
