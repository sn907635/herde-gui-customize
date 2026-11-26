import json
import re
import sys
import urllib.parse
from playwright.sync_api import sync_playwright


USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)

EXTRACT_JS = r"""
() => {
  const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "IFRAME", "SVG", "TEMPLATE", "OBJECT", "NAV", "HEADER", "FOOTER", "ASIDE"]);
  const BLOCK_TAGS = new Set(["P", "DIV", "SECTION", "ARTICLE", "MAIN", "LI", "BLOCKQUOTE", "H1", "H2", "H3", "H4", "H5", "H6", "TR", "PRE"]);
  const POSITIVE_RE = /(content|chapter|read|article|novel|booktext|showtxt|txtnav|textcontent|story|nr_content)/i;
  const NEGATIVE_RE = /(nav|menu|footer|header|sidebar|comment|reply|recommend|suggest|banner|advert|copyright|toolbar|bread|crumb|search|login|catalog|volume|list)/i;

  function isVisible(el) {
    if (!el || el.nodeType !== 1) return true;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
    return true;
  }

  function collectStats(root) {
    let nonlink = 0;
    let link = 0;
    let breaks = 0;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeType === 1) {
        if (SKIP_TAGS.has(node.tagName) || !isVisible(node)) {
          // Skip subtree by advancing past descendants is tricky in TreeWalker; handled via parent check below.
          continue;
        }
        if (node.tagName === "P" || node.tagName === "BR") breaks++;
      } else if (node.nodeType === 3) {
        let p = node.parentElement;
        let skip = false;
        let inLink = false;
        while (p && p !== root.parentElement) {
          if (SKIP_TAGS.has(p.tagName) || !isVisible(p)) { skip = true; break; }
          if (p.tagName === "A") inLink = true;
          p = p.parentElement;
        }
        if (skip) continue;
        const len = node.nodeValue.replace(/\s+/g, "").length;
        if (inLink) link += len;
        else nonlink += len;
      }
    }
    return { nonlink, link, breaks };
  }

  function extractParagraphs(root) {
    const lines = [];
    let buf = [];
    function flush() {
      const text = buf.join("").replace(/[\xa0\u3000]+/g, " ").replace(/[ \t]+/g, " ").trim();
      if (text) lines.push(text);
      buf = [];
    }
    function walk(node, inLink) {
      if (node.nodeType === 3) {
        if (!inLink) buf.push(node.nodeValue);
        return;
      }
      if (node.nodeType !== 1) return;
      if (SKIP_TAGS.has(node.tagName) || !isVisible(node)) return;
      if (node.tagName === "BR") { flush(); return; }
      const isBlock = BLOCK_TAGS.has(node.tagName);
      if (isBlock) flush();
      const nextInLink = inLink || node.tagName === "A";
      for (const child of node.childNodes) walk(child, nextInLink);
      if (isBlock) flush();
    }
    walk(root, false);
    flush();
    return lines;
  }

  const candidates = [];
  for (const el of document.querySelectorAll("article, main, section, div")) {
    if (!isVisible(el)) continue;
    let skip = false;
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (SKIP_TAGS.has(p.tagName) || !isVisible(p)) { skip = true; break; }
    }
    if (skip) continue;
    const stats = collectStats(el);
    if (stats.nonlink < 120) continue;
    const hint = `${el.id || ""} ${el.className || ""}`;
    let score = stats.nonlink + stats.breaks * 12 - stats.link * 1.8;
    if (POSITIVE_RE.test(hint)) score += 400;
    if (NEGATIVE_RE.test(hint)) score -= 450;
    candidates.push({ el, score, nonlink: stats.nonlink, link: stats.link });
  }
  candidates.sort((a, b) => (b.score - a.score) || (a.link - b.link) || (a.nonlink - b.nonlink));

  const best = candidates.length > 0 && candidates[0].score > 180 ? candidates[0].el : null;
  const paragraphs = extractParagraphs(best || document.body || document.documentElement);

  const links = [];
  const seen = new Set();
  for (const a of document.querySelectorAll("a[href]")) {
    const rawHref = (a.getAttribute("href") || "").trim();
    if (!rawHref || rawHref.startsWith("javascript:") || rawHref.startsWith("mailto:") || rawHref.startsWith("tel:") || rawHref === "#") continue;
    const url = a.href;
    const text = (a.innerText || a.textContent || "").replace(/\s+/g, " ").trim();
    const rel = (a.getAttribute("rel") || "").toLowerCase();
    const cls = `${a.id || ""} ${a.className || ""}`.toLowerCase();
    if (text && !seen.has(url)) {
      seen.add(url);
      links.push({ text, url, rel, cls });
    }
  }

  const linkRelPrev = document.querySelector('link[rel~="prev"]')?.href || "";
  const linkRelNext = document.querySelector('link[rel~="next"]')?.href || "";
  const h1 = document.querySelector("h1")?.innerText?.replace(/\s+/g, " ").trim()
    || document.querySelector("h2")?.innerText?.replace(/\s+/g, " ").trim()
    || "";

  const jsParams = {};
  if (typeof window.ReadParams === "object" && window.ReadParams) {
    for (const k of ["url_previous", "url_next", "url_index", "chaptername", "articlename"]) {
      if (typeof window.ReadParams[k] === "string") jsParams[k] = window.ReadParams[k];
    }
  }

  return {
    url: location.href,
    docTitle: (document.title || "").replace(/\s+/g, " ").trim(),
    h1,
    paragraphs: paragraphs.slice(0, 2000),
    links: links.slice(0, 800),
    linkRelPrev,
    linkRelNext,
    jsParams,
    usedBest: Boolean(best),
  };
}
"""

PREV_PATTERNS = re.compile(
    r"^(上一章|上一頁|上一節|上章|上頁|前一章|prev|previous|prev\s*chapter|←\s*上一章)$",
    re.I,
)
NEXT_PATTERNS = re.compile(
    r"^(下一章|下一頁|下一節|下章|下頁|後一章|next|next\s*chapter|下一章\s*→)$",
    re.I,
)
TOC_PATTERNS = re.compile(
    r"^(目錄|章節目錄|返回目錄|回目錄|書目|章節列表|index|contents|toc|table\s*of\s*contents)$",
    re.I,
)


def find_nav_links(data: dict) -> tuple[str, str, str]:
    base_url = data["url"]
    prev_url = data.get("linkRelPrev") or ""
    next_url = data.get("linkRelNext") or ""
    toc_url = ""

    for item in data.get("links", []):
        txt = (item.get("text") or "").strip()
        u = item.get("url") or ""
        rel = (item.get("rel") or "").split()
        cls = item.get("cls") or ""
        if not prev_url and ("prev" in rel or PREV_PATTERNS.match(txt) or "上一章" in txt or "上一頁" in txt or "prevlink" in cls):
            prev_url = u
        elif not next_url and ("next" in rel or NEXT_PATTERNS.match(txt) or "下一章" in txt or "下一頁" in txt or "nextlink" in cls):
            next_url = u
        elif not toc_url and (TOC_PATTERNS.match(txt) or txt in ("目錄", "章節目錄") or "indexlink" in cls):
            toc_url = u

    js_params = data.get("jsParams") or {}
    if not prev_url and js_params.get("url_previous"):
        prev_url = urllib.parse.urljoin(base_url, js_params["url_previous"])
    if not next_url and js_params.get("url_next"):
        next_url = urllib.parse.urljoin(base_url, js_params["url_next"])
    if not toc_url and js_params.get("url_index"):
        toc_url = urllib.parse.urljoin(base_url, js_params["url_index"])

    return prev_url, next_url, toc_url


def fetch_with_playwright(url: str) -> dict:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        try:
            context = browser.new_context(
                user_agent=USER_AGENT,
                locale="zh-TW",
                viewport={"width": 1280, "height": 900},
            )
            page = context.new_page()

            def handle_route(route):
                if route.request.resource_type in ("image", "media", "font"):
                    route.abort()
                else:
                    route.continue_()

            page.route("**/*", handle_route)
            resp = page.goto(url, wait_until="domcontentloaded", timeout=25000)
            if resp and resp.status >= 400:
                status = resp.status
                body_preview = (page.inner_text("body") or "")[:400].lower()
                if status in (403, 503) and any(
                    sig in body_preview
                    for sig in ("just a moment", "verify you are human", "attention required", "cloudflare")
                ):
                    return {
                        "ok": False,
                        "url": page.url,
                        "error": f"網站回傳 HTTP {status} 且啟用了瀏覽器驗證（Cloudflare / 人機驗證），請使用「在系統瀏覽器開啟」。",
                    }
            try:
                page.wait_for_load_state("networkidle", timeout=3000)
            except Exception:
                pass
            page.wait_for_timeout(250)

            data = page.evaluate(EXTRACT_JS)
        finally:
            browser.close()

    paragraphs = data.get("paragraphs") or []
    joined_head = " ".join(paragraphs[:8]).lower()
    if any(
        sig in joined_head
        for sig in ("just a moment...", "enable javascript and cookies to continue", "verify you are human")
    ):
        return {
            "ok": False,
            "url": data.get("url") or url,
            "title": data.get("docTitle") or url,
            "error": "此網站啟用了瀏覽器驗證（Cloudflare / 人機驗證），無法直接抓取內文，請使用「在系統瀏覽器開啟」。",
        }

    final_url = data.get("url") or url
    doc_title = data.get("docTitle") or ""
    title = data.get("h1") or doc_title or final_url
    prev_url, next_url, toc_url = find_nav_links(data)
    links = [{"text": l["text"], "url": l["url"]} for l in (data.get("links") or [])][:600]

    is_catalog_url = bool(re.search(r"/(catalog|index|toc|chapters|list)(/|\.html)?$", final_url, re.I))
    if data.get("usedBest"):
        is_index = len(links) >= 40 and (
            len(paragraphs) < 25
            or sum(len(p) for p in paragraphs) < 2000
            or is_catalog_url
        )
    else:
        is_index = (len(links) >= 40 and is_catalog_url) or (
            len(links) >= 12 and sum(len(p) for p in paragraphs) < 2000
        )

    return {
        "ok": True,
        "url": final_url,
        "title": title,
        "docTitle": doc_title,
        "paragraphs": paragraphs,
        "prevUrl": prev_url,
        "nextUrl": next_url,
        "tocUrl": toc_url,
        "links": links,
        "isIndex": is_index,
    }


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")

    if len(sys.argv) < 2 or not sys.argv[1].strip():
        print(json.dumps({"ok": False, "error": "Missing URL"}))
        return 0

    url = sys.argv[1].strip()
    if not re.match(r"^https?://", url, re.I):
        url = "https://" + url

    try:
        result = fetch_with_playwright(url)
        print(json.dumps(result, ensure_ascii=True))
    except Exception as exc:
        print(json.dumps({"ok": False, "url": url, "error": str(exc)}, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
