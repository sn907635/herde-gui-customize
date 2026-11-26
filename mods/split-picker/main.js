// Visual Split Pane picker: lets the user choose which pane in the active tab
// to split, which direction (up / down / left / right), and what to open inside.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import {
  checking,
  closeOverlay,
  focused,
  knownAgents,
  panes,
  props,
  run,
  shared,
  setShared,
  spaces,
  theme,
} from "herdr";

const KNOWN_CACHE = "new-menu.agents";

const BUILTIN_MODS = [
  { key: "mod:files", name: "Files", mod: "files", icon: "mods/files/file.svg", tint: true },
  { key: "mod:changes", name: "Changes", mod: "changes", icon: "mods/changes/changes.svg", tint: true },
  { key: "mod:novel-reader", name: "Novel Reader", mod: "novel-reader", icon: "mods/files/file.svg", tint: true },
  { key: "mod:agent-quota", name: "Agent Quota", mod: "agent-quota", icon: "icons/codex.svg", tint: false },
];

const DIRECTIONS = {
  up: { label: "↑ 上方", hint: "新增在上方", splitDir: "down", swap: true },
  down: { label: "↓ 下方", hint: "新增在下方", splitDir: "down", swap: false },
  left: { label: "← 左側", hint: "新增在左側", splitDir: "right", swap: true },
  right: { label: "→ 右側", hint: "新增在右側", splitDir: "right", swap: false },
};

function paneLabel(p) {
  if (!p) return "Pane";
  if (p.mod) return p.name || p.title || p.mod;
  const g = p.program;
  return p.name || ((g?.agent || g?.shell) && g.name) || p.title || g?.name || "Terminal";
}

function renderIcon(item, size, color) {
  if (!item?.icon) return null;
  return item.tint
    ? svg(item.icon).size(size).flex_none().text_color(color)
    : image(item.icon).size(size).flex_none();
}

export default class SplitPicker extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.hoverDir = "right";
    this.targetKey = "terminal";
    this.selectedPane = props()?.pane ?? focused()?.pane ?? null;
    this.busy = false;

    const space = spaces().find((s) => s.active);
    const machine = space?.machine ?? "";
    this.agents = (shared(KNOWN_CACHE)?.[machine] ?? []).filter((a) => a.installed);

    if (checking()) return;

    cx.timer.after(60, () => this.handle.focus());
    cx.spawn(async (cx) => {
      try {
        const list = await knownAgents({ on: space?.machine ?? null });
        setShared(KNOWN_CACHE, { ...(shared(KNOWN_CACHE) ?? {}), [machine]: list });
        this.agents = list.filter((a) => a.installed);
        cx.notify();
      } catch {
        // Keep cached agents if check fails.
      }
    });
  }

  activeTabPanes() {
    const space = spaces().find((s) => s.active);
    const tab = space?.tabs?.find((t) => t.active);
    const list = tab ? panes().filter((p) => p.tab === tab.id) : [];
    return { tab, list };
  }

  resolveTargetPane(list) {
    if (!list.length) return null;
    return list.find((p) => p.pane === this.selectedPane) ?? list.find((p) => p.focused) ?? list[0];
  }

  contentChoices() {
    const items = [{ key: "terminal", name: "Terminal", icon: "icons/shell.svg", tint: true, kind: "terminal" }];
    for (const a of this.agents) {
      items.push({ key: `agent:${a.key}`, name: a.name, icon: a.icon, tint: a.tint, kind: "agent", argv: a.run });
    }
    for (const m of BUILTIN_MODS) {
      items.push({ ...m, kind: "mod" });
    }
    return items;
  }

  async performSplit(dirKey, cx) {
    if (this.busy) return;
    const cfg = DIRECTIONS[dirKey];
    if (!cfg) return;

    const { tab, list } = this.activeTabPanes();
    const target = this.resolveTargetPane(list);
    if (!target || !tab) {
      this.closeSelf();
      return;
    }

    const choice = this.contentChoices().find((c) => c.key === this.targetKey) ?? { kind: "terminal" };
    const args = { direction: cfg.splitDir, pane: target.pane };
    if (choice.kind === "agent" && Array.isArray(choice.argv)) {
      args.argv = choice.argv;
    } else if (choice.kind === "mod" && choice.mod) {
      args.mod = choice.mod;
    }

    const beforeIds = new Set(panes().map((p) => p.pane));
    this.busy = true;
    run("pane.split", args);

    if (cfg.swap) {
      let created = panes().find((p) => p.tab === tab.id && !beforeIds.has(p.pane));
      if (!created) {
        await cx.sleep(40);
        created = panes().find((p) => p.tab === tab.id && !beforeIds.has(p.pane));
      }
      if (created) {
        run("pane.swap", { pane: created.pane, target: target.pane });
        run("pane.focus", { pane: created.pane });
      }
    }

    this.busy = false;
    this.closeSelf();
  }

  closeSelf() {
    const ov = props()?.overlay;
    if (ov) closeOverlay(ov);
  }

  onKeyDown(e, cx) {
    if (e.key === "escape") {
      this.closeSelf();
      cx.stop_propagation();
      return;
    }
    if (e.key === "tab") {
      const { list } = this.activeTabPanes();
      if (list.length > 1) {
        const cur = this.resolveTargetPane(list);
        const idx = list.findIndex((p) => p.pane === cur?.pane);
        this.selectedPane = list[(idx + 1) % list.length].pane;
        cx.notify();
      }
      cx.stop_propagation();
      return;
    }
    const keyMap = {
      up: "up",
      k: "up",
      w: "up",
      down: "down",
      j: "down",
      s: "down",
      left: "left",
      h: "left",
      a: "left",
      right: "right",
      l: "right",
      d: "right",
    };
    const dir = keyMap[e.key];
    if (dir) {
      cx.stop_propagation();
      this.performSplit(dir, cx);
    }
  }

  zoneButton(t, dirKey, vertical = false) {
    const cfg = DIRECTIONS[dirKey];
    const active = this.hoverDir === dirKey;
    return h_flex()
      .id(`sp-dir-${dirKey}`)
      .when(vertical, (el) => el.w_full().h(46))
      .when(!vertical, (el) => el.w(88).h_full())
      .items_center()
      .justify_center()
      .rounded(7)
      .border_2()
      .border_color(active ? t.accent : t.border)
      .bg(active ? t.selected : t.surface)
      .text_size(12.5)
      .font_semibold()
      .text_color(active ? t.accent : t.foreground)
      .cursor_pointer()
      .on_hover((hovered, cx) => {
        if (hovered && this.hoverDir !== dirKey) {
          this.hoverDir = dirKey;
          cx.notify();
        }
      })
      .on_click((_e, cx) => this.performSplit(dirKey, cx))
      .child(cfg.label);
  }

  renderPreviewCenter(t, target) {
    const dir = this.hoverDir || "right";
    const isVert = dir === "up" || dir === "down";
    const newFirst = dir === "up" || dir === "left";

    const origBox = v_flex()
      .flex_1()
      .min_w(0)
      .min_h(0)
      .p(6)
      .items_center()
      .justify_center()
      .rounded(5)
      .bg(t.surface)
      .border_1()
      .border_color(t.border)
      .child(div().text_size(10.5).text_color(t.dim).child("原視窗"))
      .child(div().max_w_full().truncate().text_size(11.5).font_semibold().text_color(t.muted).child(paneLabel(target)));

    const newBox = v_flex()
      .flex_1()
      .min_w(0)
      .min_h(0)
      .p(6)
      .items_center()
      .justify_center()
      .rounded(5)
      .bg(`${t.accent}24`)
      .border_2()
      .border_color(t.accent)
      .child(div().text_size(10.5).font_semibold().text_color(t.accent).child("新分割視窗"))
      .child(
        div()
          .max_w_full()
          .truncate()
          .text_size(11.5)
          .font_semibold()
          .text_color(t.foreground)
          .child(this.contentChoices().find((c) => c.key === this.targetKey)?.name ?? "Terminal"),
      );

    const ordered = newFirst ? [newBox, origBox] : [origBox, newBox];

    return div()
      .flex_1()
      .min_w(0)
      .h_full()
      .p(8)
      .rounded(8)
      .bg(t.background)
      .border_1()
      .border_color(t.border)
      .child(
        (isVert ? v_flex() : h_flex())
          .size_full()
          .gap(6)
          .children(ordered),
      );
  }

  render() {
    const t = theme();
    const { list } = this.activeTabPanes();
    const target = this.resolveTargetPane(list);
    const choices = this.contentChoices();

    return v_flex()
      .id("split-picker")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.onKeyDown(e, cx))
      .size_full()
      .min_h(0)
      .p(14)
      .gap(12)
      .bg(t.popover)
      .text_color(t.foreground)
      .child(
        h_flex()
          .items_center()
          .justify_between()
          .child(
            v_flex()
              .gap(2)
              .child(div().text_size(14.5).font_semibold().text_color(t.foreground).child("視覺化分割視窗 (Split Panel)"))
              .child(div().text_size(11).text_color(t.dim).child("點選目標視窗與方向（或按方向鍵 / WASD / HJKL），Esc 取消")),
          )
          .child(
            div()
              .id("sp-close")
              .px(7)
              .py(3)
              .rounded(5)
              .text_size(11.5)
              .text_color(t.dim)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click(() => this.closeSelf())
              .child("Esc"),
          ),
      )
      .when(!target, (el) =>
        el.child(div().p(20).text_size(13).text_color(t.dim).child("目前沒有可分割的視窗")),
      )
      .when(Boolean(target), (el) =>
        el
          .child(
            v_flex()
              .gap(5)
              .child(
                h_flex()
                  .items_center()
                  .justify_between()
                  .child(div().text_size(11.5).font_semibold().text_color(t.muted).child(`1. 選擇要分割的目標視窗（共 ${list.length} 個）`))
                  .when(list.length > 1, (e) =>
                    e.child(div().text_size(10.5).text_color(t.dim).child("Tab 可切換目標")),
                  ),
              )
              .child(
                h_flex()
                  .id("sp-targets")
                  .w_full()
                  .gap(6)
                  .overflow_x_scrollbar()
                  .children(
                    list.map((p, idx) => {
                      const active = p.pane === target.pane;
                      return h_flex()
                        .id(`sp-target-${p.pane}`)
                        .px(9)
                        .py(6)
                        .gap(6)
                        .flex_none()
                        .max_w(190)
                        .items_center()
                        .rounded(6)
                        .border_2()
                        .border_color(active ? t.accent : t.border)
                        .bg(active ? t.selected : t.surface)
                        .cursor_pointer()
                        .hover((s) => s.bg(t.hover))
                        .on_click((_e, cx) => {
                          this.selectedPane = p.pane;
                          cx.notify();
                        })
                        .when(Boolean(p.program?.icon), (e) => e.child(renderIcon(p.program, 13, active ? t.accent : t.muted)))
                        .child(
                          div()
                            .truncate()
                            .text_size(12)
                            .font_medium()
                            .text_color(active ? t.foreground : t.muted)
                            .child(`${idx + 1}. ${paneLabel(p)}`),
                        );
                    }),
                  ),
              ),
          )
          .child(
            v_flex()
              .flex_1()
              .min_h(0)
              .gap(6)
              .child(div().text_size(11.5).font_semibold().text_color(t.muted).child("2. 點選分割方位（滑鼠移上即時預覽結果）"))
              .child(
                v_flex()
                  .flex_1()
                  .min_h(0)
                  .gap(8)
                  .child(this.zoneButton(t, "up", true))
                  .child(
                    h_flex()
                      .flex_1()
                      .min_h(0)
                      .gap(8)
                      .child(this.zoneButton(t, "left", false))
                      .child(this.renderPreviewCenter(t, target))
                      .child(this.zoneButton(t, "right", false)),
                  )
                  .child(this.zoneButton(t, "down", true)),
              ),
          )
          .child(
            v_flex()
              .gap(6)
              .child(div().text_size(11.5).font_semibold().text_color(t.muted).child("3. 新分割視窗要開啟的內容"))
              .child(
                h_flex()
                  .id("sp-contents")
                  .w_full()
                  .flex_wrap()
                  .gap(6)
                  .children(
                    choices.map((c) => {
                      const active = c.key === this.targetKey;
                      return h_flex()
                        .id(`sp-content-${c.key}`)
                        .px(8)
                        .py(5)
                        .gap(5)
                        .flex_none()
                        .items_center()
                        .rounded(6)
                        .border_1()
                        .border_color(active ? t.accent : t.border)
                        .bg(active ? t.selected : t.surface)
                        .cursor_pointer()
                        .hover((s) => s.bg(t.hover))
                        .on_click((_e, cx) => {
                          this.targetKey = c.key;
                          cx.notify();
                        })
                        .child(renderIcon(c, 13, active ? t.accent : t.muted))
                        .child(
                          div()
                            .text_size(11.5)
                            .text_color(active ? t.foreground : t.muted)
                            .child(c.name),
                        );
                    }),
                  ),
              ),
          ),
      );
  }
}
