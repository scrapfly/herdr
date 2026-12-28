import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, checking, run, setAgentOrder, shared, theme, window as appWindow } from "herdr";
import { accentName, agentName, elapsed, groupAgents, rowHeight } from "./model.js";

const CLOCK_MS = 30_000;

export default class ScrapflyAgents extends View {
  init(_props, cx) {
    this.hovered = null;
    if (checking()) return;
    cx.timer.every(CLOCK_MS, (cx) => {
      if (appWindow()?.visible !== false) cx.notify();
    });
  }

  pinButton(t, agent) {
    const hovered = this.hovered === agent.address;
    return h_flex().id(`pin-${agent.address}`).size(16).flex_none().items_center().justify_center()
      .opacity(hovered || agent.pinned ? 1 : 0)
      .hover((s) => s.bg(agent.focused ? t.hover : t.selected))
      .tooltip(agent.pinned ? "Unpin agent" : "Pin agent")
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      .on_click((event, cx) => {
        cx.stop_propagation();
        if (event.click_count > 1) return;
        this.hovered = null;
        run("terminal.pin", { terminal: agent.address, pinned: !agent.pinned });
        cx.notify();
      })
      .child(svg(`mods/workspace-chrome/${agent.pinned && hovered ? "pin-off" : "pin"}.svg`).size(12).text_color(t.dim));
  }

  row(t, agent, now, sharesTab, accent, height) {
    const { icon, tint } = agent.program;
    const name = agentName(agent, sharesTab);
    const time = elapsed(agent.since, now);
    return h_flex().id(`agent-${agent.address}`).h(height).flex_none().px(8).gap(8).items_center().overflow_hidden().cursor_pointer()
      .text_size(12.8).text_color(t.foreground)
      .border(1).border_dashed().border_color(agent.focused ? accent : t.chrome)
      .when(agent.focused, (el) => el.bg(t.selected))
      .when(!agent.focused, (el) => el.hover((s) => s.bg(t.hover)))
      .tooltip(`${agent.space_name} · ${name}`)
      .on_click(() => run("pane.focus", { pane: agent.pane }))
      .on_hover((hovered, cx) => {
        if (hovered) this.hovered = agent.address;
        else if (this.hovered === agent.address) this.hovered = null;
        cx.notify();
      })
      .when(Boolean(icon), (el) => el.child(tint ? svg(icon).size(12).flex_none().text_color(t.foreground) : image(icon).w(12).h(12).flex_none()))
      .child(div().flex_1().min_w(0).truncate().child(name))
      .when(Boolean(time), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(time)))
      .when(Boolean(agent.address), (el) => el.child(this.pinButton(t, agent)))
      .child(agent.status === "working"
        ? svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)
        : div().size(6).flex_none().bg(t[agent.status] ?? t.idle));
  }

  render() {
    const t = theme();
    const prefs = shared("scrapfly.settings");
    const accent = t[accentName(prefs)];
    const height = rowHeight(prefs);
    const listed = agents();
    const groups = groupAgents(listed);
    setAgentOrder(groups.flatMap((group) => group.agents.map((agent) => agent.address)));
    const now = Date.now();
    const rows = groups.flatMap((group) => [
      h_flex().h(height).flex_none().px(8).gap(8).items_center().overflow_hidden().text_size(11).text_color(t.muted)
        .child(div().min_w(0).truncate().child(group.status.toUpperCase()))
        .child(div().flex_none().text_color(t.dim).child(String(group.agents.length))),
      ...group.agents.map((agent) => this.row(t, agent, now, listed.some((other) => other.tab === agent.tab && other.address !== agent.address), accent, height)),
    ]);
    return v_flex().size_full().min_h(0).bg(t.chrome).border_t(1).border_r(1).border_dashed().border_color(t.border)
      .child(h_flex().h(28).flex_none().px(12).items_center().overflow_hidden()
        .child(div().min_w(0).truncate().text_size(11).text_color(t.muted).child("AGENTS")))
      .when(rows.length === 0, (el) => el.child(div().px(12).text_size(12.8).text_color(t.dim).child("No agents yet.")))
      .child(v_flex().id("agent-list").flex_1().min_h(0).px(4).pb(8).overflow_y_scrollbar().children(rows));
  }
}
