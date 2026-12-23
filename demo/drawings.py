"""Draws the sample team's files (a pier plan, a section and a tide chart) as SVG.
Everything here is made up: there is no real pier at these levels."""
import math
from pathlib import Path

OUT = Path(__file__).parent / "content"
SLATE, LINE, PALE, GOLD, PLUM, PAPER, INK, MUTED = "#22303F", "#DCE4EC", "#7F93A6", "#E9C987", "#C98AAE", "#FBF8F3", "#1D2430", "#6B7482"
MONO = 'font-family="Geist Mono, monospace" font-weight="500"'


def svg(w, h, bg, body):
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}"><rect width="{w}" height="{h}" fill="{bg}"/>{body}</svg>'


def t(x, y, s, size=14, fill=LINE, anchor="start"):
    return f'<text x="{x}" y="{y}" font-size="{size}" fill="{fill}" text-anchor="{anchor}" {MONO}>{s}</text>'


def line(x1, y1, x2, y2, c=LINE, w=1.5, dash=""):
    d = f' stroke-dasharray="{dash}"' if dash else ""
    return f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{c}" stroke-width="{w}"{d}/>'


def rect(x, y, w, h, fill="none", c=None, sw=1.5):
    s = f' stroke="{c}" stroke-width="{sw}"' if c else ""
    return f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" fill="{fill}"{s}/>'


def plan():
    b = ""
    for i in range(9):  # sea-bed contours
        pts = " ".join(f"{x},{120 + i * 62 + 26 * math.sin(x / 150 + i * 0.7) + 12 * math.sin(x / 47 + i):.1f}" for x in range(0, 1201, 20))
        b += f'<polyline points="{pts}" fill="none" stroke="{PALE}" stroke-opacity=".45" stroke-width="1.2"/>'
    b += rect(0, 0, 176, 800, "#2F4154") + line(176, 0, 176, 800, LINE, 2.5)  # quay
    for y in range(20, 800, 28):
        b += line(150, y, 176, y - 22, PALE, 1)
    b += rect(176, 316, 770, 132, "#2A3A4C", LINE, 2.5)  # deck
    b += rect(946, 246, 118, 272, "#2A3A4C", LINE, 2.5)  # pier head
    for i in range(1, 16):
        b += line(176 + i * 48, 316, 176 + i * 48, 448, PALE, 1)
    for i in range(1, 6):
        b += line(946, 246 + i * 45.3, 1064, 246 + i * 45.3, PALE, 1)
    for i in range(8):  # pile caps
        for y in (334, 430):
            x = 224 + i * 96
            hot = i == 4 and y == 430
            b += rect(x - 9, y - 9, 18, 18, PLUM if hot else SLATE, PLUM if hot else LINE, 2)
    b += line(608, 439, 660, 560, PLUM, 1.5) + line(660, 560, 836, 560, PLUM, 1.5)
    b += t(668, 550, "PILE C5: CRACK 0.3 mm", 15, "#F0C3DB")
    b += rect(700, 348, 74, 68, "none", GOLD, 2) + line(700, 348, 774, 416, GOLD) + line(774, 348, 700, 416, GOLD)
    b += f'<circle cx="737" cy="382" r="150" fill="none" stroke="{GOLD}" stroke-width="1.5" stroke-dasharray="8 7"/>'
    b += t(737, 222, "CRANE, 18 m REACH", 15, GOLD, "middle")
    b += line(176, 640, 1064, 640) + line(176, 628, 176, 652) + line(1064, 628, 1064, 652) + rect(560, 624, 120, 30, SLATE) + t(620, 646, "74.0 m", 17, LINE, "middle")
    b += line(1112, 246, 1112, 518) + line(1100, 246, 1124, 246) + line(1100, 518, 1124, 518) + t(1124, 388, "22.6", 15)
    for i, n in enumerate("12345678"):
        x = 224 + i * 96
        b += line(x, 270, x, 316, PALE, 1, "4 4") + rect(x - 13, 244, 26, 26, SLATE, PALE, 1.2) + t(x, 262, n, 14, LINE, "middle")
    b += t(28, 60, "QUAY", 17) + t(28, 84, "+4.20 m", 14, PALE)
    b += line(60, 120, 60, 176, LINE, 2) + f'<path d="M60 104L50 128H70Z" fill="{LINE}"/>' + t(60, 198, "N", 16, LINE, "middle")
    b += rect(820, 690, 380, 110, "#1B2733", LINE, 1.5) + line(820, 726, 1200, 726, PALE, 1) + t(836, 714, "TIDEWATER STUDIO", 15) + t(836, 750, "PIER 7, DECK AND PILES", 15) + t(836, 778, "A-104  REV C  1:200", 14, PALE)
    return svg(1200, 800, SLATE, b)


def section():
    b = ""
    b += rect(0, 470, 1200, 330, "#E7EDF1")
    pts = "0,650 " + " ".join(f"{x},{650 + 34 * math.sin(x / 210) + 7 * math.sin(x / 40):.1f}" for x in range(0, 1201, 20)) + " 1200,800 0,800"
    b += f'<polygon points="{pts}" fill="#D9CDBB"/>'
    b += rect(0, 236, 210, 564, "#D5CFC5", INK, 2)
    for y in range(250, 800, 26):
        b += line(0, y + 26, 34, y, "#A79F92", 1) + line(180, y + 26, 210, y, "#A79F92", 1)
    b += rect(210, 236, 880, 34, "#FFFFFF", INK, 2.5) + rect(210, 270, 880, 14, "#D5CFC5", INK, 1.5)
    for i in range(8):
        x = 290 + i * 108
        hot = i == 4
        b += rect(x - 26, 284, 52, 26, "#FFFFFF", INK, 2) + rect(x - 11, 310, 22, 420, "#F1E1EA" if hot else "#FFFFFF", "#8A4A70" if hot else INK, 2.5 if hot else 2)
        b += t(x, 768, f"C{i + 1}", 15, INK, "middle")
    b += line(210, 470, 1200, 470, "#4B6C86", 2) + t(1188, 460, "HIGH WATER +3.1", 15, "#36546C", "end")
    b += line(210, 590, 1200, 590, "#4B6C86", 2, "10 8") + t(1188, 582, "LOW WATER +0.6", 15, "#36546C", "end")
    b += line(733, 520, 800, 410, "#8A4A70", 2) + rect(800, 384, 150, 34, PAPER, "#8A4A70", 2) + t(814, 406, "GROUT C5 HERE", 15, "#8A4A70")
    b += line(650, 236, 650, 80, INK, 4) + line(650, 88, 930, 88, INK, 4) + line(650, 80, 560, 110, INK, 2) + line(880, 88, 880, 180, INK, 1.5) + rect(862, 180, 36, 24, GOLD, INK, 2) + rect(612, 204, 76, 32, "#FFFFFF", INK, 2.5)
    b += t(28, 218, "QUAY +4.20", 15, INK) + t(28, 40, "PIER 7, SECTION B", 20, INK) + t(28, 66, "A-112  REV A  1:100", 15, MUTED)
    return svg(1200, 800, PAPER, b)


def tide():
    b = ""
    x0, x1, y0, y1 = 90, 1150, 110, 660
    X = lambda h: x0 + (x1 - x0) * h / 24
    Y = lambda m: y1 - (y1 - y0) * m / 4
    level = lambda h: 1.85 + 1.25 * math.cos((h - 1.7) / 12.42 * 2 * math.pi)
    b += rect(X(6.67), y0, X(9.17) - X(6.67), y1 - y0, "#F3E3B9") + t(X(7.92), y0 - 14, "06:40 TO 09:10", 16, INK, "middle")
    for m in range(5):
        b += line(x0, Y(m), x1, Y(m), "#DED7CB", 1.2) + t(x0 - 14, Y(m) + 5, f"{m} m", 15, MUTED, "end")
    for h in range(0, 25, 3):
        b += t(X(h), y1 + 32, f"{h:02d}:00", 15, MUTED, "middle")
    b += line(x0, Y(1.2), x1, Y(1.2), INK, 1.5, "8 7") + t(X(14.1), Y(1.2) - 10, "RAMP FLOODS ABOVE 1.2 m", 15, INK, "middle")
    pts = " ".join(f"{X(h / 10):.1f},{Y(level(h / 10)):.1f}" for h in range(0, 241))
    b += f'<polyline points="{pts}" fill="none" stroke="#36546C" stroke-width="4"/>'
    b += t(28, 44, "TIDE AT PIER 7, THURSDAY", 20, INK)
    return svg(1200, 740, PAPER, b)


OUT.mkdir(exist_ok=True)
for name, make in {"pier-7-plan": plan, "pier-7-section": section, "tide-thursday": tide}.items():
    (OUT / f"{name}.svg").write_text(make(), encoding="utf8", newline="\n")
