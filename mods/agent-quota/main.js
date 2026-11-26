// Agent Quota & Usage mod: displays usage & remaining quota for Codex, Antigravity, and Claude.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, checking, closeOverlay, exec, nextCommand, props, run, theme, window as win } from "herdr";

function fmtTokens(n) {
  const v = Number(n) || 0;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}K`;
  return String(v);
}

function fmtReset(epochSec) {
  if (!epochSec) return "";
  const now = Date.now() / 1000;
  const diff = Math.max(0, Math.round(epochSec - now));
  const d = new Date(epochSec * 1000);
  const hhmm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (diff === 0) return "已屆重置時間";
  const days = Math.floor(diff / 86400);
  const hours = Math.floor((diff % 86400) / 3600);
  const mins = Math.floor((diff % 3600) / 60);
  const span = days > 0 ? `${days}d ${hours}h` : hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
  return days > 0
    ? `${d.getMonth() + 1}/${d.getDate()} ${hhmm} 重置（剩 ${span}）`
    : `${hhmm} 重置（剩 ${span}）`;
}

function fmtTime(epochSec) {
  if (!epochSec) return "";
  const d = new Date(epochSec * 1000);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
}

export default class AgentQuota extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.data = null;
    this.models = [];
    this.showModels = false;
    this.loading = false;
    this.error = null;

    if (checking()) return;

    cx.spawn(async (cx) => {
      for (;;) {
        const cmd = await nextCommand();
        if (cmd === "focus") {
          this.handle.focus();
          cx.notify();
        }
      }
    });

    this.refresh(cx, true);
    cx.timer.every(60000, (cx) => {
      if (win()?.visible === false) return;
      this.refresh(cx, false);
    });
  }

  refresh(cx, withModels = false) {
    if (this.loading) return;
    this.loading = true;
    this.error = null;
    cx.notify();

    const script = `${appHome()}/mods/agent-quota/collect_quota.py`;
    const args = withModels || this.models.length === 0 ? [script, "--models"] : [script];
    cx.spawn(async (cx) => {
      try {
        const res = await exec("python", args, { timeout: 20000 });
        if (res.code !== 0) throw new Error(res.stderr?.trim() || "讀取失敗");
        const parsed = JSON.parse(res.stdout || "{}");
        if (!parsed.ok) throw new Error(parsed.error || "資料解析失敗");
        this.data = parsed;
        if (parsed.antigravity?.models?.length) {
          this.models = parsed.antigravity.models;
        }
      } catch (err) {
        this.error = String(err?.message ?? err);
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  closeSelf() {
    const p = props();
    if (p?.overlay) closeOverlay(p.overlay);
    else if (p?.pane) run("pane.close", { pane: p.pane });
  }

  btn(t, id, label, onClick, active = false) {
    return h_flex()
      .id(id)
      .h(26)
      .px(8)
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(6)
      .border_1()
      .border_color(active ? t.accent : t.border)
      .bg(active ? t.selected : t.raised)
      .text_size(11.5)
      .font_medium()
      .text_color(active ? t.foreground : t.muted)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(onClick)
      .child(label);
  }

  badge(text, color, bg = null) {
    return div()
      .px(6)
      .py(2)
      .rounded(4)
      .bg(bg ?? `${color}22`)
      .border_1()
      .border_color(color)
      .text_size(10.5)
      .font_semibold()
      .text_color(color)
      .child(text);
  }

  quotaBar(t, label, winData) {
    if (!winData) return null;
    const rem = winData.remainingPercent;
    const used = winData.usedPercent;
    const barColor = rem <= 15 ? t.blocked : rem <= 35 ? t.working : t.done;
    return v_flex()
      .gap(4)
      .child(
        h_flex()
          .items_center()
          .justify_between()
          .text_size(12)
          .child(div().font_medium().text_color(t.foreground).child(label))
          .child(
            h_flex()
              .gap(8)
              .items_center()
              .child(div().text_size(11).text_color(t.dim).child(`已用 ${used}%`))
              .child(div().font_semibold().text_color(barColor).child(`剩餘 ${rem}%`)),
          ),
      )
      .child(
        div()
          .w_full()
          .h(8)
          .rounded(4)
          .bg(t.background)
          .border_1()
          .border_color(t.border)
          .overflow_hidden()
          .child(div().h_full().w(`${Math.max(0, Math.min(100, rem))}%`).bg(barColor)),
      )
      .when(Boolean(winData.resetsAt), (el) =>
        el.child(
          div()
            .text_size(11)
            .text_color(t.dim)
            .child(winData.expired ? "時間窗已過，待下次互動後更新" : fmtReset(winData.resetsAt)),
        ),
      );
  }

  statPill(t, label, value, color = null) {
    return v_flex()
      .flex_1()
      .min_w(0)
      .p(8)
      .gap(2)
      .rounded(6)
      .bg(t.background)
      .border_1()
      .border_color(t.border)
      .child(div().text_size(10.5).text_color(t.dim).child(label))
      .child(div().truncate().text_size(13).font_semibold().text_color(color ?? t.foreground).child(value));
  }

  renderCodex(t, c) {
    const statusBadge = c?.installed
      ? this.badge(c.planType ? `Plan: ${String(c.planType).toUpperCase()}` : "已安裝", t.done)
      : this.badge("未安裝", t.dim);

    return v_flex()
      .p(12)
      .gap(10)
      .rounded(8)
      .bg(t.surface)
      .border_1()
      .border_color(t.border)
      .child(
        h_flex()
          .items_center()
          .justify_between()
          .child(
            h_flex()
              .gap(8)
              .items_center()
              .child(image("icons/codex.svg").size(18).flex_none())
              .child(div().text_size(14).font_semibold().text_color(t.foreground).child("Codex CLI")),
          )
          .child(statusBadge),
      )
      .when(!c?.hasData, (el) =>
        el.child(div().text_size(12).text_color(t.dim).child("尚無本機 Codex Session 額度紀錄")),
      )
      .when(Boolean(c?.hasData), (el) =>
        el
          .when(Boolean(c.primary), (e) => e.child(this.quotaBar(t, "5 小時視窗額度", c.primary)))
          .when(Boolean(c.secondary), (e) => e.child(this.quotaBar(t, "7 天每週額度", c.secondary)))
          .child(
            h_flex()
              .gap(8)
              .child(this.statPill(t, `今日 (${c.today?.sessions ?? 0} 次)`, fmtTokens(c.today?.total ?? 0)))
              .child(this.statPill(t, `近 7 日 (${c.week?.sessions ?? 0} 次)`, fmtTokens(c.week?.total ?? 0)))
              .child(
                this.statPill(
                  t,
                  "最新會話 Output",
                  fmtTokens(c.latestSession?.output ?? 0),
                  t.accent,
                ),
              ),
          )
          .when(Boolean(c.latestSession), (e) =>
            e.child(
              div()
                .text_size(11)
                .text_color(t.dim)
                .child(
                  `最新會話明細：Input ${fmtTokens(c.latestSession.input)}（快取 ${fmtTokens(c.latestSession.cached)}）· Reasoning ${fmtTokens(c.latestSession.reasoning)}`,
                ),
            ),
          )
          .when(Boolean(c.source), (e) =>
            e.child(div().text_size(10.5).text_color(t.dim).child(`來源：${c.source}`)),
          ),
      );
  }

  renderAntigravity(t, a) {
    const statusBadge = a?.installed
      ? this.badge("已安裝 (agy)", t.done)
      : this.badge("未安裝", t.dim);
    const groups = a?.groups ?? [];

    return v_flex()
      .p(12)
      .gap(10)
      .rounded(8)
      .bg(t.surface)
      .border_1()
      .border_color(t.border)
      .child(
        h_flex()
          .items_center()
          .justify_between()
          .child(
            h_flex()
              .gap(8)
              .items_center()
              .child(image("icons/antigravity.svg").size(18).flex_none())
              .child(div().text_size(14).font_semibold().text_color(t.foreground).child("Antigravity (agy)")),
          )
          .child(statusBadge),
      )
      .when(groups.length > 0, (el) =>
        el.children(
          groups.map((grp) =>
            v_flex()
              .p(10)
              .gap(8)
              .rounded(6)
              .bg(t.background)
              .border_1()
              .border_color(t.border)
              .child(div().text_size(12.5).font_semibold().text_color(t.accent).child(grp.name))
              .when(Boolean(grp.fiveHour), (g) => g.child(this.quotaBar(t, "5 小時視窗額度", grp.fiveHour)))
              .when(Boolean(grp.weekly), (g) => g.child(this.quotaBar(t, "7 天每週額度", grp.weekly))),
          ),
        ),
      )
      .when(Boolean(a?.quotaError), (el) =>
        el.child(div().text_size(11.5).text_color(t.blocked).child(`額度查詢失敗：${a.quotaError}`)),
      )
      .child(
        h_flex()
          .gap(8)
          .child(this.statPill(t, "今日對話", String(a?.todayConversations ?? 0)))
          .child(this.statPill(t, "近 7 日對話", String(a?.weekConversations ?? 0)))
          .child(this.statPill(t, "可用模型", String(this.models.length || "—"), t.accent)),
      )
      .child(
        h_flex()
          .items_center()
          .justify_between()
          .gap(8)
          .child(div().flex_1().min_w(0).text_size(10.5).text_color(t.dim).child(`來源：${a?.source ?? "agy"}`))
          .when(this.models.length > 0, (el) =>
            el.child(
              this.btn(
                t,
                "aq-toggle-models",
                this.showModels ? "收合模型" : `模型清單 (${this.models.length})`,
                (_e, cx) => {
                  this.showModels = !this.showModels;
                  cx.notify();
                },
                this.showModels,
              ),
            ),
          ),
      )
      .when(this.showModels && this.models.length > 0, (el) =>
        el.child(
          v_flex()
            .p(8)
            .gap(4)
            .rounded(6)
            .bg(t.background)
            .border_1()
            .border_color(t.border)
            .children(
              this.models.map((m) =>
                h_flex()
                  .justify_between()
                  .gap(8)
                  .text_size(11)
                  .child(div().text_color(t.foreground).child(m.name))
                  .child(div().text_color(t.dim).child(m.id)),
              ),
            ),
        ),
      );
  }

  renderClaude(t, cl) {
    const statusBadge = cl?.installed
      ? this.badge("已安裝", t.done)
      : this.badge("未安裝", t.dim);

    return v_flex()
      .p(12)
      .gap(10)
      .rounded(8)
      .bg(t.surface)
      .border_1()
      .border_color(t.border)
      .child(
        h_flex()
          .items_center()
          .justify_between()
          .child(
            h_flex()
              .gap(8)
              .items_center()
              .child(image("icons/claude.svg").size(18).flex_none())
              .child(div().text_size(14).font_semibold().text_color(t.foreground).child("Claude Code")),
          )
          .child(statusBadge),
      )
      .when(Boolean(cl?.hasData), (el) =>
        el.child(
          h_flex()
            .gap(8)
            .child(this.statPill(t, `今日 (${cl.today?.messages ?? 0} 次)`, fmtTokens(cl.today?.total ?? 0)))
            .child(this.statPill(t, `近 7 日 (${cl.week?.messages ?? 0} 次)`, fmtTokens(cl.week?.total ?? 0)))
            .child(this.statPill(t, "今日 Output", fmtTokens(cl.today?.output ?? 0), t.accent)),
        ),
      )
      .child(
        div()
          .text_size(11.5)
          .text_color(cl?.hasData ? t.working : t.dim)
          .child(cl?.note ?? "未偵測到本機 Claude Code 使用紀錄"),
      );
  }

  render() {
    const t = theme();
    const p = props();

    return v_flex()
      .id("agent-quota")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          this.closeSelf();
          cx.stop_propagation();
        } else if (e.key === "r") {
          this.refresh(cx, true);
          cx.stop_propagation();
        }
      })
      .size_full()
      .min_h(0)
      .bg(t.popover)
      .text_color(t.foreground)
      .child(
        h_flex()
          .h(40)
          .flex_none()
          .px(12)
          .gap(8)
          .items_center()
          .bg(t.chrome)
          .border_b(1)
          .border_color(t.border)
          .child(div().flex_1().text_size(13).font_semibold().text_color(t.foreground).child("AI Agent 用量與額度"))
          .when(Boolean(this.data?.collectedAt), (el) =>
            el.child(div().text_size(11).text_color(t.dim).child(`更新 ${fmtTime(this.data.collectedAt)}`)),
          )
          .child(
            this.btn(
              t,
              "aq-refresh",
              this.loading ? "更新中…" : "↻ 重新整理",
              (_e, cx) => this.refresh(cx, true),
            ),
          )
          .when(Boolean(p?.overlay || p?.pane), (el) =>
            el.child(this.btn(t, "aq-close", "✕", () => this.closeSelf())),
          ),
      )
      .child(
        v_flex()
          .id("aq-scroll")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .p(12)
          .gap(10)
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .when(this.loading && !this.data, (el) =>
            el.child(
              h_flex()
                .p(20)
                .gap(8)
                .items_center()
                .justify_center()
                .child(svg("mods/workspace-chrome/spinner.svg").size(16).text_color(t.accent).spin(900))
                .child(div().text_size(12.5).text_color(t.muted).child("正在讀取本機 Agent 用量與額度…")),
            ),
          )
          .when(Boolean(this.error), (el) =>
            el.child(div().p(10).rounded(6).bg(t.surface).border_1().border_color(t.blocked).text_size(12).text_color(t.blocked).child(this.error)),
          )
          .when(Boolean(this.data), (el) =>
            el
              .child(this.renderCodex(t, this.data.codex))
              .child(this.renderAntigravity(t, this.data.antigravity))
              .child(this.renderClaude(t, this.data.claude)),
          ),
      );
  }
}
