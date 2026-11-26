import { div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, focused, spaces, run, theme } from "herdr";

function clockText(d) {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export default class Footer {
  init(_p, cx) {
    this.now = new Date();
    if (checking()) return;
    const tick = (cx) => {
      this.now = new Date();
      cx.notify();
    };
    cx.timer.after(60000 - (Date.now() % 60000) + 50, (cx) => {
      tick(cx);
      cx.timer.every(60000, tick);
    });
  }

  pill(t, id, label, onClick, bg = null, fg = null) {
    return div()
      .id(id)
      .px(7)
      .py(2)
      .border_1()
      .border_color(t.border)
      .bg(bg ?? t.raised)
      .text_size(10.5)
      .font_bold()
      .text_color(fg ?? t.foreground)
      .cursor_pointer()
      .hover((s) => s.border_color(t.accent))
      .on_click(onClick)
      .child(label);
  }

  render() {
    const t = theme();
    const f = focused();
    const space = spaces().find((s) => s.active);
    const branch = space?.branch ? `GIT:${space.branch}` : null;
    const cwd = f?.cwd || space?.folder || "";

    return h_flex()
      .id("nes-footer")
      .size_full()
      .px(10)
      .gap(8)
      .items_center()
      .bg(t.chrome)
      .border_t(2)
      .border_color(t.border)
      .child(image("mods/nintendo-8bit/icons/dpad.svg").size(15).flex_none())
      .child(div().text_size(11).font_bold().text_color(t.accent).child("PLAYER 1"))
      .when(Boolean(branch), (el) =>
        el.child(div().px(5).py(1).bg(t.surface).border_1().border_color(t.done).text_size(10.5).text_color(t.done).child(branch)),
      )
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(cwd))
      .child(this.pill(t, "nes-btn-select", "SELECT: LAYOUT", () => run("layout.switch")))
      .child(this.pill(t, "nes-btn-start", "START: CMDS", () => run("app.palette")))
      .child(this.pill(t, "nes-btn-b", "B", () => run("app.settings"), t.solid, "#ffffff"))
      .child(this.pill(t, "nes-btn-a", "A", () => run("app.help"), t.solid, "#ffffff"))
      .child(div().pl(4).text_size(11).font_bold().text_color(t.foreground).child(clockText(this.now)));
  }
}
