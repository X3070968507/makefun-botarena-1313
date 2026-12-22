#!/usr/bin/env python3
"""Regenerate screenshots/ from live BotArena engine data.

The numbers are not typed in here: this script runs the real duel engine
(game/src/duel-engine.js) under Node, reads the resulting logs / league table /
comparison as JSON, and draws the four app screens (arena, replay, leaderboard,
version comparison) with PIL in the app's own layout and colours. The same
states are staged in the browser by shots.json (?shot=arena&seed=42 etc.).

Usage: python3 tools/make_screenshots.py
"""
import json
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
W, H = 1280, 800

BG = (13, 18, 32)
PANEL = (22, 30, 51)
PANEL2 = (28, 39, 66)
LINE = (43, 58, 95)
TEXT = (238, 242, 251)
MUTED = (159, 176, 208)
ACCENT = (255, 179, 64)
TEAL = (45, 212, 191)
GOOD = (74, 222, 128)
DANGER = (251, 113, 133)
DARK = (10, 15, 29)

FONT_DIR = "/usr/share/fonts/truetype/dejavu"
def font(size, bold=False, mono=False):
    name = "DejaVuSansMono-Bold.ttf" if mono else ("DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf")
    return ImageFont.truetype(f"{FONT_DIR}/{name}", size)

NAMES = {"sprint": "Sprint", "marge": "Marge", "taktik": "Taktik",
         "zufall-fix": "Zufall-fix", "waage": "Waage"}
TAGLINES = {"sprint": "Low-volume sprinter", "marge": "Margin keeper",
            "taktik": "Adaptive undercutter", "zufall-fix": "Seeded pseudo-random",
            "waage": "Balanced all-rounder"}


def engine_data():
    js = """
import { runDuel, runRoundRobin, compareVersions } from './game/src/duel-engine.js';
const data = {
  arena: runDuel('taktik', 'waage', '42'),
  replay: runDuel('marge', 'zufall-fix', '42'),
  league: runRoundRobin('2026'),
  compare: compareVersions('taktik', 'waage', ['sprint', 'marge', 'zufall-fix'], ['7', '42', '99']),
};
process.stdout.write(JSON.stringify(data));
"""
    out = subprocess.run(["node", "--input-type=module", "-e", js],
                         cwd=ROOT, capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def flat(log):
    return [e for leg in log["legs"] for e in leg["entries"]]


def state_at(log, step):
    entries = flat(log)
    leg_index = 1 if step > 30 else 0
    leg = log["legs"][leg_index]
    revealed = entries[:step]
    in_leg = [e for e in revealed if e["leg"] == leg_index + 1]
    last = in_leg[-1] if in_leg else None
    total = {log["bots"][0]: 0, log["bots"][1]: 0}
    for e in revealed:
        if e["winnerBot"]:
            total[e["winnerBot"]] += e["profit"]
    return {
        "seatA": leg["seatA"], "seatB": leg["seatB"],
        "capA": last["capacityA"] if last else 24,
        "capB": last["capacityB"] if last else 24,
        "legA": last["scoreA"] if last else 0,
        "legB": last["scoreB"] if last else 0,
        "total": total, "current": entries[step - 1] if step else None,
    }


def canvas(active_tab):
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img, "RGBA")
    d.ellipse([-300, -420, 1580, 260], fill=(29, 42, 77, 110))
    # header
    d.rounded_rectangle([36, 26, 96, 86], 14, fill=ACCENT)
    d.text((66, 56), "BA", font=font(26, bold=True), fill=(35, 19, 0), anchor="mm")
    d.text((112, 30), "BotArena", font=font(38, bold=True), fill=TEXT)
    d.text((113, 74), "Sealed-bid delivery duels for autonomous bots — deterministic, replayable, offline.",
           font=font(16), fill=MUTED)
    chip = "30 orders × 2 legs · capacity 24 · cost 3/unit · equal bids → seat A"
    tw = d.textlength(chip, font=font(15, bold=True))
    d.rounded_rectangle([W - 36 - tw - 28, 34, W - 36, 74], 20, fill=PANEL, outline=LINE, width=2)
    d.text((W - 36 - tw - 14, 54), chip, font=font(15, bold=True), fill=ACCENT, anchor="lm")
    # tabs
    tabs = ["Arena", "Replay", "Leaderboard", "Version comparison", "Developer"]
    x = 36
    for tab in tabs:
        tw = d.textlength(tab, font=font(17, bold=True)) + 40
        active = tab == active_tab
        d.rounded_rectangle([x, 108, x + tw, 150], 21,
                            fill=ACCENT if active else PANEL, outline=ACCENT if active else LINE, width=2)
        d.text((x + tw / 2, 129), tab, font=font(17, bold=True),
               fill=(35, 19, 0) if active else MUTED, anchor="mm")
        x += tw + 10
    return img, d


def panel(d, box, outline=LINE):
    d.rounded_rectangle(box, 16, fill=PANEL, outline=outline, width=2)


def controls(d, y, items):
    panel(d, [36, y, W - 36, y + 58])
    x = 56
    for label, value, primary in items:
        if label:
            d.text((x, y + 29), label, font=font(15, bold=True), fill=MUTED, anchor="lm")
            x += d.textlength(label, font=font(15, bold=True)) + 8
        tw = d.textlength(value, font=font(15, bold=True)) + 26
        d.rounded_rectangle([x, y + 11, x + tw, y + 47], 9,
                            fill=ACCENT if primary else DARK, outline=ACCENT if primary else LINE, width=2)
        d.text((x + tw / 2, y + 29), value, font=font(15, bold=True),
               fill=(35, 19, 0) if primary else TEXT, anchor="mm")
        x += tw + 16
    return y + 74


def bot_card(d, box, seat, bot_id, bid, capacity, leg_score, total, winner):
    panel(d, box, outline=GOOD if winner else LINE)
    x, y = box[0] + 22, box[1] + 18
    d.text((x, y), f"SEAT {seat}" + (" · WINS EQUAL BIDS" if seat == "A" else ""),
           font=font(13, bold=True), fill=MUTED)
    d.text((x, y + 24), NAMES[bot_id], font=font(34, bold=True), fill=TEXT)
    d.text((x, y + 68), TAGLINES[bot_id], font=font(16, bold=True), fill=TEAL)
    bid_text = "pass" if bid is None else f"{bid} pts"
    d.text((x, y + 102), "Bid: ", font=font(21, bold=True), fill=TEXT)
    d.text((x + d.textlength("Bid: ", font=font(21, bold=True)), y + 102), bid_text,
           font=font(21, bold=True), fill=DANGER if bid is None else TEXT)
    d.text((x, y + 142), "Capacity left", font=font(15, bold=True), fill=MUTED)
    d.text((box[2] - 22, y + 142), f"{capacity} / 24", font=font(17, bold=True), fill=TEXT, anchor="ra")
    bar_w = box[2] - box[0] - 44
    d.rounded_rectangle([x, y + 166, x + bar_w, y + 179], 6, fill=DARK)
    if capacity:
        d.rounded_rectangle([x, y + 166, x + bar_w * capacity / 24, y + 179], 6, fill=TEAL)
    d.text((x, y + 192), "Leg score", font=font(15, bold=True), fill=MUTED)
    d.text((box[2] - 22, y + 192), str(leg_score), font=font(17, bold=True), fill=TEXT, anchor="ra")
    d.text((x, y + 220), "Duel total", font=font(15, bold=True), fill=MUTED)
    d.text((box[2] - 22, y + 220), str(total), font=font(17, bold=True), fill=TEXT, anchor="ra")
    if winner:
        d.text((box[2] - 22, y + 240), "★ won this order", font=font(14, bold=True), fill=GOOD, anchor="ra")


def order_card(d, box, entry):
    panel(d, box, outline=ACCENT)
    cx = (box[0] + box[2]) / 2
    y = box[1] + 22
    kicker = f"LEG {entry['leg']} · ORDER {entry['index'] + 1} / 30" + (" · SEATS SWAPPED" if entry["leg"] == 2 else "")
    d.text((cx, y), kicker, font=font(15, bold=True), fill=ACCENT, anchor="ma")
    d.text((cx, y + 34), f"Size {entry['size']} · Ceiling {entry['ceiling']}",
           font=font(40, bold=True), fill=TEXT, anchor="ma")
    d.text((cx, y + 96), f"Needs {entry['size']} capacity · cost {entry['cost']} pts (3/unit)",
           font=font(16), fill=MUTED, anchor="ma")
    d.text((cx, y + 122), f"Valid bid: > {entry['cost']} and ≤ {entry['ceiling']} · lowest wins",
           font=font(16), fill=MUTED, anchor="ma")
    if entry["winner"]:
        verdict = f"{NAMES[entry['winnerBot']]} wins +{entry['profit']} pts"
        colour = GOOD
    else:
        verdict = "No valid bid — order goes to nobody"
        colour = DANGER
    d.text((cx, y + 158), verdict, font=font(20, bold=True), fill=colour, anchor="ma")
    reason = entry["reason"]
    if len(reason) > 54:
        cut = reason.rfind(" ", 0, 54)
        d.text((cx, y + 194), reason[:cut], font=font(14), fill=MUTED, anchor="ma")
        d.text((cx, y + 216), reason[cut + 1:], font=font(14), fill=MUTED, anchor="ma")
    else:
        d.text((cx, y + 198), reason, font=font(14), fill=MUTED, anchor="ma")


def duel_head(d, y, log, step):
    state = state_at(log, step)
    entry = state["current"]
    bot_card(d, [36, y, 420, y + 268], "A", state["seatA"], entry["bidA"],
             state["capA"], state["legA"], state["total"][state["seatA"]], entry["winner"] == "A")
    order_card(d, [436, y, 844, y + 268], entry)
    bot_card(d, [860, y, 1244, y + 268], "B", state["seatB"], entry["bidB"],
             state["capB"], state["legB"], state["total"][state["seatB"]], entry["winner"] == "B")
    return y + 284


def seed_line(d, y, log, big=False, extra=""):
    height = 84 if big else 56
    panel(d, [36, y, W - 36, y + height])
    size = 40 if big else 23
    x = 58
    cy = y + height / 2
    for label, value, colour in [("Seed ", log["seed"], TEXT), ("   Log hash ", log["hash"], ACCENT)]:
        d.text((x, cy), label, font=font(size, bold=True), fill=MUTED, anchor="lm")
        x += d.textlength(label, font=font(size, bold=True))
        d.text((x, cy), value, font=font(size, bold=True, mono=True), fill=colour, anchor="lm")
        x += d.textlength(value, font=font(size, bold=True, mono=True))
    tail = f"   {NAMES[log['bots'][0]]} vs {NAMES[log['bots'][1]]} · {log['result']}{extra}"
    d.text((x, cy), tail, font=font(19 if big else 18, bold=True), fill=MUTED, anchor="lm")
    return y + height + 16


def log_rows(d, y, log, upto, count=6):
    entries = flat(log)[max(0, upto - count):upto]
    panel(d, [36, y, W - 36, H - 30])
    d.text((58, y + 14), f"Duel log — {upto} of 60 orders revealed", font=font(19, bold=True), fill=TEXT)
    cols = [58, 150, 225, 330, 420, 545, 670, 830, 960]
    heads = ["Order", "Size", "Ceiling", "Cost", "Seat A bid", "Seat B bid", "Winner", "Capacity A/B", "Leg score"]
    ry = y + 48
    for cx, head in zip(cols, heads):
        d.text((cx, ry), head, font=font(14, bold=True), fill=MUTED)
    ry += 28
    for i, e in enumerate(entries):
        if i == len(entries) - 1:
            d.rounded_rectangle([48, ry - 4, W - 48, ry + 24], 6, fill=(255, 179, 64, 40))
        winner = f"{NAMES[e['winnerBot']]} +{e['profit']}" if e["winner"] else "nobody"
        cells = [f"L{e['leg']} #{e['index'] + 1}", str(e["size"]), str(e["ceiling"]), str(e["cost"]),
                 "pass" if e["bidA"] is None else str(e["bidA"]),
                 "pass" if e["bidB"] is None else str(e["bidB"]),
                 winner, f"{e['capacityA']} / {e['capacityB']}", f"{e['scoreA']} – {e['scoreB']}"]
        for cx, cell in zip(cols, cells):
            colour = GOOD if cell == winner and e["winner"] else (DANGER if cell in ("pass", "nobody") else TEXT)
            d.text((cx, ry), cell, font=font(15, bold=(cell == winner)), fill=colour)
        ry += 22


def shot_arena(data):
    log = data["arena"]
    img, d = canvas("Arena")
    y = controls(d, 166, [("Bot A", "Taktik", False), ("Bot B", "Waage", False),
                          ("Seed", "42", False), ("", "New duel", True),
                          ("", "Back", False), ("", "▶ Play", True),
                          ("", "Step", False), ("", "Reset", False)])
    y = duel_head(d, y, log, 12)
    y = seed_line(d, y, log, extra=" · order 12 / 60 revealed")
    log_rows(d, y, log, 12, count=4)
    return img


def shot_replay(data):
    log = data["replay"]
    img, d = canvas("Replay")
    y = controls(d, 166, [("Bot A", "Marge", False), ("Bot B", "Zufall-fix", False),
                          ("Seed", "42", False), ("", "Open replay", True),
                          ("", "← Prev order", False), ("", "Next order →", False)])
    y = seed_line(d, y, log, big=True)
    y = duel_head(d, y, log, 14)
    entry = flat(log)[13]
    panel(d, [36, y, W - 36, H - 30])
    d.text((58, y + 16), f"Leg {entry['leg']}, order {entry['index'] + 1}: why "
           + (f"{NAMES[entry['winnerBot']]} won" if entry["winner"] else "nobody won"),
           font=font(21, bold=True), fill=TEXT)
    seat_a = NAMES[log["legs"][entry["leg"] - 1]["seatA"]]
    seat_b = NAMES[log["legs"][entry["leg"] - 1]["seatB"]]
    lines = [
        f"Order: size {entry['size']}, ceiling {entry['ceiling']}, cost {entry['cost']}.  "
        f"{seat_a} (seat A) bid {entry['bidA'] if entry['bidA'] is not None else 'pass'} ({entry['noteA']});  "
        f"{seat_b} (seat B) bid {entry['bidB'] if entry['bidB'] is not None else 'pass'} ({entry['noteB']}).",
        f"{entry['reason']}.",
        f"Capacity after: A {entry['capacityA']}, B {entry['capacityB']}.  "
        f"Leg score: {entry['scoreA']} – {entry['scoreB']}.  "
        f"Same seed + same bots = identical log, identical hash.",
    ]
    ly = y + 54
    for line in lines:
        d.text((58, ly), line, font=font(16), fill=MUTED)
        ly += 26
    return img


def table(d, x, y, widths, heads, rows, row_h=34, highlight_first=False):
    cx = x
    for w, head in zip(widths, heads):
        d.text((cx, y), head, font=font(15, bold=True), fill=MUTED)
        cx += w
    y += 30
    d.line([x, y - 6, x + sum(widths), y - 6], fill=LINE, width=2)
    for r, row in enumerate(rows):
        if highlight_first and r == 0:
            d.rounded_rectangle([x - 10, y - 4, x + sum(widths), y + row_h - 6], 6, fill=(255, 179, 64, 36))
        cx = x
        for w, cell in zip(widths, row):
            d.text((cx, y), str(cell), font=font(16, bold=(r == 0 and highlight_first)), fill=TEXT)
            cx += w
        y += row_h
    return y


def shot_leaderboard(data):
    league = data["league"]
    img, d = canvas("Leaderboard")
    y = controls(d, 166, [("League seed", "2026", False), ("", "Run round-robin", True),
                          ("", "Every pair twice, both seat orders · win 3, draw 1", False)])
    panel(d, [36, y, W - 36, y + 292])
    d.text((58, y + 16), "League table — all built-in bots, round-robin", font=font(21, bold=True), fill=TEXT)
    rows = [[i + 1, f"{r['name']}  ({TAGLINES[r['bot']]})", r["played"], r["won"], r["drawn"], r["lost"],
             r["points"], f"{r['avgScore']:.1f}", r["scoreFor"], r["scoreAgainst"]]
            for i, r in enumerate(league["table"])]
    table(d, 58, y + 58, [44, 400, 110, 60, 60, 60, 100, 130, 90, 110],
          ["#", "Bot", "Played", "W", "D", "L", "Points", "Avg score", "For", "Against"],
          rows, row_h=40, highlight_first=True)
    y += 308
    panel(d, [36, y, W - 36, H - 30])
    d.text((58, y + 16), "Fixtures (first 4 of 20) — each with its seed and log hash",
           font=font(19, bold=True), fill=TEXT)
    rows = [[NAMES[f["a"]], NAMES[f["b"]], f["seed"], f"{f['scoreA']} – {f['scoreB']}",
             NAMES[f["winner"]] if f["winner"] else "Draw", f["hash"]]
            for f in league["fixtures"][:4]]
    table(d, 58, y + 54, [210, 210, 110, 150, 190, 220],
          ["Seat A bot", "Seat B bot", "Seed", "Score", "Winner", "Log hash"], rows, row_h=32)
    return img


def shot_compare(data):
    cmp = data["compare"]
    img, d = canvas("Version comparison")
    y = controls(d, 166, [("Version X", "Taktik", False), ("Version Y", "Waage", False),
                          ("Seeds", "7, 42, 99", False), ("", "Compare", True)])
    sx, sy = cmp["summary"]["taktik"], cmp["summary"]["waage"]
    panel(d, [36, y, W - 36, y + 118])
    d.text((58, y + 16), "Taktik (X) vs Waage (Y) — same 3 opponents, same seeds",
           font=font(22, bold=True), fill=TEXT)
    diff = cmp["diff"]
    d.text((58, y + 56),
           f"Opponents: Sprint, Marge, Zufall-fix · seeds 7, 42, 99 · {len(cmp['matches'])} duels each.   "
           f"X scored {sx['score']} ({sx['won']}W {sx['drawn']}D {sx['lost']}L),   "
           f"Y scored {sy['score']} ({sy['won']}W {sy['drawn']}D {sy['lost']}L).",
           font=font(17), fill=MUTED)
    d.text((58, y + 86),
           f"Difference X − Y: {'+' if diff > 0 else ''}{diff} points · "
           f"{len(cmp['changedOrders'])} of {len(cmp['matches']) * 60} orders changed outcome.",
           font=font(18, bold=True), fill=GOOD if diff >= 0 else DANGER)
    y += 134
    panel(d, [36, y, W - 36, y + 338])
    d.text((58, y + 14), "Head-to-head against the same opponents, same seeds",
           font=font(20, bold=True), fill=TEXT)
    rows = [[NAMES[m["opponent"]], m["seed"], f"{m['xScore']} – {m['xAgainst']}",
             f"{m['yScore']} – {m['yAgainst']}", f"{'+' if m['diff'] > 0 else ''}{m['diff']}",
             m["xHash"], m["yHash"]] for m in cmp["matches"]]
    table(d, 58, y + 52, [190, 90, 170, 170, 130, 200, 200],
          ["Opponent", "Seed", "X score", "Y score", "Diff X−Y", "X log hash", "Y log hash"],
          rows, row_h=26)
    y += 352
    panel(d, [36, y, W - 36, H - 30])
    d.text((58, y + 14),
           "Developer: a bot is bid(state) → integer bid or null · JSON export / import of the full duel log, hash re-checked.",
           font=font(16, bold=True), fill=TEAL)
    return img


def main():
    data = engine_data()
    shots = [("1-arena.png", shot_arena), ("2-replay.png", shot_replay),
             ("3-leaderboard.png", shot_leaderboard), ("4-compare.png", shot_compare)]
    out_dir = ROOT / "screenshots"
    out_dir.mkdir(exist_ok=True)
    for name, draw in shots:
        img = draw(data)
        path = out_dir / name
        img.save(path, optimize=True)
        print(f"{name}: {img.width}x{img.height}, {path.stat().st_size} bytes")
    print("arena seed/hash:", data["arena"]["seed"], data["arena"]["hash"], data["arena"]["result"])
    print("replay seed/hash:", data["replay"]["seed"], data["replay"]["hash"], data["replay"]["result"])


if __name__ == "__main__":
    sys.exit(main())
