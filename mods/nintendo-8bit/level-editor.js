import { div, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { checking, closeOverlay, props, setShared, spaces, theme } from "herdr";
import {
  BIOMES,
  COLS,
  PRESETS,
  ROWS,
  TILES,
  loadLevelsState,
  saveLevelsState,
  setCell,
} from "./levels.js";

const TILE_ICONS = {
  "#": "mods/nintendo-8bit/icons/tile-brick.svg",
  "?": "mods/nintendo-8bit/icons/mario-question.svg",
  P: "mods/nintendo-8bit/icons/tile-pipe.svg",
  C: "mods/nintendo-8bit/icons/coin.svg",
  G: "mods/nintendo-8bit/icons/tile-flag.svg",
  S: "mods/nintendo-8bit/icons/tile-cloud.svg",
};

export default class LevelEditor {
  init(_p, cx) {
    this.handle = cx.focus_handle();
    const activeSpace = spaces().find((s) => s.active);
    this.spaceId = props()?.spaceId ?? activeSpace?.id ?? null;

    const st = loadLevelsState();
    const hasCustom = Boolean(this.spaceId && st.bySpace[this.spaceId]);
    this.scope = hasCustom ? "space" : "default";
    const initial = hasCustom ? st.bySpace[this.spaceId] : st.defaultLevel;

    this.name = initial?.name || activeSpace?.name || "1-1 STAGE";
    this.biome = BIOMES[initial?.biome] ? initial.biome : "overworld";
    this.grid = (initial?.grid ?? PRESETS.overworld.grid).slice(0, ROWS);
    this.brush = "#";

    this.nameInput = InputState.new({ placeholder: "關卡名稱…", value: this.name });
    this.nameInput.on("change", (_e, cx) => {
      this.name = this.nameInput.value();
      cx.notify();
    });

    if (!checking()) {
      cx.timer.after(60, () => this.handle.focus());
    }
  }

  switchScope(nextScope, cx) {
    if (nextScope === this.scope) return;
    this.scope = nextScope;
    const st = loadLevelsState();
    const src = nextScope === "space" && this.spaceId
      ? (st.bySpace[this.spaceId] ?? st.defaultLevel)
      : st.defaultLevel;
    this.name = src?.name || "1-1 STAGE";
    this.nameInput.set_value(this.name);
    this.biome = BIOMES[src?.biome] ? src.biome : "overworld";
    this.grid = (src?.grid ?? PRESETS.overworld.grid).slice(0, ROWS);
    cx.notify();
  }

  applyPreset(key, cx) {
    if (key === "clear") {
      this.grid = Array(ROWS).fill(".".repeat(COLS));
    } else {
      const p = PRESETS[key];
      if (!p) return;
      this.name = p.name;
      this.nameInput.set_value(this.name);
      this.biome = p.biome;
      this.grid = [...p.grid];
    }
    cx.notify();
  }

  saveAndClose() {
    const st = loadLevelsState();
    const levelObj = {
      name: this.name.trim() || "1-1 STAGE",
      biome: this.biome,
      grid: this.grid,
    };
    if (this.scope === "space" && this.spaceId) {
      st.bySpace[this.spaceId] = levelObj;
    } else {
      st.defaultLevel = levelObj;
    }
    saveLevelsState(st);
    setShared("nintendo8bit.levels.rev", Date.now());
    const ov = props()?.overlay;
    if (ov) closeOverlay(ov);
  }

  resetSpaceCustom(cx) {
    if (!this.spaceId) return;
    const st = loadLevelsState();
    delete st.bySpace[this.spaceId];
    saveLevelsState(st);
    setShared("nintendo8bit.levels.rev", Date.now());
    this.scope = "default";
    this.name = st.defaultLevel.name;
    this.nameInput.set_value(this.name);
    this.biome = st.defaultLevel.biome;
    this.grid = [...st.defaultLevel.grid];
    cx.notify();
  }

  chip(t, id, label, active, onClick) {
    return div()
      .id(id)
      .px(8)
      .py(4)
      .border_2()
      .border_color(active ? t.accent : t.border)
      .bg(active ? t.selected : t.surface)
      .text_size(11)
      .font_bold()
      .text_color(active ? t.accent : t.foreground)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).border_color(t.accent))
      .on_click(onClick)
      .child(label);
  }

  render() {
    const t = theme();
    const space = spaces().find((s) => s.id === this.spaceId);
    const biome = BIOMES[this.biome] ?? BIOMES.overworld;

    return v_flex()
      .id("nes-level-editor")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          const ov = props()?.overlay;
          if (ov) closeOverlay(ov);
          cx.stop_propagation();
        }
      })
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
          .child(div().text_size(14).font_bold().text_color(t.accent).child("★ MARIO 關卡設計器 (LEVEL EDITOR)"))
          .child(
            div()
              .id("lv-esc")
              .px(7)
              .py(3)
              .border_1()
              .border_color(t.border)
              .text_size(11)
              .text_color(t.dim)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .on_click(() => {
                const ov = props()?.overlay;
                if (ov) closeOverlay(ov);
              })
              .child("ESC"),
          ),
      )
      .child(
        // Scope & Name
        h_flex()
          .gap(8)
          .items_center()
          .when(Boolean(space), (el) =>
            el
              .child(this.chip(t, "lv-scope-sp", `此空間 (${space.name})`, this.scope === "space", (_e, cx) => this.switchScope("space", cx)))
              .child(this.chip(t, "lv-scope-def", "全域預設", this.scope === "default", (_e, cx) => this.switchScope("default", cx))),
          )
          .child(
            Input.new(this.nameInput)
              .flex_1()
              .min_w(0)
              .h(28)
              .px(8)
              .border_1()
              .border_color(t.input)
              .bg(t.background)
              .text_size(12)
              .text_color(t.foreground),
          ),
      )
      .child(
        // Biome + Presets
        h_flex()
          .gap(6)
          .flex_wrap()
          .items_center()
          .child(div().text_size(11).text_color(t.dim).child("主題："))
          .children(
            Object.entries(BIOMES).map(([k, b]) =>
              this.chip(t, `lv-biome-${k}`, b.name, this.biome === k, (_e, cx) => {
                this.biome = k;
                cx.notify();
              }),
            ),
          )
          .child(div().pl(6).text_size(11).text_color(t.dim).child("樣板："))
          .child(this.chip(t, "lv-pre-ow", "草原", false, (_e, cx) => this.applyPreset("overworld", cx)))
          .child(this.chip(t, "lv-pre-ug", "地下", false, (_e, cx) => this.applyPreset("underground", cx)))
          .child(this.chip(t, "lv-pre-cs", "城堡", false, (_e, cx) => this.applyPreset("castle", cx)))
          .child(this.chip(t, "lv-pre-cl", "清空", false, (_e, cx) => this.applyPreset("clear", cx))),
      )
      .child(
        // Tile Brush Palette
        h_flex()
          .gap(6)
          .items_center()
          .child(div().text_size(11).text_color(t.dim).child("畫筆："))
          .children(
            TILES.map((tile) => {
              const active = this.brush === tile.ch;
              return h_flex()
                .id(`lv-brush-${tile.ch}`)
                .px(8)
                .py(4)
                .gap(5)
                .items_center()
                .border_2()
                .border_color(active ? t.accent : t.border)
                .bg(active ? t.selected : t.surface)
                .cursor_pointer()
                .hover((s) => s.bg(t.hover))
                .on_click((_e, cx) => {
                  this.brush = tile.ch;
                  cx.notify();
                })
                .when(Boolean(tile.icon), (el) => el.child(image(tile.icon).size(14).flex_none()))
                .child(div().text_size(11).font_bold().text_color(active ? t.accent : t.foreground).child(tile.name));
            }),
          ),
      )
      .child(
        // Interactive 20x4 Grid Canvas
        v_flex()
          .flex_1()
          .min_h(0)
          .justify_center()
          .p(8)
          .border_2()
          .border_color(t.border)
          .bg(biome.sky)
          .children(
            Array.from({ length: ROWS }, (_, r) =>
              h_flex()
                .w_full()
                .h(34)
                .children(
                  Array.from({ length: COLS }, (__, c) => {
                    const ch = this.grid[r]?.[c] ?? ".";
                    const icon = TILE_ICONS[ch];
                    return div()
                      .id(`lv-cell-${r}-${c}`)
                      .flex_1()
                      .h_full()
                      .flex()
                      .items_center()
                      .justify_center()
                      .border_1()
                      .border_color("#ffffff18")
                      .cursor_pointer()
                      .hover((s) => s.bg("#ffffff22").border_color(t.accent))
                      .on_click((_e, cx) => {
                        const nextCh = ch === this.brush ? "." : this.brush;
                        this.grid = setCell(this.grid, r, c, nextCh);
                        cx.notify();
                      })
                      .when(Boolean(icon), (el) => el.child(image(icon).size(22).flex_none()));
                  }),
                ),
            ),
          )
          .child(div().w_full().h(5).bg(biome.floorTop))
          .child(div().w_full().h(14).bg(biome.floor)),
      )
      .child(
        h_flex()
          .justify_between()
          .items_center()
          .child(
            div()
              .text_size(11)
              .text_color(t.dim)
              .child("點擊格子放置或清除方塊；Agent 會依狀態自動在關卡內奔跑、跳躍、待機或停在終點旗旁"),
          )
          .child(
            h_flex()
              .gap(8)
              .when(Boolean(this.spaceId && loadLevelsState().bySpace[this.spaceId]), (el) =>
                el.child(this.chip(t, "lv-reset-sp", "改回全域", false, (_e, cx) => this.resetSpaceCustom(cx))),
              )
              .child(
                div()
                  .id("lv-save")
                  .px(12)
                  .py(5)
                  .border_2()
                  .border_color(t.accent)
                  .bg(t.solid)
                  .text_size(12)
                  .font_bold()
                  .text_color("#ffffff")
                  .cursor_pointer()
                  .hover((s) => s.opacity(0.9))
                  .on_click(() => this.saveAndClose())
                  .child("儲存關卡"),
              ),
          ),
      );
  }
}
