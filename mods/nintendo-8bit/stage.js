import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, checking, openOverlay, run, settings, shared, spaces, theme, window as win } from "herdr";
import { BIOMES, COLS, ROWS, levelForSpace } from "./levels.js";
import { StageWorld } from "./physics.js";

const TILE_ICONS = {
  "#": "mods/nintendo-8bit/icons/tile-brick.svg",
  "?": "mods/nintendo-8bit/icons/mario-question.svg",
  P: "mods/nintendo-8bit/icons/tile-pipe.svg",
  C: "mods/nintendo-8bit/icons/coin.svg",
  G: "mods/nintendo-8bit/icons/tile-flag.svg",
  S: "mods/nintendo-8bit/icons/tile-cloud.svg",
};

const WALK_FRAMES = ["walk1", "walk2", "walk3", "walk2"];

function pickActorSprite(a, actor, cleared) {
  if (cleared) return "mods/nintendo-8bit/icons/mario-1up.svg";
  const dir = (actor.facing ?? 1) >= 0 ? "r" : "l";
  if (!actor.grounded) {
    const airPose = (actor.vy ?? 0) < 0 ? "jump" : "fall";
    return `mods/nintendo-8bit/icons/mario-${airPose}-${dir}.svg`;
  }
  if (Math.abs(actor.vx ?? 0) > 0.05) {
    const idx = Math.floor(actor.animPhase ?? 0) % WALK_FRAMES.length;
    return `mods/nintendo-8bit/icons/mario-${WALK_FRAMES[idx]}-${dir}.svg`;
  }
  if (a.status === "blocked") return "mods/nintendo-8bit/icons/mario-question.svg";
  if (a.status === "done") return "mods/nintendo-8bit/icons/mario-1up.svg";
  return `mods/nintendo-8bit/icons/mario-idle-${dir}.svg`;
}

export default class Stage {
  init(_p, cx) {
    this.width = 920;
    this.paused = false;
    this.world = new StageWorld();

    const space = spaces().find((s) => s.active);
    const lv = levelForSpace(space);
    this.world.syncActors(this.currentRunners(space));
    this.lastGrid = lv.grid;

    if (checking()) return;

    cx.timer.every(85, (cx) => {
      if (this.paused) return;
      const w = win();
      if (w && (w.visible === false || w.active === false)) return;
      const activeSpace = spaces().find((s) => s.active);
      const level = levelForSpace(activeSpace);
      this.lastGrid = level.grid;
      const runners = this.currentRunners(activeSpace);
      if (runners.length === 0) return;
      this.world.step(runners, level.grid, 0.085, Date.now());
      cx.notify();
    });
  }

  currentRunners(space) {
    const all = agents();
    const mine = space ? all.filter((a) => a.space === space.id) : [];
    return mine.length > 0 ? mine : all;
  }

  renderActor(t, a, actor, tileW, now) {
    const cleared = Boolean(actor.clearUntil && now < actor.clearUntil);
    const sprite = pickActorSprite(a, actor, cleared);
    const label = a.pane_name || a.program?.name || a.app || "Agent";
    const px = Math.round(actor.x * tileW);
    const py = Math.round(actor.y * 16) - 2;

    let badge = null;
    let badgeBg = t.surface;
    let badgeColor = t.muted;
    if (cleared) {
      badge = "過關+1UP";
      badgeBg = t.done;
      badgeColor = "#0b0b12";
    } else if (a.status === "working") {
      badge = "RUN";
      badgeBg = t.background;
      badgeColor = t.working;
    } else if (a.status === "blocked") {
      badge = "ASK!";
      badgeBg = t.blocked;
      badgeColor = "#ffffff";
    } else if (a.status === "done") {
      badge = "1UP";
      badgeBg = t.background;
      badgeColor = t.done;
    }

    return div()
      .id(`stage-x-${a.address}`)
      .absolute()
      .left(px)
      .top(0)
      .transition("left", { duration: 82, easing: "linear" })
      .child(
        div()
          .id(`stage-y-${a.address}`)
          .relative()
          .top(py)
          .transition("top", { duration: 82, easing: "linear" })
          .cursor_pointer()
          .on_click(() => run("agent.focus", { terminal: a.address }))
          .child(
            div()
              .relative()
              .w(18)
              .h(18)
              .child(image(sprite).size(18).flex_none())
              .child(
                h_flex()
                  .absolute()
                  .top(actor.y < 0.9 ? 19 : -15)
                  .left(Math.max(-px + 2, Math.min(this.width - px - 76, -28)))
                  .w(74)
                  .justify_center()
                  .child(
                    h_flex()
                      .px(4)
                      .py(1)
                      .gap(3)
                      .items_center()
                      .bg(a.focused ? t.selected : `${t.background}e0`)
                      .border_1()
                      .border_color(a.focused ? t.accent : t.border)
                      .child(
                        div()
                          .max_w(52)
                          .truncate()
                          .text_size(9)
                          .font_bold()
                          .text_color(a.focused ? t.accent : t.foreground)
                          .child(label),
                      )
                      .when(Boolean(badge), (el) =>
                        el.child(
                          div()
                            .px(2)
                            .bg(badgeBg)
                            .text_size(8)
                            .font_bold()
                            .text_color(badgeColor)
                            .child(badge),
                        ),
                      ),
                  ),
              ),
          ),
      );
  }

  render() {
    shared("nintendo8bit.levels.rev");
    const t = theme();
    const space = spaces().find((s) => s.active);
    const lv = levelForSpace(space);
    const biome = BIOMES[lv.biome] ?? BIOMES.overworld;
    const runners = this.currentRunners(space);
    this.world.syncActors(runners);

    const tileW = Math.max(20, this.width / COLS);
    const now = Date.now();

    const gridRows = [];
    for (let r = 0; r < ROWS; r++) {
      const cells = [];
      for (let c = 0; c < COLS; c++) {
        const ch = lv.grid[r][c];
        const key = `${r},${c}`;
        const hiddenCoin = ch === "C" && this.world.collectedCoins.has(key);
        const bumped = this.world.bumpedBlocks.has(key);
        const icon = hiddenCoin ? null : TILE_ICONS[ch];
        cells.push(
          div()
            .flex_1()
            .h(16)
            .flex()
            .items_center()
            .justify_center()
            .when(Boolean(icon), (el) =>
              el.child(
                div()
                  .relative()
                  .top(bumped ? -3 : 0)
                  .child(image(icon).size(16).flex_none()),
              ),
            ),
        );
      }
      gridRows.push(h_flex().w_full().h(16).children(cells));
    }

    return div()
      .id("nes-stage-root")
      .relative()
      .size_full()
      .overflow_hidden()
      .bg(biome.sky)
      .border_b(2)
      .border_color(t.border)
      .on_size_change((sz, cx) => {
        const zoom = Number(settings().zoom) || 1;
        const w = Math.round(sz.width / zoom);
        if (w > 100 && Math.abs(w - this.width) > 6) {
          this.width = w;
          cx.notify();
        }
      })
      .child(
        v_flex()
          .size_full()
          .children(gridRows)
          .child(div().w_full().h(3).bg(biome.floorTop))
          .child(div().w_full().flex_1().bg(biome.floor)),
      )
      .children(
        runners.map((a) => {
          const actor = this.world.actors.get(a.address);
          return actor ? this.renderActor(t, a, actor, tileW, now) : div();
        }),
      )
      .children(
        this.world.popups
          .filter((p) => now < p.untilMs)
          .map((p) =>
            div()
              .absolute()
              .left(Math.round(p.x * tileW))
              .top(Math.round(p.y * 16))
              .px(4)
              .py(1)
              .bg(`${t.background}e8`)
              .border_1()
              .border_color(p.color)
              .text_size(10)
              .font_bold()
              .text_color(p.color)
              .child(p.text),
          ),
      )
      .child(
        // Top-left level badge + Coins + Pause + Edit Level
        h_flex()
          .absolute()
          .top(4)
          .left(8)
          .gap(5)
          .items_center()
          .child(
            div()
              .px(6)
              .py(2)
              .bg(`${t.background}d8`)
              .border_1()
              .border_color(biome.accent)
              .text_size(10)
              .font_bold()
              .text_color(biome.accent)
              .child(lv.name),
          )
          .child(
            h_flex()
              .px(5)
              .py(2)
              .gap(4)
              .items_center()
              .bg(`${t.background}d8`)
              .border_1()
              .border_color(t.border)
              .child(image("mods/nintendo-8bit/icons/coin.svg").size(10).flex_none())
              .child(div().text_size(10).font_bold().text_color(t.accent).child(`x${String(this.world.coins).padStart(2, "0")}`)),
          )
          .child(
            h_flex()
              .px(5)
              .py(2)
              .gap(4)
              .items_center()
              .bg(`${t.background}d8`)
              .border_1()
              .border_color(this.world.oneUps > 0 ? t.done : t.border)
              .child(image("mods/nintendo-8bit/icons/mario-1up.svg").size(10).flex_none())
              .child(div().text_size(10).font_bold().text_color(t.done).child(`1UP x${String(this.world.oneUps).padStart(2, "0")}`)),
          )
          .child(
            div()
              .id("nes-stage-pause")
              .px(6)
              .py(2)
              .bg(t.surface)
              .border_1()
              .border_color(this.paused ? t.working : t.border)
              .text_size(10)
              .font_bold()
              .text_color(this.paused ? t.working : t.foreground)
              .cursor_pointer()
              .hover((s) => s.border_color(t.accent).bg(t.hover))
              .on_click((_e, cx) => {
                this.paused = !this.paused;
                cx.notify();
              })
              .child(this.paused ? "PLAY" : "PAUSE"),
          )
          .child(
            div()
              .id("nes-edit-level")
              .px(6)
              .py(2)
              .bg(t.surface)
              .border_1()
              .border_color(t.border)
              .text_size(10)
              .font_bold()
              .text_color(t.foreground)
              .cursor_pointer()
              .hover((s) => s.border_color(t.accent).bg(t.hover))
              .on_click(() =>
                openOverlay({
                  mod: "nintendo-8bit",
                  kind: "dialog",
                  width: 660,
                  height: 490,
                  props: { role: "level_editor", spaceId: space?.id ?? null },
                }),
              )
              .child("EDIT LV"),
          ),
      );
  }
}
