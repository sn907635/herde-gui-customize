import { div, image } from "gpui-kit";

const SPRITES = {
  working: "mods/nintendo-8bit/icons/mario-run.svg",
  blocked: "mods/nintendo-8bit/icons/mario-question.svg",
  done: "mods/nintendo-8bit/icons/mario-1up.svg",
  idle: "mods/nintendo-8bit/icons/mario-idle.svg",
};

/**
 * Renders an animated Mario-like pixel sprite representing an agent status.
 * Uses native GPUI `.loop()` motion on fixed stage containers so animations run
 * smoothly at ~30 fps without JS timers or layout shifts.
 */
export function marioStatus(status, size = 18) {
  const iconPath = SPRITES[status] ?? SPRITES.idle;
  const box = size + 4;
  const img = image(iconPath).size(size).flex_none();

  if (status === "working") {
    return div()
      .w(box)
      .h(box)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .child(
        div()
          .relative()
          .loop("left", { from: -1.5, to: 1.5, period: 760, easing: "ease-in-out" })
          .child(
            div()
              .relative()
              .loop("top", { from: 1.5, to: -3.5, period: 380, easing: "ease-out" })
              .child(img),
          ),
      );
  }

  if (status === "blocked") {
    return div()
      .w(box)
      .h(box)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .child(
        div()
          .relative()
          .loop("top", { from: 1.5, to: -3.5, period: 440, easing: "ease-out" })
          .child(
            div()
              .loop("opacity", { from: 0.72, to: 1, period: 440, easing: "ease-in-out" })
              .child(img),
          ),
      );
  }

  if (status === "done") {
    return div()
      .w(box)
      .h(box)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .child(
        div()
          .relative()
          .loop("top", { from: 1.5, to: -2.5, period: 620, easing: "ease-in-out" })
          .child(img),
      );
  }

  return div()
    .w(box)
    .h(box)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .child(
      div()
        .relative()
        .loop("top", { from: 0, to: 1.5, period: 1600, easing: "ease-in-out" })
        .child(img),
    );
}
