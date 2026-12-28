import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { closeOverlay, openOverlay, shared, spaces, theme } from "herdr";
import { colorSpace, createFolder, deleteFolder, newId, renameFolder, styleFolder } from "./edits.js";
import { COLORS, ICONS, accentName, folderColor, iconSpec } from "./model.js";
import { saved, write } from "./store.js";
import { readable, readTree } from "./tree.js";

const MOD = "scrapfly-spaces";

function popup(view, height, props) {
  openOverlay({ mod: MOD, kind: "popup", frame: "none", width: 200, height, props: { view, ...props } });
}

export const openFolderMenu = (id) => popup("folder", 170, { id });
export const openSpaceMenu = (id) => popup("space", 94, { id });

export function openNameDialog(props) {
  openOverlay({ mod: MOD, kind: "dialog", frame: "none", width: 280, height: 112, props: { view: "name", ...props } });
}

function openDeleteDialog(id) {
  openOverlay({ mod: MOD, kind: "dialog", frame: "none", width: 300, height: 128, props: { view: "delete", id } });
}

export class Overlay {
  constructor(props) {
    this.props = props;
    if (props.view !== "name") return;
    const current = props.mode === "rename" ? readTree(saved()).folders.get(props.id)?.name : "";
    this.input = InputState.new({ placeholder: "Folder name", value: current ?? "" });
    this.input.on("submit", () => this.submit());
    this.input.focus();
  }

  close() {
    closeOverlay(this.props.overlay);
  }

  submit() {
    const { mode, id, parent, space, machine } = this.props;
    const name = this.input.value();
    if (mode === "rename") {
      if (!name.trim()) return;
      write(renameFolder(saved(), id, name));
    } else {
      write(createFolder(saved(), { id: newId(), name, parent, space, machine }, spaces().map((item) => item.id)));
    }
    this.close();
  }

  item(t, id, label, click) {
    return h_flex().id(id).h(28).flex_none().px(8).items_center().cursor_pointer()
      .hover((s) => s.bg(t.hover)).on_click(click)
      .child(label);
  }

  button(t, id, label, click) {
    return h_flex().id(id).h(24).px(12).flex_none().items_center().cursor_pointer()
      .border(1).border_dashed().border_color(t.border)
      .hover((s) => s.bg(t.hover)).on_click(click)
      .child(label);
  }

  swatches(t, chosen, pick) {
    const cell = (id, tip, color) => h_flex().id(id).size(20).flex_none().items_center().justify_center().cursor_pointer()
      .border(1).border_dashed().border_color(color === chosen ? t.foreground : t.popover)
      .tooltip(tip).on_click(() => pick(color));
    return h_flex().h(28).flex_none().px(4).gap(2).items_center()
      .children(COLORS.map((color) => cell(`color-${color}`, color, color).child(div().size(12).bg(t[color]))))
      .child(cell("color-none", "No color", null).text_size(11).text_color(t.muted).child("×"));
  }

  icons(t, style) {
    const spec = iconSpec(style?.icon);
    return h_flex().h(48).flex_none().px(4).flex_wrap().items_center()
      .children(ICONS.map((name) => h_flex().id(`icon-${name}`).w(31).h(24).flex_none().items_center().justify_center().cursor_pointer()
        .border(1).border_dashed().border_color(spec.name === name && style?.icon ? t.foreground : t.popover)
        .hover((s) => s.bg(t.hover)).tooltip(name)
        .on_click(() => write(styleFolder(saved(), this.props.id, { icon: name })))
        .child(svg(`mods/${MOD}/icons/${name}.svg`).size(12).text_color(folderColor(style?.color, t)))));
  }

  folderMenu(t) {
    const { id } = this.props;
    const stored = saved();
    if (!readable(stored) || !readTree(stored).folders.has(id)) return [];
    const style = stored.styles?.[id];
    return [
      this.item(t, "rename", "Rename", () => {
        this.close();
        openNameDialog({ mode: "rename", id });
      }),
      this.item(t, "new-inside", "New folder inside", () => {
        this.close();
        openNameDialog({ parent: id });
      }),
      this.swatches(t, style?.color ?? null, (color) => write(styleFolder(saved(), id, { color }))),
      this.icons(t, style),
      this.item(t, "delete", "Delete", () => {
        this.close();
        openDeleteDialog(id);
      }),
    ];
  }

  spaceMenu(t) {
    const { id } = this.props;
    return [
      this.swatches(t, shared("space.colors")?.[id] ?? null, (color) => write(colorSpace(shared("space.colors"), id, color))),
      ...(readable(saved()) ? [this.item(t, "new-folder", "New folder", () => {
        this.close();
        openNameDialog({ space: id });
      })] : []),
      this.item(t, "more", "Space menu…", () => {
        this.close();
        openOverlay({ mod: "menu", kind: "popup", width: 200, height: 260, props: { tab: "space", target: { id } } });
      }),
    ];
  }

  nameDialog(t) {
    return [
      div().text_size(11).text_color(t.muted).child(this.props.mode === "rename" ? "Rename folder" : "New folder"),
      Input.new(this.input).h(28).px(8).flex_none().border(1).border_dashed().border_color(t.input),
      h_flex().flex_none().gap(8).justify_end()
        .child(this.button(t, "cancel", "Cancel", () => this.close()))
        .child(this.button(t, "save", "Save", () => this.submit()).border_color(t[accentName(shared("scrapfly.settings"))])),
    ];
  }

  deleteDialog(t) {
    const folder = readTree(saved()).folders.get(this.props.id);
    return [
      div().truncate().child(folder ? `Delete folder "${folder.name}"?` : "This folder is gone."),
      div().text_size(11).text_color(t.muted).child("Its spaces and folders move out. The spaces stay open."),
      h_flex().flex_none().gap(8).justify_end()
        .child(this.button(t, "cancel", "Cancel", () => this.close()))
        .child(this.button(t, "confirm", "Delete", () => {
          write(deleteFolder(saved(), this.props.id));
          this.close();
        }).border_color(t.blocked)),
    ];
  }

  render() {
    const t = theme();
    const { view } = this.props;
    const dialog = view === "name" || view === "delete";
    const body = view === "folder" ? this.folderMenu(t)
      : view === "space" ? this.spaceMenu(t)
        : view === "name" ? this.nameDialog(t)
          : this.deleteDialog(t);
    return v_flex().size_full().bg(t.popover).border(1).border_dashed().border_color(t.border)
      .text_size(12.8).text_color(t.foreground)
      .when(dialog, (el) => el.p(12).gap(8))
      .when(!dialog, (el) => el.py(4))
      .children(body);
  }
}
