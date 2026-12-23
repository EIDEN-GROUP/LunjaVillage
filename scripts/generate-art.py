#!/usr/bin/env python3
"""Generate the owned 'Atlantic poster' illustration series for the Lunja Village website.

Every image is a hand-built SVG scene using a shared palette and film-grain filter.
No external assets, no licensing strings attached. Run: python3 scripts/generate-art.py
"""
import os, math

OUT = os.path.join(os.path.dirname(__file__), "..", "apps", "website", "public", "images")
os.makedirs(OUT, exist_ok=True)

NAVY = "#0f1b37"; NAVY2 = "#172a52"; DEEP = "#134a63"; TEAL = "#1c7f8c"; SKY = "#c2deef"
SAND = "#f4e7d0"; CREAM = "#fbf7ef"; CLAY = "#b45a46"; TERRACOTTA = "#d07a58"; SUN = "#f6c56b"; SUN2 = "#f3a65a"
PALM = "#1e5a47"; PALM2 = "#2c7a5f"; WHITE = "#fdfaf4"; ROOF = "#b85c3f"; WIN = "#2a4a6b"

GRAIN = '''<filter id="grain" x="0" y="0" width="100%" height="100%">
  <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch" result="n"/>
  <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.09 0"/>
  <feComposite operator="over" in2="SourceGraphic"/>
</filter>'''

def lin(id_, x1, y1, x2, y2, stops):
    s = "".join(f'<stop offset="{o}" stop-color="{c}" stop-opacity="{a}"/>' for o, c, a in stops)
    return f'<linearGradient id="{id_}" x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}">{s}</linearGradient>'

def rad(id_, cx, cy, r, stops):
    s = "".join(f'<stop offset="{o}" stop-color="{c}" stop-opacity="{a}"/>' for o, c, a in stops)
    return f'<radialGradient id="{id_}" cx="{cx}" cy="{cy}" r="{r}">{s}</radialGradient>'

class Scene:
    def __init__(self, w=1200, h=900, sky_top=NAVY, sky_mid="#2d4a7a", sky_low=SUN2, horizon=0.58):
        self.w, self.h = w, h
        self.defs = [GRAIN]
        self.body = []
        self.horizon = int(h * horizon)
        self.defs.append(lin("sky", 0, 0, 0, 1, [(0, sky_top, 1), (0.55, sky_mid, 1), (1, sky_low, 1)]))
        self.body.append(f'<rect width="{w}" height="{h}" fill="url(#sky)"/>')

    def sun(self, cx, cy, r, glow=3.2):
        self.defs.append(rad("glow", 0.5, 0.5, 0.5, [(0, SUN, 0.75), (0.35, SUN2, 0.35), (1, SUN2, 0)]))
        self.body.append(f'<circle cx="{cx}" cy="{cy}" r="{r*glow}" fill="url(#glow)"/>')
        self.body.append(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{SUN}"/>')

    def sea(self, top_color="#1b5a78", bottom_color="#0e3350", waves=22, opacity=0.35):
        y = self.horizon; hgt = self.h - y
        gid = f"sea{len(self.defs)}"
        self.defs.append(lin(gid, 0, 0, 0, 1, [(0, top_color, 1), (1, bottom_color, 1)]))
        self.body.append(f'<rect x="0" y="{y}" width="{self.w}" height="{hgt}" fill="url(#{gid})"/>')
        # sun reflection
        self.body.append(f'<rect x="{self.w*0.3:.0f}" y="{y}" width="{self.w*0.4:.0f}" height="{hgt}" fill="{SUN}" opacity="0.06"/>')
        for i in range(waves):
            fy = y + (i + 1) / waves * hgt
            wl = self.w * (0.10 + 0.35 * (i / waves))
            x0 = (self.w * 0.5) + math.sin(i * 1.7) * self.w * 0.33 - wl / 2
            op = opacity * (0.4 + 0.6 * math.sin(i * 0.9) ** 2)
            self.body.append(f'<path d="M{x0:.0f} {fy:.0f} q{wl/4:.0f} {-6 - i*0.3:.1f} {wl/2:.0f} 0 t{wl/2:.0f} 0" fill="none" stroke="{SKY}" stroke-width="{2 + i*0.12:.1f}" stroke-linecap="round" opacity="{op:.2f}"/>')

    def hill(self, pts, color, opacity=1.0, ridge=None):
        # pts: list of (x,y) control points smoothed via catmull-rom-ish cubic
        d = f"M{pts[0][0]} {pts[0][1]}"
        for i in range(1, len(pts)):
            x0, y0 = pts[i-1]; x1, y1 = pts[i]
            cx = (x0 + x1) / 2
            d += f" C{cx} {y0} {cx} {y1} {x1} {y1}"
        d += f" L{self.w} {self.h} L0 {self.h} Z"
        self.body.append(f'<path d="{d}" fill="{color}" opacity="{opacity}"/>')

    def palm(self, x, y, h=150, color=PALM, lean=14, scale=1.0):
        s = scale
        # trunk
        self.body.append(f'<path d="M{x} {y} C{x+lean*0.2*s} {y-h*0.45*s} {x+lean*0.7*s} {y-h*0.8*s} {x+lean*s} {y-h*s}" fill="none" stroke="{color}" stroke-width="{7*s:.1f}" stroke-linecap="round"/>')
        tx, ty = x + lean * s, y - h * s
        # fronds
        for ang, ln in [(-165, 70), (-140, 84), (-115, 74), (-70, 78), (-42, 82), (-12, 68), (170, 62), (15, 60)]:
            a = math.radians(ang)
            ex = tx + math.cos(a) * ln * s
            ey = ty + math.sin(a) * ln * s * 0.62 + 12 * s
            mx = tx + math.cos(a) * ln * 0.55 * s
            my = ty + math.sin(a) * ln * 0.55 * s * 0.62 - 14 * s
            self.body.append(f'<path d="M{tx:.1f} {ty:.1f} Q{mx:.1f} {my:.1f} {ex:.1f} {ey:.1f}" fill="none" stroke="{color}" stroke-width="{5.2*s:.1f}" stroke-linecap="round"/>')
        self.body.append(f'<circle cx="{tx:.1f}" cy="{ty:.1f}" r="{5.5*s:.1f}" fill="{color}"/>')

    def bungalow(self, x, y, w=190, h=110, roof=ROOF, wall=WHITE, accent=CLAY, door=True, awning=True, win=True):
        # side wall for depth
        self.body.append(f'<polygon points="{x+w} {y} {x+w+34} {y-22} {x+w+34} {y-h-22} {x+w} {y-h}" fill="#e6dccb"/>')
        self.body.append(f'<rect x="{x}" y="{y-h}" width="{w}" height="{h}" fill="{wall}"/>')
        # roof (low Moroccan pitched)
        self.body.append(f'<polygon points="{x-18},{y-h} {x+w/2},{y-h-52} {x+w+18},{y-h}" fill="{roof}"/>')
        self.body.append(f'<polygon points="{x+w+18},{y-h} {x+w/2},{y-h-52} {x+w+52},{y-h-44} {x+w+34},{y-h}" fill="#9c4a31"/>')
        if win:
            self.body.append(f'<rect x="{x+w*0.14:.0f}" y="{y-h*0.72:.0f}" width="{w*0.2:.0f}" height="{h*0.3:.0f}" rx="3" fill="{WIN}"/>')
            self.body.append(f'<rect x="{x+w*0.66:.0f}" y="{y-h*0.72:.0f}" width="{w*0.2:.0f}" height="{h*0.3:.0f}" rx="3" fill="{WIN}"/>')
            self.body.append(f'<line x1="{x+w*0.24:.0f}" y1="{y-h*0.72:.0f}" x2="{x+w*0.24:.0f}" y2="{y-h*0.42:.0f}" stroke="{wall}" stroke-width="3"/>')
            self.body.append(f'<line x1="{x+w*0.76:.0f}" y1="{y-h*0.72:.0f}" x2="{x+w*0.76:.0f}" y2="{y-h*0.42:.0f}" stroke="{wall}" stroke-width="3"/>')
        if door:
            self.body.append(f'<rect x="{x+w*0.42:.0f}" y="{y-h*0.52:.0f}" width="{w*0.17:.0f}" height="{h*0.52:.0f}" rx="{w*0.08:.0f}" fill="{accent}"/>')
        if awning:
            self.body.append(f'<polygon points="{x-10},{y-h*0.34:.0f} {x+w+10},{y-h*0.34:.0f} {x+w+24},{y-h*0.24:.0f} {x-24},{y-h*0.24:.0f}" fill="{accent}" opacity="0.92"/>')
            self.body.append(f'<line x1="{x-24}" y1="{y-h*0.24:.0f}" x2="{x-14}" y2="{y}" stroke="{NAVY}" stroke-width="3" opacity="0.55"/>')

    def apartment(self, x, y, w=250, h=170, floors=2, bays=3, wall="#f0e2cb", accent="#2f5d8a", roof=ROOF):
        self.body.append(f'<polygon points="{x+w} {y} {x+w+40} {y-22} {x+w+40} {y-h-22} {x+w} {y-h}" fill="#d9cdb9"/>')
        self.body.append(f'<rect x="{x}" y="{y-h}" width="{w}" height="{h}" fill="{wall}"/>')
        self.body.append(f'<rect x="{x-8}" y="{y-h-14}" width="{w+16}" height="16" fill="{roof}"/>')
        fh = h / floors
        for f in range(floors):
            fy = y - h + f * fh
            # balcony slab
            self.body.append(f'<rect x="{x-10}" y="{fy+fh-10}" width="{w+20}" height="8" fill="#ffffff" opacity="0.9"/>')
            for b in range(bays):
                bw = w / bays
                bx = x + b * bw + bw * 0.2
                self.body.append(f'<rect x="{bx:.0f}" y="{fy+fh*0.16:.0f}" width="{bw*0.6:.0f}" height="{fh*0.46:.0f}" rx="4" fill="{WIN}"/>')
                # railing
                self.body.append(f'<rect x="{bx-8:.0f}" y="{fy+fh*0.62:.0f}" width="{bw*0.6+16:.0f}" height="{fh*0.3:.0f}" fill="none" stroke="{accent}" stroke-width="3"/>')
                n = 5
                for k in range(1, n):
                    rx = bx - 8 + (bw * 0.6 + 16) * k / n
                    self.body.append(f'<line x1="{rx:.0f}" y1="{fy+fh*0.62:.0f}" x2="{rx:.0f}" y2="{fy+fh*0.92:.0f}" stroke="{accent}" stroke-width="2"/>')

    def parasol(self, x, y, r=52, color=CLAY, pole=NAVY):
        self.body.append(f'<line x1="{x}" y1="{y-r*0.9}" x2="{x}" y2="{y+10}" stroke="{pole}" stroke-width="4"/>')
        self.body.append(f'<path d="M{x-r} {y-r*0.72} Q{x} {y-r*1.9} {x+r} {y-r*0.72} Q{x+r*0.5} {y-r*1.02} {x} {y-r*0.72} Q{x-r*0.5} {y-r*1.02} {x-r} {y-r*0.72} Z" fill="{color}"/>')

    def lounger(self, x, y, s=1.0, color=WHITE, cushion=TERRACOTTA):
        self.body.append(f'<rect x="{x}" y="{y-10*s}" width="{64*s}" height="{8*s}" rx="{4*s}" fill="{color}"/>')
        self.body.append(f'<rect x="{x+2*s}" y="{y-20*s}" width="{52*s}" height="{9*s}" rx="{4*s}" fill="{cushion}" transform="rotate(-8 {x+4*s} {y-12*s})"/>')
        self.body.append(f'<line x1="{x+8*s}" y1="{y}" x2="{x+8*s}" y2="{y+12*s}" stroke="{color}" stroke-width="{3*s}"/>')
        self.body.append(f'<line x1="{x+56*s}" y1="{y}" x2="{x+56*s}" y2="{y+12*s}" stroke="{color}" stroke-width="{3*s}"/>')

    def arch_window(self, x, y, w, h, fill="#7fb4d6", frame=WHITE, stroke=6):
        # Moorish keyhole arch
        r = w / 2
        d = f"M{x} {y+h} L{x} {y+r*0.9} A{r} {r} 0 0 1 {x+w} {y+r*0.9} L{x+w} {y+h} Z"
        self.body.append(f'<path d="{d}" fill="{fill}" stroke="{frame}" stroke-width="{stroke}"/>')

    def finish(self, grain=True, vignette=True):
        w, h = self.w, self.h
        if vignette:
            self.defs.append(rad("vig", 0.5, 0.48, 0.75, [(0, "#000", 0), (0.72, "#000", 0), (1, "#000", 0.34)]))
            self.body.append(f'<rect width="{w}" height="{h}" fill="url(#vig)"/>')
        filt = ' filter="url(#grain)"' if grain else ''
        svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img">
<defs>{''.join(self.defs)}</defs>
{''.join(self.body)}
{f'<rect width="{w}" height="{h}" filter="url(#grain)" opacity="0.9" fill="none"/>' if grain else ''}
</svg>'''
        return svg


def save(name, svg):
    p = os.path.join(OUT, name)
    with open(p, "w", encoding="utf-8") as f:
        f.write(svg)
    print("wrote", name, len(svg) // 1024, "KB")


# ───────────────────────── scenes ─────────────────────────

def hero():
    s = Scene(1600, 900, NAVY, "#31518a", "#f4a65e", 0.52)
    s.sun(1120, 300, 78)
    s.sea("#1f6382", "#0d304c", 26)
    # far headland
    s.hill([(0, 300), (160, 330), (300, 380), (420, 405), (520, 470)], "#1b2f57")
    # mid hillside with village
    s.hill([(0, 420), (180, 410), (360, 440), (560, 480), (780, 470), (980, 520), (1160, 585), (1360, 645), (1600, 680)], "#24503f")
    s.hill([(0, 520), (200, 510), (420, 540), (640, 580), (880, 590), (1120, 640), (1360, 700), (1600, 740)], "#2a6049")
    # terraced village rows following the hillside
    for ri, (ry, sc) in enumerate([(486, 0.78), (528, 0.9), (576, 1.02), (628, 1.16), (686, 1.3)]):
        x = 600 + (ri % 2) * 46
        while x < 1580:
            bw = 100 * sc; bh = 56 * sc
            s.bungalow(int(x), int(ry), int(bw), int(bh), roof=ROOF if (ri + int(x)) % 3 else "#a34d34", awning=False, door=False, win=True)
            x += bw + 34 * sc + ri * 6
    # foreground palms left
    s.palm(70, 900, 330, "#173f4a", 30, 1.35)
    s.palm(180, 900, 250, "#1b4a52", -20, 1.15)
    s.palm(1480, 900, 300, "#173f4a", -26, 1.3)
    # foreground pool
    s.body.append(f'<path d="M300 800 Q520 740 820 770 T1330 790 Q1420 830 1300 860 Q900 900 520 872 Q330 848 300 800 Z" fill="#39a7b8"/>')
    s.body.append(f'<path d="M340 805 Q560 760 820 786 T1260 804" fill="none" stroke="#bfe9ee" stroke-width="5" stroke-linecap="round" opacity="0.55"/>')
    s.body.append(f'<path d="M420 842 Q720 860 1080 838" fill="none" stroke="#bfe9ee" stroke-width="4" stroke-linecap="round" opacity="0.4"/>')
    # sandstone deck
    s.body.append(f'<path d="M240 812 Q420 760 520 780 L520 900 L240 900 Z" fill="#e9d6b8" opacity="0.9"/>')
    for i, lx in enumerate([300, 380, 462]):
        s.lounger(lx, 858, 1.05)
    s.body.append(f'<path d="M1310 800 Q1450 770 1600 810 L1600 900 L1300 900 Z" fill="#e9d6b8" opacity="0.85"/>')
    s.parasol(1450, 880, 40, CLAY)
    return s.finish()


def bungalow_garden():
    s = Scene(1200, 900, "#1d3a6b", "#4c77a8", "#f3bd86", 0.5)
    s.sun(930, 250, 58)
    s.sea("#1e5d7a", "#123a52", 14, 0.22)
    s.hill([(0, 470), (140, 440), (300, 470), (480, 520), (700, 540), (900, 560), (1200, 590)], "#2c7a5f", 0.95)
    # bungalow
    s.bungalow(340, 690, 430, 200, roof=ROOF, wall=WHITE, accent=CLAY, awning=True)
    # lawn
    s.hill([(0, 700), (220, 682), (520, 700), (820, 680), (1200, 700)], "#3f9370")
    s.hill([(0, 790), (300, 770), (700, 790), (1200, 772)], "#2f7d5f")
    # path
    s.body.append(f'<path d="M520 900 Q560 800 590 700 L650 700 Q660 800 720 900 Z" fill="#e9d6b8" opacity="0.85"/>')
    # palms & shrubs
    s.palm(90, 760, 280, PALM, 22, 1.2)
    s.palm(1080, 780, 250, PALM2, -18, 1.05)
    for cx, cy, r in [(250, 760, 46), (900, 748, 52), (990, 780, 36), (170, 800, 40)]:
        s.body.append(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="#2f7d5f"/>')
        s.body.append(f'<circle cx="{cx-14}" cy="{cy-12}" r="{r*0.55:.0f}" fill="{CLAY}" opacity="0.85"/>')
    s.lounger(820, 850, 1.3)
    s.parasol(960, 860, 58, CLAY)
    return s.finish()


def bungalow_pool():
    s = Scene(1200, 900, "#143f78", "#3f7fb3", "#f5c995", 0.44)
    s.sun(980, 210, 54)
    s.sea("#1f6684", "#0e3a55", 10, 0.2)
    s.hill([(0, 400), (200, 380), (420, 410), (640, 450), (900, 470), (1200, 500)], "#2a7a5f")
    s.bungalow(300, 520, 380, 150, roof=ROOF, wall=WHITE, accent=CLAY, awning=False)
    s.palm(100, 640, 260, PALM, 20, 1.1)
    s.palm(1050, 660, 240, PALM, -18, 1.05)
    # deck
    s.body.append(f'<rect x="0" y="520" width="1200" height="380" fill="#ecdcc2"/>')
    # pool
    s.body.append(f'<path d="M140 650 Q150 600 260 600 L960 600 Q1070 600 1080 660 L1080 830 Q1070 890 960 890 L240 890 Q130 890 130 820 Z" fill="#2f9fb5"/>')
    s.body.append(f'<path d="M190 665 Q600 640 1030 665" fill="none" stroke="#c9eef2" stroke-width="6" stroke-linecap="round" opacity="0.6"/>')
    s.body.append(f'<path d="M220 760 Q600 790 1000 760" fill="none" stroke="#c9eef2" stroke-width="5" stroke-linecap="round" opacity="0.4"/>')
    s.body.append(f'<path d="M300 830 Q600 850 920 830" fill="none" stroke="#c9eef2" stroke-width="4" stroke-linecap="round" opacity="0.3"/>')
    for lx in [210, 890, 980]:
        s.lounger(lx, 630, 1.0, WHITE, TERRACOTTA)
    s.parasol(300, 585, 46, WHITE)
    s.parasol(820, 585, 46, CLAY)
    return s.finish()


def bungalow_sea():
    s = Scene(1200, 900, "#132c5c", "#3d5f99", "#f29d5b", 0.5)
    s.sun(840, 330, 86)
    s.sea("#1c5b7d", "#0c2c47", 22, 0.42)
    s.hill([(0, 520), (200, 500), (420, 540), (560, 600), (640, 700), (640, 900), (0, 900)], "#2b6a58")
    # terrace of the bungalow on the cliff (right-bottom)
    s.body.append(f'<path d="M560 700 L1200 660 L1200 900 L520 900 Z" fill="#ead9bd"/>')
    s.body.append(f'<path d="M560 700 L1200 660" stroke="{WHITE}" stroke-width="10" stroke-linecap="round"/>')
    # railing posts
    for rx in range(600, 1200, 60):
        s.body.append(f'<line x1="{rx}" y1="{700 - (rx-560)*0.0625:.0f}" x2="{rx}" y2="{660 - (rx-560)*0.0625:.0f}" stroke="{NAVY}" stroke-width="4" opacity="0.6"/>')
    # outdoor sofa facing sea
    sx, sy = 700, 790
    s.body.append(f'<rect x="{sx}" y="{sy}" width="300" height="70" rx="14" fill="{WHITE}"/>')
    s.body.append(f'<rect x="{sx+10}" y="{sy-34}" width="280" height="52" rx="14" fill="#f2e6d2"/>')
    for i, c in enumerate([CLAY, "#2a5d7a", TERRACOTTA]):
        s.body.append(f'<rect x="{sx+32+i*86}" y="{sy-28}" width="64" height="42" rx="9" fill="{c}"/>')
    # low table with tea
    s.body.append(f'<rect x="{sx+70}" y="{sy+78}" width="150" height="14" rx="7" fill="#8a5a3c"/>')
    s.body.append(f'<rect x="{sx+96}" y="{sy+62}" width="24" height="22" rx="5" fill="{SUN}"/>')
    # plants
    s.palm(140, 860, 300, PALM, 26, 1.25)
    s.palm(300, 900, 190, PALM2, -14, 0.9)
    for cx, cy, r in [(1080, 760, 46), (1140, 800, 34)]:
        s.body.append(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="#2c7a5f"/>')
    return s.finish()


def apartment_garden():
    s = Scene(1200, 900, "#173a6d", "#4a78ad", "#f4c08a", 0.46)
    s.sun(950, 220, 52)
    s.sea("#1f6482", "#0f3a55", 10, 0.2)
    s.hill([(0, 440), (220, 420), (480, 450), (760, 480), (1000, 500), (1200, 510)], "#2a7359")
    s.apartment(250, 640, 520, 260, floors=2, bays=4, wall="#f1e3cc", accent="#2f5d8a", roof=ROOF)
    s.apartment(80, 700, 210, 150, floors=1, bays=2, wall="#eadbc4", accent="#2f5d8a", roof="#a34d34")
    s.hill([(0, 690), (260, 668), (600, 690), (900, 672), (1200, 690)], "#3b8f6c")
    s.hill([(0, 790), (340, 772), (760, 790), (1200, 770)], "#2d7a5d")
    s.body.append(f'<path d="M660 900 Q690 790 720 690 L790 690 Q800 790 850 900 Z" fill="#ead7b9" opacity="0.9"/>')
    s.palm(960, 760, 280, PALM, 24, 1.2)
    s.palm(1080, 800, 230, PALM2, -16, 1.0)
    s.palm(30, 760, 250, PALM, 22, 1.05)
    for cx, cy, r in [(520, 760, 40), (590, 790, 30), (900, 760, 44)]:
        s.body.append(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="#2f7d5f"/>')
        s.body.append(f'<circle cx="{cx-10}" cy="{cy-10}" r="{r*0.5:.0f}" fill="{SUN}" opacity="0.9"/>')
    return s.finish()


def apartment_sea():
    s = Scene(1200, 900, "#122a58", "#3d5d96", "#f4a55f", 0.48)
    s.sun(790, 340, 76)
    s.sea("#1d5d80", "#0c2d49", 24, 0.42)
    # balcony framing: wall right and arch opening
    s.body.append(f'<path d="M0 0 L0 900 L120 900 L120 60 L1200 60 L1200 900 L1200 0 Z" fill="#f4e9d7"/>')
    # arch opening cut-out left/bottom
    s.body.append(f'<path d="M0 0 L120 0 L120 900 L0 900 Z" fill="#f4e9d7"/>')
    s.body.append(f'<path d="M120 0 L1200 0 L1200 110 L120 110 Z" fill="#f4e9d7"/>')
    # arch silhouette on the opening (Moorish)
    s.body.append(f'<path d="M120 110 Q560 -40 1200 110 L1200 60 L120 60 Z" fill="#e8dac4"/>')
    # railing
    s.body.append(f'<rect x="60" y="700" width="1140" height="16" rx="6" fill="{WHITE}"/>')
    for rx in range(90, 1180, 46):
        s.body.append(f'<line x1="{rx}" y1="716" x2="{rx}" y2="860" stroke="{NAVY}" stroke-width="5" opacity="0.55"/>')
    s.body.append(f'<rect x="60" y="852" width="1140" height="14" rx="6" fill="{WHITE}"/>')
    # floor/terrace
    s.body.append(f'<rect x="0" y="860" width="1200" height="40" fill="#e3d2b8"/>')
    # table with breakfast
    tx, ty = 480, 600
    s.body.append(f'<ellipse cx="{tx+120}" cy="{ty+60}" rx="160" ry="34" fill="#c9a77f"/>')
    s.body.append(f'<rect x="{tx+108}" y="{ty+60}" width="24" height="150" fill="#8a5a3c"/>')
    s.body.append(f'<ellipse cx="{tx+120}" cy="{ty+58}" rx="160" ry="34" fill="#f7efe1"/>')
    # teapot & cups
    s.body.append(f'<path d="M{tx+70} {ty+48} q0 -46 34 -46 q34 0 34 46 z" fill="#c9a24a"/>')
    s.body.append(f'<path d="M{tx+138} {ty+30} q26 -6 30 -26" fill="none" stroke="#c9a24a" stroke-width="7" stroke-linecap="round"/>')
    s.body.append(f'<circle cx="{tx+104}" cy="{ty+4}" r="6" fill="#c9a24a"/>')
    s.body.append(f'<ellipse cx="{tx+50}" cy="{ty+56}" rx="20" ry="8" fill="#ffffff"/>')
    s.body.append(f'<ellipse cx="{tx+200}" cy="{ty+56}" rx="20" ry="8" fill="#ffffff"/>')
    s.body.append(f'<path d="M{tx+176} {ty+46} q0 -22 18 -22 q18 0 18 22 z" fill="{TERRACOTTA}"/>')
    # hanging plant
    s.body.append(f'<line x1="980" y1="0" x2="980" y2="150" stroke="{NAVY}" stroke-width="4"/>')
    s.body.append(f'<circle cx="980" cy="190" r="52" fill="{PALM}"/>')
    s.body.append(f'<circle cx="940" cy="230" r="36" fill="{PALM2}"/>')
    return s.finish()


def bungalow_interior():
    s = Scene(1200, 900, "#f7efe2", "#f4e6d2", "#ecd9bd", 0.62)
    # arch window with sea view (center-left)
    s.body.append(f'<rect x="0" y="0" width="1200" height="900" fill="#f6ecdc"/>')
    # wall panel
    s.body.append(f'<rect x="0" y="700" width="1200" height="200" fill="#e4d2b6"/>')
    # window (arch) with sea & sun
    wx, wy, ww, wh = 150, 120, 300, 440
    s.defs.append(lin("seaview", 0, 0, 0, 1, [(0, "#2f6fa3", 1), (0.55, "#f3b56e", 1), (1, "#1d5f80", 1)]))
    r = ww / 2
    d = f"M{wx} {wy+wh} L{wx} {wy+r} A{r} {r} 0 0 1 {wx+ww} {wy+r} L{wx+ww} {wy+wh} Z"
    s.body.append(f'<clipPath id="winclip"><path d="{d}"/></clipPath>')
    s.body.append(f'<g clip-path="url(#winclip)"><rect x="{wx}" y="{wy}" width="{ww}" height="{wh}" fill="url(#seaview)"/><circle cx="{wx+ww*0.62:.0f}" cy="{wy+250}" r="46" fill="{SUN}"/><rect x="{wx}" y="{wy+300}" width="{ww}" height="{wh-300}" fill="#1d5f80" opacity="0.85"/>')
    for i in range(5):
        s.body.append(f'<path d="M{wx+20} {wy+330+i*24} q60 -10 120 0 t120 0" fill="none" stroke="{SKY}" stroke-width="4" opacity="0.5"/>')
    s.body.append('</g>')
    s.body.append(f'<path d="{d}" fill="none" stroke="{WHITE}" stroke-width="12"/>')
    s.body.append(f'<line x1="{wx+ww/2}" y1="{wy+80}" x2="{wx+ww/2}" y2="{wy+wh}" stroke="{WHITE}" stroke-width="8"/>')
    # plant
    s.palm(560, 720, 190, PALM, 12, 1.0)
    s.body.append(f'<path d="M520 720 h84 l-12 84 h-60 z" fill="{TERRACOTTA}"/>')
    # sofa
    sx, sy = 620, 560
    s.body.append(f'<rect x="{sx}" y="{sy+70}" width="520" height="120" rx="22" fill="#e9dcc8"/>')
    s.body.append(f'<rect x="{sx}" y="{sy}" width="520" height="110" rx="24" fill="#f6ead7"/>')
    s.body.append(f'<rect x="{sx-26}" y="{sy+50}" width="60" height="140" rx="20" fill="#e9dcc8"/>')
    s.body.append(f'<rect x="{sx+486}" y="{sy+50}" width="60" height="140" rx="20" fill="#e9dcc8"/>')
    for i, c in enumerate([CLAY, "#2d5f80", TERRACOTTA, "#e2b25c"]):
        s.body.append(f'<rect x="{sx+40+i*112}" y="{sy+30}" width="92" height="86" rx="14" fill="{c}" transform="rotate({(-6, 4, -3, 5)[i]} {sx+86+i*112} {sy+70})"/>')
    # tv on wall
    s.body.append(f'<rect x="{sx+150}" y="150" width="250" height="150" rx="10" fill="{NAVY}"/>')
    s.body.append(f'<rect x="{sx+162}" y="162" width="226" height="126" rx="6" fill="#26456b"/>')
    # rug
    s.body.append(f'<ellipse cx="740" cy="820" rx="380" ry="58" fill="{CLAY}" opacity="0.85"/>')
    s.body.append(f'<ellipse cx="740" cy="820" rx="300" ry="42" fill="none" stroke="{SAND}" stroke-width="8" stroke-dasharray="26 16" opacity="0.8"/>')
    # coffee table
    s.body.append(f'<rect x="700" y="720" width="230" height="18" rx="9" fill="#8a5a3c"/>')
    s.body.append(f'<rect x="730" y="738" width="14" height="66" fill="#8a5a3c"/>')
    s.body.append(f'<rect x="886" y="738" width="14" height="66" fill="#8a5a3c"/>')
    # floor lamp
    s.body.append(f'<line x1="1120" y1="420" x2="1120" y2="760" stroke="{NAVY}" stroke-width="6"/>')
    s.body.append(f'<path d="M1070 420 h100 l-20 -80 h-60 z" fill="{SUN}"/>')
    return s.finish()


def apartment_interior():
    s = Scene(1200, 900, "#f6efe3", "#f1e6d4", "#e9d9c0", 0.6)
    s.body.append(f'<rect width="1200" height="900" fill="#f4ebdd"/>')
    s.body.append(f'<rect x="0" y="690" width="1200" height="210" fill="#e2d1b6"/>')
    # large sea-view window
    s.defs.append(lin("seaview2", 0, 0, 0, 1, [(0, "#2b6ba0", 1), (0.6, "#84bfe0", 1), (1, "#1d5f80", 1)]))
    s.body.append(f'<rect x="620" y="110" width="500" height="420" rx="10" fill="url(#seaview2)"/>')
    s.body.append(f'<rect x="620" y="330" width="500" height="200" fill="#1d5f80" opacity="0.8"/>')
    for i in range(5):
        s.body.append(f'<path d="M650 {360+i*30} q80 -12 160 0 t160 0 t120 0" fill="none" stroke="{SKY}" stroke-width="4" opacity="0.5"/>')
    s.body.append(f'<rect x="620" y="110" width="500" height="420" rx="10" fill="none" stroke="{WHITE}" stroke-width="14"/>')
    s.body.append(f'<line x1="870" y1="110" x2="870" y2="530" stroke="{WHITE}" stroke-width="10"/>')
    # curtains
    s.body.append(f'<rect x="588" y="90" width="56" height="470" rx="14" fill="{CLAY}" opacity="0.85"/>')
    s.body.append(f'<rect x="1096" y="90" width="56" height="470" rx="14" fill="{CLAY}" opacity="0.85"/>')
    # desk + laptop
    dx, dy = 120, 560
    s.body.append(f'<rect x="{dx}" y="{dy}" width="420" height="20" rx="8" fill="#8a5a3c"/>')
    s.body.append(f'<rect x="{dx+20}" y="{dy+20}" width="16" height="190" fill="#8a5a3c"/>')
    s.body.append(f'<rect x="{dx+384}" y="{dy+20}" width="16" height="190" fill="#8a5a3c"/>')
    s.body.append(f'<rect x="{dx+120}" y="{dy-90}" width="180" height="108" rx="8" fill="{NAVY}"/>')
    s.body.append(f'<rect x="{dx+130}" y="{dy-80}" width="160" height="88" rx="4" fill="#2f587f"/>')
    s.body.append(f'<polygon points="{dx+100},{dy} {dx+320},{dy} {dx+300},{dy-14} {dx+120},{dy-14}" fill="#c9d3df"/>')
    # chair
    s.body.append(f'<rect x="{dx+180}" y="{dy+60}" width="90" height="16" rx="8" fill="{CLAY}"/>')
    s.body.append(f'<rect x="{dx+176}" y="{dy-40}" width="18" height="180" rx="9" fill="{TERRACOTTA}"/>')
    # plant
    s.palm(560, 700, 160, PALM, -10, 0.85)
    s.body.append(f'<path d="M522 700 h76 l-10 80 h-56 z" fill="{WHITE}"/>')
    # bed corner right-bottom
    s.body.append(f'<rect x="900" y="640" width="300" height="120" rx="18" fill="#f7efe2"/>')
    s.body.append(f'<rect x="900" y="600" width="300" height="80" rx="18" fill="#fbf5ea"/>')
    s.body.append(f'<rect x="930" y="612" width="110" height="56" rx="14" fill="{WHITE}"/>')
    s.body.append(f'<rect x="930" y="690" width="270" height="70" rx="10" fill="{CLAY}" opacity="0.9"/>')
    # pendant lamps
    for lx in [300, 460]:
        s.body.append(f'<line x1="{lx}" y1="0" x2="{lx}" y2="200" stroke="{NAVY}" stroke-width="4"/>')
        s.body.append(f'<path d="M{lx-36} 200 h72 l-18 56 h-36 z" fill="{SUN}"/>')
    return s.finish()


def resort_pool():
    s = Scene(1600, 900, "#123a74", "#3f7fb6", "#f5cd9c", 0.4)
    s.sun(1260, 200, 58)
    s.sea("#1f6684", "#0e3a55", 10, 0.2)
    s.hill([(0, 350), (240, 330), (520, 360), (820, 400), (1120, 420), (1600, 450)], "#2a7a5f")
    s.apartment(120, 520, 380, 170, floors=2, bays=4, wall="#f3e8d6", accent="#2f5d8a")
    s.bungalow(1100, 520, 300, 130, awning=False)
    s.palm(560, 560, 260, PALM, 22, 1.15)
    s.palm(980, 540, 220, PALM2, -16, 1.0)
    s.palm(1540, 580, 280, PALM, -24, 1.2)
    # deck
    s.body.append(f'<rect x="0" y="500" width="1600" height="400" fill="#eddcc1"/>')
    # big pool
    s.body.append(f'<path d="M180 640 Q190 590 320 590 L1280 590 Q1420 590 1430 660 L1430 820 Q1420 890 1280 890 L320 890 Q170 890 170 820 Z" fill="#2f9fb5"/>')
    s.body.append(f'<path d="M240 660 Q800 630 1380 660" fill="none" stroke="#cdeff3" stroke-width="7" stroke-linecap="round" opacity="0.6"/>')
    s.body.append(f'<path d="M280 760 Q800 790 1340 760" fill="none" stroke="#cdeff3" stroke-width="5" stroke-linecap="round" opacity="0.4"/>')
    s.body.append(f'<path d="M360 838 Q800 858 1240 838" fill="none" stroke="#cdeff3" stroke-width="4" stroke-linecap="round" opacity="0.32"/>')
    # slides in background
    s.body.append(f'<path d="M700 590 C700 470 760 440 820 480 C860 505 880 540 940 548" fill="none" stroke="{CLAY}" stroke-width="22" stroke-linecap="round"/>')
    s.body.append(f'<path d="M740 590 C740 490 790 470 840 505 C874 528 900 548 950 552" fill="none" stroke="{SUN}" stroke-width="16" stroke-linecap="round"/>')
    s.body.append(f'<rect x="690" y="440" width="52" height="150" fill="#d9cdb8"/>')
    for lx in [230, 310, 1230, 1320]:
        s.lounger(lx, 610, 1.1)
    s.parasol(400, 590, 44, WHITE)
    s.parasol(1150, 590, 44, CLAY)
    return s.finish()


def surf():
    s = Scene(1600, 900, "#16264f", "#4b5794", "#f6a45b", 0.56)
    s.sun(1080, 350, 104)
    s.sea("#1d5a7c", "#0b2a45", 14, 0.28)
    # big wave curling
    s.body.append(f'<path d="M1600 900 L1600 560 C1420 560 1320 640 1260 720 C1340 690 1420 700 1470 760 C1360 780 1260 840 1220 900 Z" fill="#164a69"/>')
    s.body.append(f'<path d="M1580 590 C1440 600 1360 660 1320 720" fill="none" stroke="#e9f6f8" stroke-width="12" stroke-linecap="round" opacity="0.75"/>')
    # beach
    s.hill([(0, 760), (300, 730), (640, 760), (980, 740), (1260, 800), (1300, 900), (0, 900)], "#e3c79f")
    s.hill([(0, 830), (340, 808), (760, 836), (1120, 820), (1260, 900), (0, 900)], "#d6b588")
    # surfer silhouette with board
    px, py = 560, 760
    s.body.append(f'<ellipse cx="{px+40}" cy="{py+42}" rx="70" ry="12" fill="{NAVY}" opacity="0.35"/>')
    # board under arm
    s.body.append(f'<path d="M{px-10} {py+14} C{px+40} {py-70} {px+150} {py-86} {px+214} {py-40} C{px+150} {py-14} {px+70} {py+14} {px+18} {py+30} Z" fill="{SUN}" stroke="{NAVY}" stroke-width="5"/>')
    s.body.append(f'<line x1="{px+40}" y1="{py-40}" x2="{px+170}" y2="{py-40}" stroke="{CLAY}" stroke-width="6"/>')
    # body
    s.body.append(f'<circle cx="{px+34}" cy="{py-96}" r="19" fill="{NAVY}"/>')
    s.body.append(f'<path d="M{px+18} {py-82} q16 -14 34 0 l10 56 q-26 10 -46 0 z" fill="{NAVY}"/>')
    s.body.append(f'<path d="M{px+22} {py-24} l-6 62 h20 l8 -44 l10 44 h20 l-8 -62 z" fill="{NAVY}"/>')
    s.body.append(f'<path d="M{px+26} {py-74} L{px+70} {py-46}" stroke="{NAVY}" stroke-width="12" stroke-linecap="round"/>')
    s.palm(1340, 880, 250, "#122a3f", -20, 1.25)
    return s.finish()


def dining():
    s = Scene(1200, 900, "#14264f", "#4a568e", "#f19c5c", 0.42)
    s.sun(880, 250, 70)
    s.sea("#1c587b", "#0c2b46", 18, 0.4)
    # table in foreground
    s.body.append(f'<path d="M60 610 L1140 610 L1010 860 L190 860 Z" fill="#f0e2ca"/>')
    s.body.append(f'<path d="M60 610 L1140 610" stroke="{CLAY}" stroke-width="12"/>')
    # tagine
    s.body.append(f'<ellipse cx="420" cy="680" rx="150" ry="42" fill="#8f5e3c"/>')
    s.body.append(f'<ellipse cx="420" cy="676" rx="146" ry="38" fill="#c98a55"/>')
    s.body.append(f'<path d="M420 498 L520 660 Q420 694 320 660 Z" fill="#b86a3f"/>')
    s.body.append(f'<circle cx="420" cy="490" r="16" fill="#8f5e3c"/>')
    s.body.append(f'<path d="M350 620 Q420 640 490 620" fill="none" stroke="#e6b07f" stroke-width="5" opacity="0.7"/>')
    # teapot
    s.body.append(f'<path d="M720 560 q0 -70 52 -70 q52 0 52 70 z" fill="#c9a24a"/>')
    s.body.append(f'<path d="M820 520 q40 -8 46 -44" fill="none" stroke="#c9a24a" stroke-width="10" stroke-linecap="round"/>')
    s.body.append(f'<path d="M720 550 q-34 -14 -30 -46" fill="none" stroke="#c9a24a" stroke-width="10" stroke-linecap="round"/>')
    s.body.append(f'<circle cx="772" cy="476" r="9" fill="#c9a24a"/>')
    # glasses
    for gx in [650, 920]:
        s.body.append(f'<path d="M{gx} 560 q0 -46 24 -46 q24 0 24 46 l-6 50 h-36 z" fill="{WHITE}" opacity="0.85"/>')
        s.body.append(f'<path d="M{gx} 566 q24 14 48 0 l-6 44 h-36 z" fill="{SUN}" opacity="0.8"/>')
    # bread & olives
    s.body.append(f'<ellipse cx="960" cy="690" rx="92" ry="26" fill="#d9b382"/>')
    s.body.append(f'<ellipse cx="960" cy="678" rx="74" ry="22" fill="#e7c99b"/>')
    # lantern
    s.body.append(f'<line x1="180" y1="0" x2="180" y2="300" stroke="{NAVY}" stroke-width="5"/>')
    s.body.append(f'<path d="M140 300 h80 l-10 40 h-60 z" fill="{NAVY}"/>')
    s.body.append(f'<rect x="148" y="340" width="64" height="96" rx="8" fill="{SUN}" opacity="0.95"/>')
    s.body.append(f'<path d="M148 340 l32 -26 l32 26 z" fill="{NAVY}"/>')
    s.body.append(f'<path d="M148 436 l32 26 l32 -26 z" fill="{NAVY}"/>')
    return s.finish()


def yoga():
    s = Scene(1200, 900, "#1c2f63", "#7a6fa6", "#f6b47a", 0.5)
    s.sun(600, 380, 120)
    s.sea("#2a6588", "#123c58", 16, 0.32)
    # terrace deck
    s.body.append(f'<rect x="0" y="640" width="1200" height="260" fill="#e7d3b5"/>')
    for x in range(0, 1200, 100):
        s.body.append(f'<line x1="{x}" y1="640" x2="{x}" y2="900" stroke="#c9b08c" stroke-width="3" opacity="0.6"/>')
    # mats + seated figures from behind (lotus pose)
    for i, (mx, sc) in enumerate([(260, 1.0), (600, 1.15), (940, 1.0)]):
        s.body.append(f'<rect x="{mx-110*sc:.0f}" y="{740}" width="{220*sc:.0f}" height="{26*sc:.0f}" rx="13" fill="{CLAY if i % 2 == 0 else "#2d5f80"}"/>')
        bx, by = mx, 740
        # crossed legs
        s.body.append(f'<path d="M{bx-78*sc:.0f} {by-8:.0f} q{78*sc:.0f} -46 {78*sc:.0f} -10 q0 -36 {78*sc:.0f} 10 q-40 24 -78*sc 14 q-38 10 -78*sc -14 z" fill="{NAVY}"/>')
        # torso
        s.body.append(f'<path d="M{bx-34*sc:.0f} {by-14:.0f} q{34*sc:.0f} -132*sc {34*sc:.0f} -132*sc q{34*sc:.0f} 0 {34*sc:.0f} 132*sc z" fill="{NAVY}" transform="translate(0 0)"/>')
        # arms resting on knees
        s.body.append(f'<path d="M{bx-30*sc:.0f} {by-100*sc:.0f} q{-56*sc:.0f} 50*sc {42*sc:.0f} 58*sc" fill="none" stroke="{NAVY}" stroke-width="{16*sc:.0f}" stroke-linecap="round"/>')
        s.body.append(f'<path d="M{bx+30*sc:.0f} {by-100*sc:.0f} q{56*sc:.0f} 50*sc {-42*sc:.0f} 58*sc" fill="none" stroke="{NAVY}" stroke-width="{16*sc:.0f}" stroke-linecap="round"/>')
        # head + bun
        s.body.append(f'<circle cx="{bx}" cy="{by-168*sc:.0f}" r="{26*sc:.0f}" fill="{NAVY}"/>')
        s.body.append(f'<circle cx="{bx}" cy="{by-202*sc:.0f}" r="{10*sc:.0f}" fill="{NAVY}"/>')
    # plants at edges
    s.palm(60, 760, 280, "#1e4f4a", 24, 1.15)
    s.palm(1150, 770, 260, "#1e4f4a", -22, 1.1)
    # lanterns
    for lx in [160, 1040]:
        s.body.append(f'<line x1="{lx}" y1="0" x2="{lx}" y2="120" stroke="{NAVY}" stroke-width="4"/>')
        s.body.append(f'<circle cx="{lx}" cy="140" r="22" fill="{SUN}" opacity="0.95"/>')
    return s.finish()


def wedding():
    s = Scene(1200, 900, "#14234c", "#4a4f8c", "#e89060", 0.46)
    s.sun(600, 320, 86)
    s.sea("#1d5677", "#0c2a44", 16, 0.36)
    # lawn
    s.hill([(0, 600), (300, 580), (600, 596), (900, 578), (1200, 596)], "#2c7459")
    s.hill([(0, 760), (320, 744), (760, 764), (1200, 748)], "#245f4a")
    # arch with flowers
    ax, ay = 600, 660
    s.body.append(f'<path d="M{ax-170} {ay} L{ax-170} {ay-250} A170 170 0 0 1 {ax+170} {ay-250} L{ax+170} {ay}" fill="none" stroke="{SAND}" stroke-width="16"/>')
    for ang in range(0, 181, 20):
        a = math.radians(180 + ang)
        fx = ax + math.cos(a) * 170
        fy = ay - 250 + math.sin(a) * 170
        s.body.append(f'<circle cx="{fx:.0f}" cy="{fy:.0f}" r="{22 if ang % 40 == 0 else 15}" fill="{CLAY if ang % 40 == 0 else TERRACOTTA}"/>')
        s.body.append(f'<circle cx="{fx-6:.0f}" cy="{fy-6:.0f}" r="7" fill="{CREAM}"/>')
    # string lights
    for i, (x0, x1, dip) in enumerate([(0, 380, 120), (820, 1200, 120)]):
        y0 = 150
        s.body.append(f'<path d="M{x0} {y0} Q{(x0+x1)/2} {y0+dip} {x1} {y0}" fill="none" stroke="{NAVY}" stroke-width="4" opacity="0.8"/>')
        for k in range(1, 7):
            t = k / 7
            lx = x0 + (x1 - x0) * t
            ly = y0 + dip * 2 * t * (1 - t) * 1.0
            s.body.append(f'<circle cx="{lx:.0f}" cy="{ly+8:.0f}" r="9" fill="{SUN}"/>')
            s.body.append(f'<circle cx="{lx:.0f}" cy="{ly+8:.0f}" r="20" fill="{SUN}" opacity="0.18"/>')
    # long table
    s.body.append(f'<rect x="300" y="690" width="600" height="120" rx="10" fill="{WHITE}"/>')
    s.body.append(f'<rect x="300" y="760" width="600" height="60" rx="6" fill="#efe3d0"/>')
    # runner
    s.body.append(f'<rect x="300" y="716" width="600" height="24" fill="{NAVY}"/>')
    # candles and flowers on the table
    for i in range(7):
        cx = 340 + i * 86
        s.body.append(f'<rect x="{cx}" y="664" width="8" height="34" fill="{SAND}"/>')
        s.body.append(f'<circle cx="{cx+4}" cy="658" r="7" fill="{SUN}"/>')
    for fx in [400, 600, 800]:
        s.body.append(f'<circle cx="{fx}" cy="704" r="20" fill="{CLAY}"/>')
        s.body.append(f'<circle cx="{fx-10}" cy="696" r="10" fill="{TERRACOTTA}"/>')
        s.body.append(f'<circle cx="{fx+10}" cy="698" r="8" fill="{CREAM}"/>')
    # chairs
    for cx in [320, 420, 520, 680, 780, 880]:
        s.body.append(f'<rect x="{cx-26}" y="676" width="52" height="160" rx="16" fill="#e9dcc8" opacity="0.96"/>')
    # bungalows on sides
    s.bungalow(60, 640, 160, 84, awning=False, door=False)
    s.bungalow(980, 636, 160, 84, awning=False, door=False)
    return s.finish()


def events():
    s = Scene(1200, 900, "#eef3f6", "#dfeaf2", "#f6e7cf", 0.62)
    s.body.append(f'<rect width="1200" height="900" fill="#f2ece1"/>')
    s.body.append(f'<rect x="0" y="640" width="1200" height="260" fill="#dcc9ac"/>')
    # three arched windows with garden view
    s.defs.append(lin("garden", 0, 0, 0, 1, [(0, "#8fc2e2", 1), (0.6, "#c9e2ef", 1), (1, "#3c8a66", 1)]))
    for i, wx in enumerate([110, 470, 830]):
        ww, wh, wy = 240, 420, 90
        r = ww / 2
        d = f"M{wx} {wy+wh} L{wx} {wy+r} A{r} {r} 0 0 1 {wx+ww} {wy+r} L{wx+ww} {wy+wh} Z"
        s.body.append(f'<clipPath id="gw{i}"><path d="{d}"/></clipPath>')
        s.body.append(f'<g clip-path="url(#gw{i})"><rect x="{wx}" y="{wy}" width="{ww}" height="{wh}" fill="url(#garden)"/>')
        s.body.append(f'<circle cx="{wx+70}" cy="{wy+320}" r="70" fill="#2f7d5f"/><circle cx="{wx+180}" cy="{wy+350}" r="56" fill="#3b9370"/>')
        s.palm(wx + 170, wy + 345, 130, "#1e5a47", 10, 0.7)
        s.body.append('</g>')
        s.body.append(f'<path d="{d}" fill="none" stroke="{WHITE}" stroke-width="12"/>')
        s.body.append(f'<line x1="{wx+ww/2}" y1="{wy+40}" x2="{wx+ww/2}" y2="{wy+wh}" stroke="{WHITE}" stroke-width="8"/>')
    # U-shaped conference tables
    tx, ty = 180, 640
    s.body.append(f'<rect x="{tx}" y="{ty}" width="840" height="46" rx="10" fill="#fbf7ef"/>')
    s.body.append(f'<rect x="{tx}" y="{ty+46}" width="46" height="150" fill="#f3ead9"/>')
    s.body.append(f'<rect x="{tx+794}" y="{ty+46}" width="46" height="150" fill="#f3ead9"/>')
    s.body.append(f'<rect x="{tx}" y="{ty}" width="840" height="46" rx="10" fill="none" stroke="{CLAY}" stroke-width="5"/>')
    # chairs
    for cx in range(tx + 60, tx + 800, 78):
        s.body.append(f'<rect x="{cx-24}" y="{ty+70}" width="48" height="84" rx="14" fill="{NAVY}" opacity="0.92"/>')
    for cy in [ty + 110, ty + 170]:
        s.body.append(f'<rect x="{tx-50}" y="{cy}" width="44" height="40" rx="12" fill="{NAVY}" opacity="0.9"/>')
        s.body.append(f'<rect x="{tx+846}" y="{cy}" width="44" height="40" rx="12" fill="{NAVY}" opacity="0.9"/>')
    # screen
    s.body.append(f'<rect x="500" y="560" width="200" height="70" rx="8" fill="{NAVY}"/>')
    s.body.append(f'<rect x="510" y="568" width="180" height="54" rx="4" fill="#2f587f"/>')
    # pendant lights
    for lx in [200, 600, 1000]:
        s.body.append(f'<line x1="{lx}" y1="0" x2="{lx}" y2="60" stroke="{NAVY}" stroke-width="4"/>')
        s.body.append(f'<circle cx="{lx}" cy="74" r="18" fill="{SUN}"/>')
    return s.finish()


def aquapark():
    s = Scene(1200, 900, "#17418a", "#4a90d0", "#f7d69c", 0.4)
    s.sun(1000, 190, 56)
    s.hill([(0, 380), (260, 360), (520, 390), (800, 420), (1200, 450)], "#2f8b64")
    s.body.append(f'<rect x="0" y="420" width="1200" height="480" fill="#ead9bd"/>')
    # splash pool
    s.body.append(f'<ellipse cx="600" cy="670" rx="470" ry="130" fill="#2f9fb5"/>')
    s.body.append(f'<ellipse cx="600" cy="650" rx="330" ry="70" fill="none" stroke="#cdeff3" stroke-width="6" opacity="0.6"/>')
    # tower
    s.body.append(f'<rect x="260" y="300" width="120" height="330" fill="#d9c8ad"/>')
    s.body.append(f'<polygon points="240,300 320,220 400,300" fill="{ROOF}"/>')
    # curvy slides from tower down to pool
    s.body.append(f'<path d="M380 340 C560 300 700 460 520 560 C380 636 560 700 760 640" fill="none" stroke="{CLAY}" stroke-width="46" stroke-linecap="round"/>')
    s.body.append(f'<path d="M380 340 C560 300 700 460 520 560 C380 636 560 700 760 640" fill="none" stroke="#e9a48a" stroke-width="16" stroke-linecap="round" opacity="0.7"/>')
    s.body.append(f'<path d="M330 370 C440 480 300 560 400 640 C480 700 640 700 700 690" fill="none" stroke="{SUN}" stroke-width="40" stroke-linecap="round"/>')
    s.body.append(f'<path d="M330 370 C440 480 300 560 400 640 C480 700 640 700 700 690" fill="none" stroke="#fbe0a6" stroke-width="12" stroke-linecap="round" opacity="0.7"/>')
    # splash
    for dx, dy in [(-40, -20), (0, -44), (46, -18), (-70, 10), (76, 12)]:
        s.body.append(f'<circle cx="{760+dx}" cy="{660+dy}" r="12" fill="{WHITE}" opacity="0.85"/>')
    # loungers & parasols
    for lx in [80, 160, 900, 990]:
        s.lounger(lx, 560, 1.0)
    s.parasol(120, 590, 40, CLAY)
    s.parasol(960, 596, 40, WHITE)
    s.palm(1120, 640, 260, PALM, -20, 1.1)
    s.palm(40, 660, 240, PALM2, 18, 1.0)
    return s.finish()


def nomad():
    s = Scene(1200, 900, "#17386a", "#4d7cae", "#f5c592", 0.44)
    s.sun(920, 230, 56)
    s.sea("#1f6584", "#0e3a55", 16, 0.3)
    s.palm(130, 700, 300, PALM, 26, 1.25)
    s.palm(1080, 720, 260, PALM2, -20, 1.1)
    # terrace
    s.body.append(f'<rect x="0" y="560" width="1200" height="340" fill="#e9d6b8"/>')
    s.body.append(f'<rect x="0" y="560" width="1200" height="14" fill="{WHITE}"/>')
    # railing
    for rx in range(40, 1200, 60):
        s.body.append(f'<line x1="{rx}" y1="470" x2="{rx}" y2="560" stroke="{NAVY}" stroke-width="5" opacity="0.55"/>')
    s.body.append(f'<rect x="0" y="462" width="1200" height="12" rx="6" fill="{NAVY}" opacity="0.7"/>')
    # wooden table
    tx, ty = 330, 640
    s.body.append(f'<rect x="{tx}" y="{ty}" width="560" height="26" rx="10" fill="#8a5a3c"/>')
    s.body.append(f'<rect x="{tx+40}" y="{ty+26}" width="22" height="180" fill="#7a4e33"/>')
    s.body.append(f'<rect x="{tx+498}" y="{ty+26}" width="22" height="180" fill="#7a4e33"/>')
    # laptop
    s.body.append(f'<path d="M{tx+150} {ty} L{tx+168} {ty-130} L{tx+360} {ty-130} L{tx+384} {ty} Z" fill="#cfd8e3"/>')
    s.body.append(f'<rect x="{tx+178}" y="{ty-126}" width="170" height="112" rx="6" fill="{NAVY}"/>')
    s.body.append(f'<rect x="{tx+188}" y="{ty-116}" width="150" height="92" rx="4" fill="#2f587f"/>')
    s.body.append(f'<rect x="{tx+200}" y="{ty-102}" width="70" height="8" rx="4" fill="{SKY}" opacity="0.8"/>')
    s.body.append(f'<rect x="{tx+200}" y="{ty-86}" width="110" height="6" rx="3" fill="{SKY}" opacity="0.5"/>')
    s.body.append(f'<rect x="{tx+200}" y="{ty-72}" width="90" height="6" rx="3" fill="{SKY}" opacity="0.5"/>')
    s.body.append(f'<rect x="{tx+200}" y="{ty-58}" width="120" height="6" rx="3" fill="{SKY}" opacity="0.4"/>')
    # mint tea glass
    s.body.append(f'<path d="M{tx+440} {ty-74} q0 -30 20 -30 q20 0 20 30 l-5 74 h-30 z" fill="{WHITE}" opacity="0.9"/>')
    s.body.append(f'<path d="M{tx+440} {ty-70} q20 12 40 0 l-5 70 h-30 z" fill="#c9a24a" opacity="0.9"/>')
    s.palm(300, 300, 0.01)  # no-op guard
    # notebook & sunglasses
    s.body.append(f'<rect x="{tx+80}" y="{ty-24}" width="54" height="20" rx="4" fill="{CLAY}"/>')
    return s.finish()


SCENES = {
    "hero.svg": hero,
    "bungalow-garden.svg": bungalow_garden,
    "bungalow-pool.svg": bungalow_pool,
    "bungalow-sea.svg": bungalow_sea,
    "apartment-garden.svg": apartment_garden,
    "apartment-sea.svg": apartment_sea,
    "bungalow-interior.svg": bungalow_interior,
    "apartment-interior.svg": apartment_interior,
    "resort-pool.svg": resort_pool,
    "surf.svg": surf,
    "dining.svg": dining,
    "yoga.svg": yoga,
    "wedding.svg": wedding,
    "events.svg": events,
    "aquapark.svg": aquapark,
    "nomad.svg": nomad,
}

if __name__ == "__main__":
    for name, fn in SCENES.items():
        save(name, fn())
