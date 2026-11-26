import datetime
import glob
import json
import os
import shutil
import subprocess
import sys
import time


def find_bin(name: str) -> str | None:
    hit = shutil.which(name)
    if hit:
        return hit
    candidates = [
        os.path.join(os.environ.get("LOCALAPPDATA", ""), "agy", "bin"),
        os.path.join(os.environ.get("APPDATA", ""), "npm"),
        os.path.expanduser(r"~\.local\bin"),
        os.path.expanduser(r"~\.cargo\bin"),
    ]
    exts = (".exe", ".cmd", ".ps1", "") if os.name == "nt" else ("",)
    for folder in candidates:
        if not folder or not os.path.isdir(folder):
            continue
        for ext in exts:
            p = os.path.join(folder, f"{name}{ext}")
            if os.path.isfile(p):
                return p
    return None


def iso_to_epoch(ts: str | None) -> float | None:
    if not ts or not isinstance(ts, str):
        return None
    try:
        return datetime.datetime.fromisoformat(ts.replace("Z", "+00:00")).timestamp()
    except Exception:
        return None


def collect_codex(now: float) -> dict:
    installed = bool(find_bin("codex"))
    sessions_dir = os.path.expanduser(r"~\.codex\sessions")
    archived_dir = os.path.expanduser(r"~\.codex\archived_sessions")
    files = []
    for base in (sessions_dir, archived_dir):
        if os.path.isdir(base):
            files.extend(glob.glob(os.path.join(base, "**", "*.jsonl"), recursive=True))
    files.sort(key=lambda p: os.path.getmtime(p), reverse=True)

    today_start = datetime.datetime.now().replace(hour=0, minute=0, second=0, microsecond=0).timestamp()
    week_start = today_start - 6 * 86400

    latest_rate = None
    latest_rate_ts = 0.0
    latest_session_tokens = None
    today_tokens = {"input": 0, "cached": 0, "output": 0, "reasoning": 0, "total": 0, "sessions": 0}
    week_tokens = {"total": 0, "sessions": 0}

    for path in files[:80]:
        mtime = os.path.getmtime(path)
        if mtime < week_start and latest_rate is not None:
            break
        last_tc = None
        try:
            with open(path, encoding="utf-8", errors="ignore") as fp:
                for line in fp:
                    if "token_count" not in line and "rate_limits" not in line:
                        continue
                    try:
                        obj = json.loads(line)
                    except Exception:
                        continue
                    payload = obj.get("payload") or {}
                    if payload.get("type") != "token_count":
                        continue
                    ts = iso_to_epoch(obj.get("timestamp")) or mtime
                    info = payload.get("info")
                    if isinstance(info, dict):
                        last_tc = (ts, info)
                    rl = payload.get("rate_limits")
                    if isinstance(rl, dict) and ts >= latest_rate_ts:
                        latest_rate_ts = ts
                        latest_rate = rl
        except Exception:
            continue

        if last_tc:
            ts, info = last_tc
            tot = info.get("total_token_usage") or {}
            if latest_session_tokens is None:
                latest_session_tokens = {
                    "input": int(tot.get("input_tokens") or 0),
                    "cached": int(tot.get("cached_input_tokens") or 0),
                    "output": int(tot.get("output_tokens") or 0),
                    "reasoning": int(tot.get("reasoning_output_tokens") or 0),
                    "total": int(tot.get("total_tokens") or 0),
                    "contextWindow": int(info.get("model_context_window") or 0),
                    "updatedAt": ts,
                }
            if mtime >= today_start:
                today_tokens["input"] += int(tot.get("input_tokens") or 0)
                today_tokens["cached"] += int(tot.get("cached_input_tokens") or 0)
                today_tokens["output"] += int(tot.get("output_tokens") or 0)
                today_tokens["reasoning"] += int(tot.get("reasoning_output_tokens") or 0)
                today_tokens["total"] += int(tot.get("total_tokens") or 0)
                today_tokens["sessions"] += 1
            if mtime >= week_start:
                week_tokens["total"] += int(tot.get("total_tokens") or 0)
                week_tokens["sessions"] += 1

    def norm_window(w: dict | None) -> dict | None:
        if not isinstance(w, dict):
            return None
        used = float(w.get("used_percent") or 0.0)
        resets_at = w.get("resets_at")
        expired = isinstance(resets_at, (int, float)) and resets_at <= now
        effective_used = 0.0 if expired else max(0.0, min(100.0, used))
        return {
            "usedPercent": round(effective_used, 1),
            "remainingPercent": round(max(0.0, 100.0 - effective_used), 1),
            "windowMinutes": int(w.get("window_minutes") or 0),
            "resetsAt": resets_at,
            "expired": expired,
        }

    credits = (latest_rate or {}).get("credits") or {}
    return {
        "installed": installed,
        "hasData": bool(latest_rate or latest_session_tokens),
        "planType": (latest_rate or {}).get("plan_type"),
        "primary": norm_window((latest_rate or {}).get("primary")),
        "secondary": norm_window((latest_rate or {}).get("secondary")),
        "credits": {
            "hasCredits": bool(credits.get("has_credits")),
            "unlimited": bool(credits.get("unlimited")),
            "balance": str(credits.get("balance") or "0"),
        } if latest_rate else None,
        "latestSession": latest_session_tokens,
        "today": today_tokens,
        "week": week_tokens,
        "updatedAt": latest_rate_ts or (latest_session_tokens or {}).get("updatedAt"),
        "source": "本機 Codex Session 紀錄 (~/.codex/sessions)",
    }


def collect_antigravity(now: float, fetch_models: bool) -> dict:
    agy_bin = find_bin("agy")
    installed = bool(agy_bin)
    today_start = datetime.datetime.now().replace(hour=0, minute=0, second=0, microsecond=0).timestamp()
    week_start = today_start - 6 * 86400

    today_convs = 0
    week_convs = 0
    total_convs = 0
    meta_path = os.path.expanduser(r"~\.gemini\antigravity-cli\cache\conversation_metadata.json")
    if os.path.isfile(meta_path):
        try:
            with open(meta_path, encoding="utf-8", errors="ignore") as fp:
                raw = json.load(fp)
            convs = raw.get("conversations") if isinstance(raw, dict) else {}
            if isinstance(convs, dict):
                total_convs = len(convs)
                for item in convs.values():
                    if not isinstance(item, dict):
                        continue
                    lm = item.get("last_modified_time")
                    ts = iso_to_epoch(lm) if isinstance(lm, str) else (float(lm) if isinstance(lm, (int, float)) else None)
                    if ts is not None:
                        if ts >= today_start:
                            today_convs += 1
                        if ts >= week_start:
                            week_convs += 1
        except Exception:
            pass

    groups = []
    quota_error = None
    models = []

    if agy_bin:
        quota_proc = None
        models_proc = None
        try:
            quota_proc = subprocess.Popen(
                [agy_bin, "-p", "/quota", "--output-format", "json", "--print-timeout", "15s"],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                errors="replace",
            )
            if fetch_models:
                models_proc = subprocess.Popen(
                    [agy_bin, "models"],
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                )

            q_out, q_err = quota_proc.communicate(timeout=18)
            if quota_proc.returncode == 0 and q_out.strip():
                q_json = json.loads(q_out)
                raw_groups = ((q_json.get("command") or {}).get("data") or {}).get("groups") or []
                for grp in raw_groups:
                    buckets = {}
                    for b in grp.get("buckets") or []:
                        win_name = b.get("window")
                        if not win_name:
                            continue
                        rem_frac = float(b.get("remaining_fraction") if b.get("remaining_fraction") is not None else 1.0)
                        rem_pct = round(max(0.0, min(100.0, rem_frac * 100.0)), 1)
                        used_pct = round(max(0.0, 100.0 - rem_pct), 1)
                        reset_ts = iso_to_epoch(b.get("reset_time"))
                        buckets[win_name] = {
                            "usedPercent": used_pct,
                            "remainingPercent": rem_pct,
                            "resetsAt": reset_ts,
                            "expired": bool(reset_ts is not None and reset_ts <= now),
                            "description": b.get("description") or "",
                        }
                    groups.append({
                        "name": grp.get("name") or "Models",
                        "description": grp.get("description") or "",
                        "fiveHour": buckets.get("5h"),
                        "weekly": buckets.get("weekly"),
                    })
            else:
                quota_error = (q_err or q_out or f"exit {quota_proc.returncode}").strip()
        except Exception as exc:
            if quota_proc and quota_proc.poll() is None:
                quota_proc.kill()
            quota_error = str(exc)

        if models_proc:
            try:
                m_out, _ = models_proc.communicate(timeout=12)
                if models_proc.returncode == 0:
                    for line in m_out.splitlines():
                        line = line.strip()
                        if not line or line.startswith("Fetching"):
                            continue
                        if "\t" in line:
                            mid, label = line.split("\t", 1)
                            models.append({"id": mid.strip(), "name": label.strip()})
            except Exception:
                if models_proc.poll() is None:
                    models_proc.kill()

    return {
        "installed": installed,
        "todayConversations": today_convs,
        "weekConversations": week_convs,
        "totalConversations": total_convs,
        "groups": groups,
        "models": models,
        "quotaSupported": bool(groups),
        "quotaError": quota_error,
        "source": "agy -p /quota + ~/.gemini/antigravity-cli",
    }


def collect_claude() -> dict:
    installed = bool(find_bin("claude"))
    claude_dir = os.path.expanduser(r"~\.claude")
    projects_dir = os.path.join(claude_dir, "projects")
    today_start = datetime.datetime.now().replace(hour=0, minute=0, second=0, microsecond=0).timestamp()
    week_start = today_start - 6 * 86400

    today = {"input": 0, "cacheRead": 0, "cacheCreate": 0, "output": 0, "total": 0, "messages": 0}
    week = {"total": 0, "messages": 0}
    has_data = False

    if os.path.isdir(projects_dir):
        files = sorted(
            glob.glob(os.path.join(projects_dir, "**", "*.jsonl"), recursive=True),
            key=lambda p: os.path.getmtime(p),
            reverse=True,
        )
        for path in files[:100]:
            mtime = os.path.getmtime(path)
            if mtime < week_start:
                break
            try:
                with open(path, encoding="utf-8", errors="ignore") as fp:
                    for line in fp:
                        if '"usage"' not in line:
                            continue
                        try:
                            obj = json.loads(line)
                        except Exception:
                            continue
                        msg = obj.get("message") or {}
                        usage = msg.get("usage") or obj.get("usage")
                        if not isinstance(usage, dict):
                            continue
                        has_data = True
                        inp = int(usage.get("input_tokens") or 0)
                        cr = int(usage.get("cache_read_input_tokens") or 0)
                        cc = int(usage.get("cache_creation_input_tokens") or 0)
                        out = int(usage.get("output_tokens") or 0)
                        tot = inp + cr + cc + out
                        ts = iso_to_epoch(obj.get("timestamp")) or mtime
                        if ts >= today_start:
                            today["input"] += inp
                            today["cacheRead"] += cr
                            today["cacheCreate"] += cc
                            today["output"] += out
                            today["total"] += tot
                            today["messages"] += 1
                        if ts >= week_start:
                            week["total"] += tot
                            week["messages"] += 1
            except Exception:
                continue

    return {
        "installed": installed,
        "hasData": has_data,
        "today": today,
        "week": week,
        "quotaSupported": False,
        "note": (
            "本機尚未安裝 Claude Code CLI，亦無本機對話紀錄。"
            if not installed and not has_data
            else "已統計本機 Claude Code Token 用量；Anthropic 未提供公開本機 CLI 剩餘額度百分比查詢。"
        ),
        "source": "~/.claude/projects",
    }


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    now = time.time()
    fetch_models = "--models" in sys.argv[1:]
    payload = {
        "ok": True,
        "collectedAt": now,
        "codex": collect_codex(now),
        "antigravity": collect_antigravity(now, fetch_models),
        "claude": collect_claude(),
    }
    print(json.dumps(payload, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
