// Windows 95 - Windows 11 Theme Switcher menu (plus built-in Herdr themes).

import { View, div } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { appHome, checking, closeOverlay, props, readTextFile, run, settings, theme, themes, writeTextFile } from "herdr";

const WIN_CATALOG = [
  { id: "win95", era: "1995", title: "Windows 95", desc: "經典標準灰 + 桌面青 + 深藍標題" },
  { id: "win98-se", era: "1998", title: "Windows 98 SE", desc: "經典灰 + 漸層天藍標題" },
  { id: "win2000", era: "2000", title: "Windows 2000", desc: "商務暖灰 + 深藏青" },
  { id: "winxp", era: "2001", title: "Windows XP (Luna)", desc: "月神藍 + 橄欖綠 + 暖米白" },
  { id: "win7", era: "2009", title: "Windows 7 (Aero)", desc: "冰藍玻璃 + 澄澈天藍" },
  { id: "win8", era: "2012", title: "Windows 8 (Metro)", desc: "暗色扁平磁磚 + 青藍點綴" },
  { id: "win10", era: "2015", title: "Windows 10 (Fluent)", desc: "深灰 Fluent + 微軟藍" },
  { id: "win11", era: "2021", title: "Windows 11 (Mica Dark)", desc: "雲母深灰 + 霓虹天藍" },
  { id: "win11-light", era: "2021", title: "Windows 11 (Mica Light)", desc: "雲母柔白 + 湛藍強調" },
];

export default class WinThemes extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.cursor = 0;

    if (checking()) return;
    this.handle.focus();
    cx.timer.after(60, () => this.handle.focus());
  }

  allItems() {
    const available = new Map(themes().map((item) => [item.name, item]));
    const winItems = WIN_CATALOG.filter((w) => available.has(w.id)).map((w) => ({
      ...w,
      group: "windows",
      info: available.get(w.id),
    }));

    const winIds = new Set(WIN_CATALOG.map((w) => w.id));
    const otherItems = themes()
      .filter((item) => !winIds.has(item.name))
      .map((item) => ({
        id: item.name,
        era: item.light ? "LIGHT" : "DARK",
        title: item.name,
        desc: item.light ? "淺色主題" : "深色主題",
        group: "other",
        info: item,
      }));

    return { winItems, otherItems, flat: [...winItems, ...otherItems] };
  }

  setAppearance(value, cx, closeAfter = false) {
    cx.spawn(async (cx) => {
      const file = `${appHome()}/settings.json`;
      for (let i = 0; i < 3; i++) {
        const raw = await readTextFile(file);
        let parsed = {};
        try {
          parsed = raw === null ? {} : JSON.parse(raw);
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
        } catch {
          return;
        }
        if (value === null) delete parsed.appearance;
        else parsed.appearance = value;
        try {
          await writeTextFile(file, JSON.stringify(parsed, null, 2) + "\n", raw);
          cx.notify();
          break;
        } catch {
          // Retry on stale snapshot.
        }
      }
      if (closeAfter) this.closeSelf();
    });
  }

  applyTheme(item, cx, closeAfter = false) {
    run("app.theme", { name: item.id });
    const wantLight = Boolean(item.info?.light);
    if (Boolean(settings()?.dark) === wantLight) {
      this.setAppearance(wantLight ? "light" : "dark", cx, closeAfter);
    } else if (closeAfter) {
      this.closeSelf();
    }
  }

  closeSelf() {
    const ov = props()?.overlay;
    if (ov) closeOverlay(ov);
  }

  onKeyDown(e, cx) {
    const { flat } = this.allItems();
    if (e.key === "escape") {
      this.closeSelf();
      cx.stop_propagation();
      return;
    }
    if (!flat.length) return;
    if (e.key === "down" || e.key === "j") {
      this.cursor = (this.cursor + 1) % flat.length;
      this.scroll.scroll_to_item(this.cursor);
      cx.notify();
      cx.stop_propagation();
    } else if (e.key === "up" || e.key === "k") {
      this.cursor = (this.cursor - 1 + flat.length) % flat.length;
      this.scroll.scroll_to_item(this.cursor);
      cx.notify();
      cx.stop_propagation();
    } else if (e.key === "enter") {
      const pick = flat[this.cursor];
      if (pick) this.applyTheme(pick, cx, true);
      cx.stop_propagation();
    }
  }

  swatch(color, border) {
    return div().size(12).rounded(3).border_1().border_color(border).bg(color);
  }

  renderRow(t, item, idx, currentName) {
    const colors = item.info?.colors ?? {};
    const active = item.id === currentName;
    const focused = idx === this.cursor;

    return h_flex()
      .id(`wt-item-${item.id}`)
      .px(10)
      .py(8)
      .gap(10)
      .items_center()
      .rounded(7)
      .border_2()
      .border_color(active ? t.accent : focused ? t.input : t.border)
      .bg(active ? t.selected : focused ? t.hover : t.surface)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).border_color(t.accent))
      .on_click((_e, cx) => {
        this.cursor = idx;
        this.applyTheme(item, cx, false);
        cx.notify();
      })
      .child(
        div()
          .w(48)
          .py(2)
          .flex_none()
          .flex()
          .items_center()
          .justify_center()
          .rounded(4)
          .bg(colors.chrome ?? t.raised)
          .border_1()
          .border_color(colors.border ?? t.border)
          .text_size(10)
          .font_bold()
          .text_color(colors.foreground ?? t.foreground)
          .child(item.era),
      )
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(2)
          .child(
            h_flex()
              .gap(6)
              .items_center()
              .child(div().truncate().text_size(13).font_semibold().text_color(t.foreground).child(item.title))
              .when(active, (el) =>
                el.child(
                  div()
                    .px(5)
                    .py(1)
                    .rounded(4)
                    .bg(t.accent)
                    .text_size(9.5)
                    .font_bold()
                    .text_color(t.accent_foreground ?? "#ffffff")
                    .child("使用中"),
                ),
              ),
          )
          .child(div().truncate().text_size(11).text_color(t.dim).child(item.desc)),
      )
      .child(
        h_flex()
          .gap(4)
          .flex_none()
          .items_center()
          .child(this.swatch(colors.canvas ?? colors.chrome ?? t.chrome, t.border))
          .child(this.swatch(colors.background ?? t.background, t.border))
          .child(this.swatch(colors.accent ?? t.accent, t.border))
          .child(this.swatch(colors.solid ?? colors.done ?? t.solid, t.border)),
      );
  }

  render() {
    const t = theme();
    const s = settings();
    const cur = s?.theme;
    const currentName = typeof cur === "string"
      ? cur
      : (cur && typeof cur === "object" ? (s?.dark ? cur.dark : cur.light) : "") ?? "";
    const { winItems, otherItems } = this.allItems();

    return v_flex()
      .id("win-themes")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.onKeyDown(e, cx))
      .size_full()
      .min_h(0)
      .p(14)
      .gap(10)
      .bg(t.popover)
      .text_color(t.foreground)
      .child(
        h_flex()
          .items_center()
          .justify_between()
          .child(
            v_flex()
              .gap(2)
              .child(div().text_size(14.5).font_semibold().text_color(t.foreground).child("Windows 主題選單 (Win95 – Win11)"))
              .child(div().text_size(11).text_color(t.dim).child("點擊任一主題即時預覽套用；↑/↓ 選擇、Enter 套用並關閉、Esc 關閉")),
          )
          .child(
            div()
              .id("wt-close")
              .px(8)
              .py(3)
              .rounded(5)
              .border_1()
              .border_color(t.border)
              .text_size(11)
              .text_color(t.dim)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click(() => this.closeSelf())
              .child("✕"),
          ),
      )
      .child(
        v_flex()
          .id("wt-list")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .track_scroll(this.scroll)
          .gap(6)
          .child(div().px(4).pt(2).text_size(11).font_semibold().text_color(t.accent).child("Windows 歷代經典主題 (1995 – 2021)"))
          .children(winItems.map((item, idx) => this.renderRow(t, item, idx, currentName)))
          .when(otherItems.length > 0, (el) =>
            el
              .child(div().px(4).pt(8).text_size(11).font_semibold().text_color(t.muted).child("其他已安裝主題"))
              .children(otherItems.map((item, idx) => this.renderRow(t, item, winItems.length + idx, currentName))),
          ),
      );
  }
}
