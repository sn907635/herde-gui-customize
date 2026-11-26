import { div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, openOverlay, theme, home } from "herdr";
import { marioStatus } from "./sprite.js";

function shortDir(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") || cwd.startsWith(h + "\\") ? "~" + cwd.slice(h.length) : cwd;
}

export default class NesPane {
  btn(t, id, label, command, args, danger = false) {
    return div()
      .id(id)
      .px(6)
      .py(2)
      .border_1()
      .border_color(danger ? t.solid : t.border)
      .bg(danger ? t.solid : t.raised)
      .text_size(10.5)
      .font_bold()
      .text_color(danger ? t.solid_foreground : t.foreground)
      .cursor_pointer()
      .hover((s) => s.border_color(t.accent).bg(danger ? t.blocked : t.hover))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(label);
  }

  render() {
    const t = theme();
    const paneId = props()?.pane;
    const p = panes().find((x) => x.pane === paneId);
    if (!p) return div();

    const g = p.program;
    const title = p.name || ((g?.agent || g?.shell) && g.name) || p.title || "SHELL";
    const where = shortDir(p.cwd);
    const pic = g?.icon
      ? (g.tint ? svg(g.icon).size(13).flex_none().text_color(p.focused ? t.accent : t.muted) : image(g.icon).size(13).flex_none())
      : image("mods/nintendo-8bit/icons/dpad.svg").size(13).flex_none();

    return h_flex()
      .id(`nes-pane-${paneId}`)
      .size_full()
      .px(10)
      .gap(8)
      .items_center()
      .bg(p.focused ? t.selected : t.surface)
      .border_b(2)
      .border_color(p.focused ? t.accent : t.border)
      .text_size(12)
      .on_click(() => run("pane.focus", { pane: paneId }))
      .child(pic)
      .child(div().flex_none().max_w(260).truncate().font_bold().text_color(p.focused ? t.accent : t.foreground).child(title))
      .child(div().flex_1().truncate().text_size(11).text_color(t.dim).child(where))
      .when(Boolean(p.status), (el) => el.child(marioStatus(p.status, 16)))
      .when(p.status === "blocked", (el) =>
        el.child(div().px(5).py(1).bg(t.blocked).text_size(10).font_bold().text_color("#ffffff").child("ASK!")),
      )
      .child(
        div()
          .id(`np-split-${paneId}`)
          .px(6)
          .py(2)
          .border_1()
          .border_color(t.border)
          .bg(t.raised)
          .text_size(10.5)
          .font_bold()
          .text_color(t.accent)
          .cursor_pointer()
          .hover((s) => s.border_color(t.accent).bg(t.hover))
          .on_click((_e, cx) => {
            cx.stop_propagation();
            openOverlay({ mod: "split-picker", kind: "dialog", width: 580, height: 580, props: { pane: paneId } });
          })
          .child("SPLIT ⊞"),
      )
      .child(this.btn(t, `np-z-${paneId}`, p.zoomed ? "UNZOOM" : "ZOOM", "pane.zoom", { pane: paneId }))
      .child(this.btn(t, `np-x-${paneId}`, "X", "pane.close", { pane: paneId }, true));
  }
}
