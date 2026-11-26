// Online Novel Reader mod: fetches novel web pages, extracts chapter text & links,
// and displays them in a native GPUI reader window or split pane.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextView } from "gpui-base";
import { appHome, checking, closeOverlay, exec, nextCommand, props, run, theme } from "herdr";

const STORAGE_BOOKMARKS = "novel_reader.bookmarks.v1";
const STORAGE_HISTORY = "novel_reader.history.v1";
const STORAGE_PREFS = "novel_reader.prefs.v1";

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage write failures.
  }
}

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildHtml(title, paragraphs) {
  const parts = [];
  if (title) parts.push(`<h2>${escapeHtml(title)}</h2>`);
  for (const p of paragraphs) {
    if (p) parts.push(`<p>${escapeHtml(p)}</p>`);
  }
  return parts.join("");
}

export default class NovelReader extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.prefs = loadJson(STORAGE_PREFS, { fontSize: 16, lastUrl: "" });
    this.bookmarks = loadJson(STORAGE_BOOKMARKS, []);
    this.history = loadJson(STORAGE_HISTORY, []);
    if (!Array.isArray(this.bookmarks)) this.bookmarks = [];
    if (!Array.isArray(this.history)) this.history = [];

    this.fontSize = Math.min(26, Math.max(12, Number(this.prefs?.fontSize) || 16));
    this.url = typeof this.prefs?.lastUrl === "string" ? this.prefs.lastUrl : "";
    this.navStack = [];
    this.viewMode = "reader"; // "reader" | "links" | "bookmarks"
    this.loading = false;
    this.error = null;
    this.page = null;
    this.requestId = 0;

    this.urlInput = InputState.new({
      placeholder: "輸入小說網址（章節或目錄頁 URL）…",
      value: this.url,
    });
    this.urlFocused = false;
    this.urlInput.on("focus", (_e, cx) => { this.urlFocused = true; cx.notify(); });
    this.urlInput.on("blur", (_e, cx) => { this.urlFocused = false; cx.notify(); });
    this.urlInput.on("submit", (_e, cx) => {
      const target = this.urlInput.value().trim();
      if (target) this.openUrl(target, cx, true);
    });

    this.filterText = "";
    this.filterInput = InputState.new({ placeholder: "篩選章節 / 連結…" });
    this.filterInput.on("change", (_e, cx) => {
      this.filterText = this.filterInput.value().trim().toLowerCase();
      cx.notify();
    });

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

    if (this.url) {
      this.openUrl(this.url, cx, false);
    } else {
      cx.timer.after(120, () => this.urlInput.focus());
    }
  }

  savePrefs() {
    saveJson(STORAGE_PREFS, { fontSize: this.fontSize, lastUrl: this.url });
  }

  isBookmarked(url) {
    return Boolean(url) && this.bookmarks.some((b) => b.url === url);
  }

  toggleBookmark(cx) {
    if (!this.url) return;
    const idx = this.bookmarks.findIndex((b) => b.url === this.url);
    if (idx >= 0) {
      this.bookmarks.splice(idx, 1);
    } else {
      this.bookmarks.unshift({
        url: this.url,
        title: this.page?.title || this.url,
        savedAt: Date.now(),
      });
      this.bookmarks = this.bookmarks.slice(0, 100);
    }
    saveJson(STORAGE_BOOKMARKS, this.bookmarks);
    cx.notify();
  }

  recordHistory(url, title) {
    if (!url) return;
    const next = [{ url, title: title || url, readAt: Date.now() }, ...this.history.filter((h) => h.url !== url)];
    this.history = next.slice(0, 30);
    saveJson(STORAGE_HISTORY, this.history);
  }

  openUrl(rawUrl, cx, pushCurrent = true) {
    let target = (rawUrl ?? "").trim();
    if (!target) return;
    if (!/^https?:\/\//i.test(target)) target = `https://${target}`;

    if (pushCurrent && this.url && this.url !== target) {
      this.navStack.push(this.url);
      if (this.navStack.length > 50) this.navStack.shift();
    }

    this.url = target;
    this.urlInput.set_value(target);
    this.urlInput.blur();
    this.handle.focus();
    this.savePrefs();

    const req = ++this.requestId;
    this.loading = true;
    this.error = null;
    this.viewMode = "reader";
    cx.notify();

    const scriptPath = `${appHome()}/mods/novel-reader/fetch_novel.py`;
    cx.spawn(async (cx) => {
      try {
        const res = await exec("python", [scriptPath, target], { timeout: 45000 });
        if (req !== this.requestId) return;
        if (res.code !== 0) {
          throw new Error(res.stderr?.trim() || "抓取腳本執行失敗");
        }
        const data = JSON.parse(res.stdout || "{}");
        if (!data.ok) {
          throw new Error(data.error || "無法載入頁面");
        }
        this.page = data;
        this.url = data.url || target;
        this.urlInput.set_value(this.url);
        this.savePrefs();
        this.recordHistory(this.url, data.title);
        if (data.isIndex) {
          this.viewMode = "links";
        }
      } catch (err) {
        if (req !== this.requestId) return;
        this.error = String(err?.message ?? err);
      } finally {
        if (req === this.requestId) {
          this.loading = false;
          cx.notify();
        }
      }
    });
  }

  goBack(cx) {
    const prev = this.navStack.pop();
    if (prev) this.openUrl(prev, cx, false);
  }

  adjustFont(delta, cx) {
    const next = Math.min(26, Math.max(12, this.fontSize + delta));
    if (next === this.fontSize) return;
    this.fontSize = next;
    this.savePrefs();
    cx.notify();
  }

  closeSelf() {
    const p = props();
    if (p?.overlay) closeOverlay(p.overlay);
    else if (p?.pane) run("pane.close", { pane: p.pane });
  }

  openExternal(url) {
    const target = (url || this.url || "").trim();
    if (/^https?:\/\//i.test(target)) {
      window.open_url(target);
    }
  }

  onKeyDown(e, cx) {
    if (this.urlFocused) {
      if (e.key === "escape") {
        this.urlInput.blur();
        this.handle.focus();
        cx.stop_propagation();
      }
      return;
    }
    if (e.key === "escape") {
      if (this.viewMode !== "reader" && this.page) {
        this.viewMode = "reader";
        cx.notify();
      } else {
        this.closeSelf();
      }
      cx.stop_propagation();
      return;
    }
    if (e.keystroke === "ctrl-l" || e.key === "/") {
      this.urlInput.focus();
      const val = this.urlInput.value();
      if (val) this.urlInput.set_selected_range({ start: 0, end: val.length });
      cx.stop_propagation();
      return;
    }
    if (e.keystroke === "ctrl-=" || e.keystroke === "ctrl-+") {
      this.adjustFont(1, cx);
      cx.stop_propagation();
      return;
    }
    if (e.keystroke === "ctrl--") {
      this.adjustFont(-1, cx);
      cx.stop_propagation();
      return;
    }
    if (this.viewMode === "reader" && this.page) {
      if ((e.key === "left" || e.key === "p") && this.page.prevUrl) {
        this.openUrl(this.page.prevUrl, cx, true);
        cx.stop_propagation();
      } else if ((e.key === "right" || e.key === "n") && this.page.nextUrl) {
        this.openUrl(this.page.nextUrl, cx, true);
        cx.stop_propagation();
      }
    }
  }

  btn(t, id, label, onClick, active = false, disabled = false) {
    return h_flex()
      .id(id)
      .h(26)
      .px(8)
      .items_center()
      .justify_center()
      .rounded(6)
      .flex_none()
      .text_size(12)
      .bg(active ? t.selected : t.raised)
      .text_color(disabled ? t.dim : active ? t.foreground : t.muted)
      .when(!disabled, (el) =>
        el.cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click(onClick),
      )
      .child(label);
  }

  renderNavRow(t, suffix) {
    const p = this.page;
    if (!p) return null;
    if (!p.prevUrl && !p.nextUrl && !p.tocUrl) return null;
    return h_flex()
      .w_full()
      .py(8)
      .gap(8)
      .items_center()
      .justify_between()
      .child(
        this.btn(
          t,
          `nr-prev-${suffix}`,
          "← 上一章",
          (_e, cx) => this.openUrl(p.prevUrl, cx, true),
          false,
          !p.prevUrl,
        ),
      )
      .child(
        this.btn(
          t,
          `nr-toc-${suffix}`,
          p.tocUrl ? "章節目錄" : `頁面連結 (${p.links?.length ?? 0})`,
          (_e, cx) => {
            if (p.tocUrl) this.openUrl(p.tocUrl, cx, true);
            else { this.viewMode = "links"; cx.notify(); }
          },
          false,
          !p.tocUrl && !(p.links?.length > 0),
        ),
      )
      .child(
        this.btn(
          t,
          `nr-next-${suffix}`,
          "下一章 →",
          (_e, cx) => this.openUrl(p.nextUrl, cx, true),
          false,
          !p.nextUrl,
        ),
      );
  }

  renderLinks(t) {
    const links = (this.page?.links ?? []).filter((item) => {
      if (!this.filterText) return true;
      return item.text.toLowerCase().includes(this.filterText) || item.url.toLowerCase().includes(this.filterText);
    });
    return v_flex()
      .flex_1()
      .min_h(0)
      .p(12)
      .gap(8)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(
        Input.new(this.filterInput)
          .h(32)
          .px(10)
          .flex_none()
          .rounded(7)
          .border_1()
          .border_color(t.input)
          .bg(t.background)
          .text_size(12.5)
          .text_color(t.foreground),
      )
      .child(
        v_flex()
          .id("nr-links-scroll")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .gap(2)
          .children(
            links.length
              ? links.map((item, i) =>
                  h_flex()
                    .id(`nr-link-${i}`)
                    .px(10)
                    .py(7)
                    .rounded(6)
                    .gap(8)
                    .items_center()
                    .cursor_pointer()
                    .hover((s) => s.bg(t.hover))
                    .on_click((_e, cx) => this.openUrl(item.url, cx, true))
                    .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(t.foreground).child(item.text))
                    .child(div().max_w(200).truncate().text_size(11).text_color(t.dim).child(item.url)),
                )
              : [div().p(12).text_size(12.5).text_color(t.dim).child("沒有符合的連結")],
          ),
      );
  }

  renderBookmarks(t) {
    const renderList = (title, items, prefix, allowRemove) =>
      v_flex()
        .gap(4)
        .child(div().px(4).pt(6).pb(2).text_size(11.5).font_semibold().text_color(t.dim).child(title))
        .when(!items.length, (el) => el.child(div().px(8).py(6).text_size(12).text_color(t.dim).child("目前尚無紀錄")))
        .children(
          items.map((item, i) =>
            h_flex()
              .id(`nr-${prefix}-${i}`)
              .px(10)
              .py(7)
              .rounded(6)
              .gap(8)
              .items_center()
              .cursor_pointer()
              .hover((s) => s.bg(t.hover))
              .on_click((_e, cx) => this.openUrl(item.url, cx, true))
              .child(
                v_flex()
                  .flex_1()
                  .min_w(0)
                  .gap(2)
                  .child(div().truncate().text_size(13).text_color(t.foreground).child(item.title || item.url))
                  .child(div().truncate().text_size(11).text_color(t.dim).child(item.url)),
              )
              .when(allowRemove, (el) =>
                el.child(
                  div()
                    .id(`nr-del-${i}`)
                    .px(6)
                    .py(2)
                    .rounded(4)
                    .text_size(11)
                    .text_color(t.dim)
                    .hover((s) => s.bg(t.raised).text_color(t.foreground))
                    .on_click((_e, cx) => {
                      cx.stop_propagation();
                      this.bookmarks = this.bookmarks.filter((b) => b.url !== item.url);
                      saveJson(STORAGE_BOOKMARKS, this.bookmarks);
                      cx.notify();
                    })
                    .child("刪除"),
                ),
              ),
          ),
        );

    return v_flex()
      .id("nr-bookmarks-scroll")
      .flex_1()
      .min_h(0)
      .overflow_y_scrollbar()
      .p(14)
      .gap(12)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(renderList("書籤", this.bookmarks, "bm", true))
      .child(renderList("最近閱讀", this.history, "hist", false));
  }

  renderReader(t) {
    if (this.loading) {
      return v_flex()
        .flex_1()
        .items_center()
        .justify_center()
        .gap(10)
        .child(svg("mods/workspace-chrome/spinner.svg").size(20).text_color(t.accent).spin(900))
        .child(div().text_size(13).text_color(t.muted).child("正在透過 Playwright 載入並排版章節內容…"));
    }

    if (this.error) {
      return v_flex()
        .flex_1()
        .p(24)
        .gap(12)
        .items_center()
        .justify_center()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(div().text_size(14).font_semibold().text_color(t.blocked).child("載入失敗"))
        .child(div().max_w(520).text_size(12.5).text_color(t.muted).child(this.error))
        .child(
          h_flex()
            .gap(8)
            .pt(4)
            .child(this.btn(t, "nr-retry", "重試", (_e, cx) => this.openUrl(this.url, cx, false)))
            .when(/^https?:\/\//i.test(this.url), (el) =>
              el.child(this.btn(t, "nr-ext-err", "在系統瀏覽器開啟 ↗", () => this.openExternal(this.url), true)),
            ),
        );
    }

    if (!this.page) {
      return v_flex()
        .flex_1()
        .min_h(0)
        .overflow_y_scrollbar()
        .p(18)
        .gap(14)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(div().text_size(15).font_semibold().text_color(t.foreground).child("線上小說閱讀器"))
        .child(
          div()
            .text_size(12.5)
            .text_color(t.muted)
            .child("在上方網址列貼上小說章節或目錄頁網址，按下 Enter 即可抓取純淨內文閱讀。快捷鍵：Ctrl+L 聚焦網址列、← / → 切換上/下章、Ctrl+Shift+R 開關視窗。"),
        )
        .when(this.bookmarks.length > 0 || this.history.length > 0, (el) => el.child(this.renderBookmarks(t)));
    }

    const htmlBody = buildHtml(this.page.title, this.page.paragraphs ?? []);
    return v_flex()
      .id("nr-body-scroll")
      .flex_1()
      .min_h(0)
      .overflow_y_scrollbar()
      .px(24)
      .py(14)
      .gap(10)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(this.renderNavRow(t, "top"))
      .child(
        div()
          .w_full()
          .text_size(this.fontSize)
          .text_color(t.foreground)
          .child(
            TextView.html(`nr-doc-${this.requestId}`, htmlBody || "<p>（此頁面未擷取到正文，請切換至「頁面連結」查看或使用系統瀏覽器開啟）</p>")
              .selectable(true)
              .on_link_click((href, cx) => this.openUrl(href, cx, true)),
          ),
      )
      .child(this.renderNavRow(t, "bottom"));
  }

  render() {
    const t = theme();
    const p = props();
    const linkCount = this.page?.links?.length ?? 0;
    const bookmarked = this.isBookmarked(this.url);

    return v_flex()
      .id("novel-reader")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.onKeyDown(e, cx))
      .size_full()
      .min_h(0)
      .bg(t.popover)
      .text_color(t.foreground)
      .child(
        // Title bar (drag the empty space to move floating window)
        h_flex()
          .h(40)
          .flex_none()
          .px(12)
          .gap(6)
          .items_center()
          .bg(t.chrome)
          .border_b(1)
          .border_color(t.border)
          .child(
            h_flex()
              .flex_1()
              .min_w(0)
              .gap(7)
              .items_center()
              .child(svg("mods/files/file.svg").size(14).flex_none().text_color(t.accent))
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .truncate()
                  .text_size(13)
                  .font_semibold()
                  .text_color(t.foreground)
                  .child(this.page?.title || "Novel Reader"),
              ),
          )
          .child(
            this.btn(
              t,
              "nr-mode-read",
              "閱讀",
              (_e, cx) => { this.viewMode = "reader"; cx.notify(); },
              this.viewMode === "reader",
            ),
          )
          .child(
            this.btn(
              t,
              "nr-mode-links",
              `連結 (${linkCount})`,
              (_e, cx) => { this.viewMode = "links"; cx.notify(); },
              this.viewMode === "links",
              linkCount === 0,
            ),
          )
          .child(
            this.btn(
              t,
              "nr-mode-bm",
              "書籤",
              (_e, cx) => { this.viewMode = this.viewMode === "bookmarks" ? "reader" : "bookmarks"; cx.notify(); },
              this.viewMode === "bookmarks",
            ),
          )
          .child(this.btn(t, "nr-font-down", "A-", (_e, cx) => this.adjustFont(-1, cx)))
          .child(div().text_size(11).text_color(t.dim).child(`${this.fontSize}`))
          .child(this.btn(t, "nr-font-up", "A+", (_e, cx) => this.adjustFont(1, cx)))
          .when(/^https?:\/\//i.test(this.url), (el) =>
            el.child(this.btn(t, "nr-ext", "↗", () => this.openExternal(this.url))),
          )
          .when(Boolean(p?.overlay || p?.pane), (el) =>
            el.child(this.btn(t, "nr-close", "✕", () => this.closeSelf())),
          ),
      )
      .child(
        // Address bar
        h_flex()
          .h(44)
          .flex_none()
          .px(12)
          .gap(6)
          .items_center()
          .border_b(1)
          .border_color(t.border)
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .child(this.btn(t, "nr-back", "←", (_e, cx) => this.goBack(cx), false, this.navStack.length === 0))
          .child(this.btn(t, "nr-reload", "↻", (_e, cx) => this.openUrl(this.url, cx, false), false, !this.url))
          .child(
            Input.new(this.urlInput)
              .flex_1()
              .min_w(0)
              .h(30)
              .px(10)
              .rounded(7)
              .border_1()
              .border_color(this.urlFocused ? t.accent : t.input)
              .bg(t.background)
              .text_size(12.5)
              .text_color(t.foreground),
          )
          .child(
            this.btn(
              t,
              "nr-go",
              "前往",
              (_e, cx) => {
                const val = this.urlInput.value().trim();
                if (val) this.openUrl(val, cx, true);
              },
              true,
            ),
          )
          .child(
            this.btn(
              t,
              "nr-star",
              bookmarked ? "★" : "☆",
              (_e, cx) => this.toggleBookmark(cx),
              bookmarked,
              !this.url,
            ),
          ),
      )
      .when(this.viewMode === "links", (el) => el.child(this.renderLinks(t)))
      .when(this.viewMode === "bookmarks", (el) => el.child(this.renderBookmarks(t)))
      .when(this.viewMode === "reader", (el) => el.child(this.renderReader(t)));
  }
}
