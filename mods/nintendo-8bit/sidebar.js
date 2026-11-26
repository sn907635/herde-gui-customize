import { div } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { spaces, agents, run, openOverlay, setAgentOrder, theme } from "herdr";
import { marioStatus } from "./sprite.js";

const STATUS_BADGE = {
  working: ["RUN", "working"],
  blocked: ["ASK", "blocked"],
  done: ["1UP", "done"],
  idle: ["ZZZ", "dim"],
};

export class SpacesPanel {
  init() {
    this.scroll = ScrollHandle.new();
  }

  render() {
    const t = theme();
    const list = spaces();
    return v_flex()
      .size_full()
      .min_h(0)
      .p(8)
      .gap(6)
      .bg(t.chrome)
      .child(
        h_flex()
          .h(24)
          .flex_none()
          .px(4)
          .items_center()
          .justify_between()
          .child(div().text_size(11.5).font_bold().text_color(t.accent).child("▶ WORLD SELECT"))
          .child(
            div()
              .id("nes-world-add")
              .px(6)
              .py(2)
              .border_2()
              .border_color(t.border)
              .bg(t.surface)
              .text_size(11)
              .text_color(t.foreground)
              .cursor_pointer()
              .hover((s) => s.border_color(t.accent).bg(t.hover))
              .on_click(() => run("space.new"))
              .child("+"),
          ),
      )
      .child(
        v_flex()
          .id("nes-spaces-list")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .track_scroll(this.scroll)
          .gap(4)
          .children(
            list.map((s) => {
              const stColor = s.status ? t[s.status] : null;
              return h_flex()
                .id(`nes-sp-${s.id}`)
                .px(8)
                .py(7)
                .gap(7)
                .items_center()
                .border_2()
                .border_color(s.active ? t.accent : t.border)
                .bg(s.active ? t.selected : t.surface)
                .cursor_pointer()
                .hover((el) => el.bg(t.hover).border_color(t.accent))
                .on_click(() => run("space.select", { id: s.id }))
                .on_mouse_down("right", (_e, cx) => {
                  cx.stop_propagation();
                  openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "space", target: { id: s.id } } });
                })
                .child(
                  div()
                    .w(12)
                    .flex_none()
                    .text_size(11)
                    .text_color(s.active ? t.accent : t.dim)
                    .child(s.active ? "▶" : String(s.index)),
                )
                .child(
                  v_flex()
                    .flex_1()
                    .min_w(0)
                    .gap(2)
                    .child(div().truncate().text_size(12.5).font_semibold().text_color(s.active ? t.foreground : t.muted).child(s.name))
                    .when(Boolean(s.branch || s.machine), (el) =>
                      el.child(
                        div()
                          .truncate()
                          .text_size(10.5)
                          .text_color(t.dim)
                          .child([s.machine, s.branch].filter(Boolean).join(" · ")),
                      ),
                    ),
                )
                .when(Boolean(stColor), (el) => el.child(marioStatus(s.status, 14)));
            }),
          ),
      );
  }
}

export class AgentsPanel {
  init() {
    this.scroll = ScrollHandle.new();
  }

  render() {
    const t = theme();
    const list = agents();
    setAgentOrder(list.map((a) => a.address));

    return v_flex()
      .size_full()
      .min_h(0)
      .p(8)
      .gap(6)
      .bg(t.chrome)
      .child(
        h_flex()
          .h(24)
          .flex_none()
          .px(4)
          .items_center()
          .justify_between()
          .child(div().text_size(11.5).font_bold().text_color("#3cbcfc").child("★ PARTY STATUS"))
          .child(div().text_size(10.5).text_color(t.dim).child(`${list.length} HERO`)),
      )
      .child(
        v_flex()
          .id("nes-agents-box")
          .flex_1()
          .min_h(0)
          .p(6)
          .border_2()
          .border_color(t.foreground)
          .bg(t.background)
          .overflow_y_scrollbar()
          .track_scroll(this.scroll)
          .gap(4)
          .when(list.length === 0, (el) =>
            el.child(div().p(8).text_size(11.5).text_color(t.dim).child("NO AGENTS IN PARTY")),
          )
          .children(
            list.map((a) => {
              const [badgeText, badgeKey] = STATUS_BADGE[a.status] ?? ["---", "dim"];
              const badgeColor = t[badgeKey] ?? t.dim;
              const label = a.pane_name || a.program?.name || a.title || a.address;
              return h_flex()
                .id(`nes-ag-${a.address}`)
                .px(8)
                .py(6)
                .gap(7)
                .items_center()
                .border_1()
                .border_color(a.focused ? t.accent : t.border)
                .bg(a.focused ? t.selected : t.surface)
                .cursor_pointer()
                .hover((el) => el.bg(t.hover).border_color(t.accent))
                .on_click(() => run("agent.focus", { terminal: a.address }))
                .child(marioStatus(a.status, 18))
                .child(
                  v_flex()
                    .flex_1()
                    .min_w(0)
                    .gap(1)
                    .child(div().truncate().text_size(12).text_color(a.focused ? t.foreground : t.muted).child(label))
                    .child(div().truncate().text_size(10).text_color(t.dim).child(`${a.space_name} #${a.tab_index}`)),
                )
                .child(
                  div()
                    .px(4)
                    .py(1)
                    .border_1()
                    .border_color(badgeColor)
                    .text_size(10)
                    .font_bold()
                    .text_color(badgeColor)
                    .child(badgeText),
                );
            }),
          ),
      );
  }
}
