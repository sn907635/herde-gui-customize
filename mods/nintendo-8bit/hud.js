import { div, image } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, agents, run, openOverlay, theme, window as win, layout, settings } from "herdr";
import { marioStatus } from "./sprite.js";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

function own(el) {
  return el
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_mouse_down("right", (_e, cx) => cx.stop_propagation());
}

const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

function tabLabel(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "TERM";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

export default class Hud {
  init() {
    this.scroll = ScrollHandle.new();
    this.pressed = null;
    this.selectedId = null;
  }

  button(t, id, label, onClick, active = false, bg = null) {
    return own(
      h_flex()
        .id(id)
        .h(26)
        .px(8)
        .gap(5)
        .flex_none()
        .items_center()
        .justify_center()
        .border_2()
        .border_color(active ? t.accent : t.border)
        .bg(bg ?? (active ? t.selected : t.surface))
        .text_size(11.5)
        .font_bold()
        .text_color(active ? t.accent : t.foreground)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).border_color(t.accent))
        .on_click(onClick)
        .child(label),
    );
  }

  render() {
    const t = theme();
    const w = win() ?? {};
    const root = layout();
    const sidebar = find(root, "sidebar");
    const stageBar = find(root, "stage-bar");
    const panel = find(root, "panel");
    const body = find(root, "panel-body");
    const space = spaces().find((s) => s.active);
    const tabs = space?.tabs ?? [];
    const activeIndex = tabs.findIndex((c) => c.active);
    const activeId = tabs[activeIndex]?.id ?? null;

    if (activeId && activeId !== this.selectedId) {
      this.selectedId = activeId;
      if (activeIndex >= 0) this.scroll.scroll_to_item(activeIndex);
    }

    const lightsPad = w.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / (Number(settings().zoom) || 1))
      : 10;

    const allPanes = panes();
    const allAgents = agents();
    const workingCount = allAgents.filter((a) => a.status === "working").length;
    const blockedCount = allAgents.filter((a) => a.status === "blocked").length;

    const panelBtn = (id, text) => {
      const on = panel && !panel.hidden && body?.active === id;
      return this.button(t, `nes-panel-${id}`, text, () => {
        if (on) run("layout.hide", { id: "panel" });
        else {
          run("layout.select", { stack: "panel-body", child: id });
          run("layout.show", { id: "panel" });
        }
      }, on);
    };

    const tabItem = (c, i) => {
      const lead = allPanes.find((p) => p.tab === c.id && p.program?.agent) ?? allPanes.find((p) => p.tab === c.id);
      const name = tabLabel(c, lead);
      const statusColor = c.status ? t[c.status] : null;
      return own(
        h_flex()
          .id(`nes-tab-${c.id}`)
          .h(28)
          .px(9)
          .gap(6)
          .flex_none()
          .items_center()
          .border_2()
          .border_color(c.active ? t.accent : t.border)
          .bg(c.active ? t.selected : t.surface)
          .text_size(12)
          .text_color(c.active ? t.foreground : t.muted)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_mouse_down("left", (e, cx) => {
            cx.stop_propagation();
            this.pressed = i;
            if (e.click_count === 2) run("tab.rename", { id: c.id });
          })
          .on_mouse_up("left", () => {
            const from = this.pressed;
            this.pressed = null;
            if (from !== null && from !== i) run("tab.move", { id: tabs[from].id, index: i + 1 });
            else run("tab.select", { id: c.id });
          })
          .on_mouse_down("right", (_e, cx) => {
            cx.stop_propagation();
            openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space?.id } } });
          })
          .when(Boolean(statusColor), (el) => el.child(marioStatus(c.status, 14)))
          .when(!statusColor, (el) =>
            el.child(div().size(6).flex_none().bg(c.active ? t.accent : t.dim)),
          )
          .child(div().max_w(160).truncate().child(c.zoomed ? `[Z] ${name}` : name))
          .when(c.active, (el) =>
            el.child(
              own(
                div()
                  .id(`nes-tab-x-${c.id}`)
                  .px(3)
                  .text_size(11)
                  .text_color(t.dim)
                  .hover((s) => s.text_color(t.solid))
                  .on_click((_e, cx) => {
                    cx.stop_propagation();
                    run("tab.close", { id: c.id });
                  })
                  .child("X"),
              ),
            ),
          ),
      );
    };

    return h_flex()
      .id("nes-hud")
      .size_full()
      .min_w(0)
      .pl(lightsPad)
      .pr(10)
      .gap(8)
      .items_center()
      .bg(t.chrome)
      .border_b(2)
      .border_color(t.solid)
      .on_mouse_up("left", () => { this.pressed = null; })
      .child(
        own(
          h_flex()
            .id("nes-brand")
            .h(28)
            .px(8)
            .gap(6)
            .flex_none()
            .items_center()
            .border_2()
            .border_color(t.solid)
            .bg(t.background)
            .cursor_pointer()
            .hover((s) => s.border_color(t.accent))
            .on_click(() => run("layout.toggle", { id: "sidebar" }))
            .child(image("mods/nintendo-8bit/icons/famicom.svg").size(15).flex_none())
            .child(div().text_size(12).font_bold().text_color(t.foreground).child("HERDR-8"))
            .when(Boolean(sidebar?.hidden), (el) => el.child(div().text_size(10).text_color(t.accent).child("▶"))),
        ),
      )
      .when(Boolean(space), (el) =>
        el.child(
          div()
            .flex_none()
            .max_w(140)
            .truncate()
            .px(6)
            .py(3)
            .bg(t.surface)
            .border_1()
            .border_color(t.border)
            .text_size(11)
            .text_color(t.accent)
            .child(`W${space.index}:${space.name}`),
        ),
      )
      .child(
        h_flex()
          .id("nes-tab-scroll")
          .flex_1()
          .min_w(0)
          .h_full()
          .gap(4)
          .items_center()
          .overflow_x_scrollbar()
          .track_scroll(this.scroll)
          .children(tabs.map(tabItem)),
      )
      .child(this.button(t, "nes-new", "+ STAGE", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))
      .child(this.button(t, "nes-split", "SPLIT", () => run("mod.open", { name: "split-picker" })))
      .child(
        own(
          h_flex()
            .h(26)
            .px(8)
            .gap(6)
            .flex_none()
            .items_center()
            .bg(t.background)
            .border_2()
            .border_color(blockedCount > 0 ? t.blocked : t.border)
            .text_size(11)
            .child(image("mods/nintendo-8bit/icons/coin.svg").size(12).flex_none())
            .child(div().text_color(t.accent).child(`x${String(workingCount).padStart(2, "0")}`))
            .when(blockedCount > 0, (el) =>
              el.child(image("mods/nintendo-8bit/icons/heart.svg").size(12).flex_none())
                .child(div().text_color(t.blocked).child(`!${blockedCount}`)),
            ),
        ),
      )
      .child(this.button(t, "nes-novel", "NOVEL", () => run("mod.open", { name: "novel-reader" })))
      .child(this.button(t, "nes-themes", "THEME", () => run("mod.open", { name: "win-themes" })))
      .child(this.button(t, "nes-stage-toggle", "WORLD", () => run("layout.toggle", { id: "stage-bar" }), Boolean(stageBar && !stageBar.hidden)))
      .child(panelBtn("files", "FILES"))
      .child(panelBtn("changes", "DIFF"))
      .when(Boolean(w.buttons), (el) =>
        el
          .child(this.button(t, "nes-win-min", "_", () => run("window.minimize")))
          .child(this.button(t, "nes-win-max", w.maximized ? "▣" : "□", () => run("window.maximize")))
          .child(this.button(t, "nes-win-x", "X", () => run("window.close"), false, t.solid)),
      );
  }
}
