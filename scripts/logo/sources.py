#!/usr/bin/env python3
"""Write the SVG sources of Lockra's mark, 晶核 · 澄空 (the owner's choice, 2026-12-01), from one geometry.

A blue square-shouldered shackle stands behind a squircle of frosted glass, its legs fading as they go
deeper into the frost; the core lit inside the glass is the secret only this device opens (the current
code). Every file is on a 100-unit grid and renders the same in cairosvg (scripts/build-icons.sh) and
resvg (`tauri icon`): paths, gradients, clip paths, no masks or filters.

  python3 scripts/logo/sources.py           write every source (then run scripts/build-icons.sh and,
                                             for the phone, `pnpm exec tauri icon` as its README says)
  python3 scripts/logo/sources.py --paths   print the paths packages/ui's Logo.tsx and the extension's
                                             logo() draw (the same drawing, without the tile)

Written: apps/desktop/src-tauri/icons/{icon,tray,tray-template}.svg, apps/mobile/src-tauri/icon-source/
lockra{,-background,-foreground,-monochrome}.svg and docs/site/public/lockra-logo.svg.
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

# ---------------------------------------------------------------- geometry (100-unit grid)
BX, BY, BW, BH, BR, BK = 23, 43, 54, 38, 16, 0.9  # the glass: a squircle slab (corner handles at 0.9 r)
SCX, STOP, SHALF, SCR, SW = 50, 23.5, 14, 10, 9.5  # the shackle's centre line: straight top, squircle corners
# STOP 23.5 puts the shackle's top edge at 18.75: whole pixels at 16, 32 and 48 px.
LEG_END, FADE_END = 63, 60  # the legs end inside the glass; they have faded out by y 60
CX, CY, CORE_R, HEART_R, GLOW_R = 50, 62, 6.5, 3.6, 17  # the lit core at the glass's centre
EDGE_H = 2.5  # the light along the glass's top edge
MARK_TOP, MARK_BOTTOM = STOP - SW / 2, BY + BH  # 18.75 .. 81
ANDROID_SCALE = 0.68  # the lock takes two thirds of the launcher's visible 72 dp, as on the desktop tile
# The tray glyph fills its image with its top and bottom edges on whole pixels: at 6.25 and 93.75 of the
# grid for the tray (16, 32, 48 and 64 px), at 2 and 34 px of the macOS template's 36.
TRAY_SCALE = 43.75 / ((MARK_BOTTOM - MARK_TOP) / 2)
TEMPLATE_SCALE = (50 - 100 / 18) / ((MARK_BOTTOM - MARK_TOP) / 2)

# ---------------------------------------------------------------- colours (every hue 210-218: blue, no violet)
TILE = ("#EAF2FF", "#A8C6F2")  # pale azure, lit from above, deeper at the bottom
SHACKLE = ("#3484F7", "#1764E0")  # lighter at the top
LEG = ("#1764E0", 0.38)  # the legs, seen through the glass
FROST = ("#FFFFFF", 0.66, 0.98)  # the glass: clearer at its centre, frosted towards the edge
GLASS_RIM = ("#3F78D2", 0.34, 1.2)  # a fine edge on the glass, darker than the tile
SHADOW = ("#18489A", [(1.6, 0, 0.20), (2.2, 0.3, 0.06), (2.8, 0.6, 0.05), (3.4, 0.9, 0.04),
                      (4.0, 1.2, 0.03), (4.5, 1.5, 0.02), (5.0, 1.8, 0.01)])  # contact shadow, falling off
GLOW = ("#3483F5", 0.32)
CORE = ("#4A92F9", "#1764E0")
TRAY_INK = "#2B7BF2"  # 3.63:1 on a light taskbar (#F3F3F3), 4.05:1 on a dark one (#202020), 3.03:1 on KDE's


def f(v):
    s = f"{v:.2f}".rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def squircle(x, y, w, h, r, k=BK, rev=False):
    """A rounded rectangle whose corners are single cubics (k 0.5523 is a circle, 0.9 a squircle)."""
    a = r * k
    X, Y, W, H = x, y, x + w, y + h
    if not rev:
        return (f"M{f(X + r)} {f(Y)} H{f(W - r)} C{f(W - r + a)} {f(Y)} {f(W)} {f(Y + r - a)} {f(W)} {f(Y + r)} "
                f"V{f(H - r)} C{f(W)} {f(H - r + a)} {f(W - r + a)} {f(H)} {f(W - r)} {f(H)} "
                f"H{f(X + r)} C{f(X + r - a)} {f(H)} {f(X)} {f(H - r + a)} {f(X)} {f(H - r)} "
                f"V{f(Y + r)} C{f(X)} {f(Y + r - a)} {f(X + r - a)} {f(Y)} {f(X + r)} {f(Y)} Z")
    return (f"M{f(X + r)} {f(Y)} C{f(X + r - a)} {f(Y)} {f(X)} {f(Y + r - a)} {f(X)} {f(Y + r)} "
            f"V{f(H - r)} C{f(X)} {f(H - r + a)} {f(X + r - a)} {f(H)} {f(X + r)} {f(H)} "
            f"H{f(W - r)} C{f(W - r + a)} {f(H)} {f(W)} {f(H - r + a)} {f(W)} {f(H - r)} "
            f"V{f(Y + r)} C{f(W)} {f(Y + r - a)} {f(W - r + a)} {f(Y)} {f(W - r)} {f(Y)} Z")


def body(dy=0, rev=False, grow=0):
    return squircle(BX - grow, BY + dy - grow, BW + 2 * grow, BH + 2 * grow, BR + grow, rev=rev)


FULL = "M0 0 H100 V100 H0 Z"


def circle(cx, cy, r, rev=False):
    s = 0 if rev else 1
    return f"M{f(cx - r)} {f(cy)} A{f(r)} {f(r)} 0 1 {s} {f(cx + r)} {f(cy)} A{f(r)} {f(r)} 0 1 {s} {f(cx - r)} {f(cy)} Z"


def shackle_line(stop=STOP, yb=LEG_END):
    a = SCR * 0.9
    x0, x1 = SCX - SHALF, SCX + SHALF
    return (f"M{f(x0)} {f(yb)} V{f(stop + SCR)} C{f(x0)} {f(stop + SCR - a)} {f(x0 + SCR - a)} {f(stop)} {f(x0 + SCR)} {f(stop)} "
            f"H{f(x1 - SCR)} C{f(x1 - SCR + a)} {f(stop)} {f(x1)} {f(stop + SCR - a)} {f(x1)} {f(stop + SCR)} V{f(yb)}")


def shackle_shape(stop, yb):
    """The shackle as a filled shape (the one-colour layers): outer contour, flat leg ends, inner contour."""
    k, h = 0.9, SW / 2
    ro, ri = SCR + h, SCR - h
    xo0, xo1, xi0, xi1 = SCX - SHALF - h, SCX + SHALF + h, SCX - SHALF + h, SCX + SHALF - h
    to, ti = stop - h, stop + h
    ao, ai = ro * k, ri * k
    return (f"M{f(xo0)} {f(yb)} V{f(to + ro)} C{f(xo0)} {f(to + ro - ao)} {f(xo0 + ro - ao)} {f(to)} {f(xo0 + ro)} {f(to)} "
            f"H{f(xo1 - ro)} C{f(xo1 - ro + ao)} {f(to)} {f(xo1)} {f(to + ro - ao)} {f(xo1)} {f(to + ro)} V{f(yb)} "
            f"H{f(xi1)} V{f(ti + ri)} C{f(xi1)} {f(ti + ri - ai)} {f(xi1 - ri + ai)} {f(ti)} {f(xi1 - ri)} {f(ti)} "
            f"H{f(xi0 + ri)} C{f(xi0 + ri - ai)} {f(ti)} {f(xi0)} {f(ti + ri - ai)} {f(xi0)} {f(ti + ri)} V{f(yb)} Z")


# The paths Logo.tsx and the extension's logo() draw.
PATHS = {
    "shackle": shackle_line(),
    "glass": body(),
    "outside": f"{FULL} {body(rev=True)}",
    "belowTop": f"{FULL} {body(EDGE_H, rev=True)}",
}


def lin(id_, y1, y2, stops):
    s = "".join(f'<stop offset="{o}" stop-color="{c}"{"" if a is None else f" stop-opacity=\"{a}\""}/>' for o, c, a in stops)
    return f'<linearGradient id="{id_}" x1="0" y1="{f(y1)}" x2="0" y2="{f(y2)}" gradientUnits="userSpaceOnUse">{s}</linearGradient>'


def rad(id_, r, stops, extra=""):
    s = "".join(f'<stop offset="{o}" stop-color="{c}"{"" if a is None else f" stop-opacity=\"{a}\""}/>' for o, c, a in stops)
    return f'<radialGradient id="{id_}" cx="{CX}" cy="{CY}" r="{f(r)}" gradientUnits="userSpaceOnUse"{extra}>{s}</radialGradient>'


def mark():
    """Defs and elements of the glass lock without its tile."""
    defs = [
        f'<clipPath id="glass"><path d="{PATHS["glass"]}"/></clipPath>',
        f'<clipPath id="outside"><path d="{PATHS["outside"]}"/></clipPath>',
        f'<clipPath id="below-top"><path d="{PATHS["belowTop"]}"/></clipPath>',
        lin("shackle", MARK_TOP, BY, [(0, SHACKLE[0], None), (1, SHACKLE[1], None)]),
        lin("legs", BY, FADE_END, [(0, LEG[0], LEG[1]), (1, LEG[0], 0)]),
        rad("frost", 30, [(0.45, FROST[0], FROST[1]), (1, FROST[0], FROST[2])],
            f' gradientTransform="translate({CX} {CY}) scale(1 0.74) translate({-CX} {-CY})"'),
        rad("glow", GLOW_R, [(0, GLOW[0], GLOW[1]), (1, GLOW[0], 0)]),
        rad("core", CORE_R, [(0, CORE[0], None), (1, CORE[1], None)]),
        rad("heart", HEART_R, [(0, "#FFFFFF", None), (1, "#FFFFFF", 0)]),
        lin("top-light", BY, BY + EDGE_H, [(0, "#FFFFFF", 0.95), (1, "#FFFFFF", 0)]),
    ]
    c, layers = SHADOW
    els = [f'<path d="{body(dy, grow=g)}" fill="{c}" fill-opacity="{a}"/>' for dy, g, a in layers]
    rc, ra, rw = GLASS_RIM
    els += [
        f'<g clip-path="url(#outside)"><path d="{PATHS["shackle"]}" fill="none" stroke="url(#shackle)" stroke-width="{SW}" stroke-linecap="round"/></g>',
        f'<path d="{PATHS["glass"]}" fill="url(#frost)"/>',
        f'<g clip-path="url(#glass)"><path d="{PATHS["shackle"]}" fill="none" stroke="url(#legs)" stroke-width="{SW}" stroke-linecap="round"/></g>',
        f'<g clip-path="url(#glass)"><path d="{PATHS["glass"]}" fill="none" stroke="{rc}" stroke-opacity="{ra}" stroke-width="{f(2 * rw)}"/></g>',
        f'<g clip-path="url(#glass)"><circle cx="{CX}" cy="{CY}" r="{GLOW_R}" fill="url(#glow)"/></g>',
        f'<circle cx="{CX}" cy="{CY}" r="{f(CORE_R)}" fill="url(#core)"/>',
        f'<circle cx="{CX}" cy="{CY}" r="{f(HEART_R)}" fill="url(#heart)"/>',
        f'<g clip-path="url(#below-top)"><path d="{PATHS["glass"]}" fill="url(#top-light)"/></g>',
    ]
    return defs, els


def tile(full_bleed=False):
    defs = [lin("tile", 0, 100, [(0, TILE[0], None), (1, TILE[1], None)])]
    els = [f'<rect width="100" height="100"{"" if full_bleed else " rx=\"22\""} fill="url(#tile)"/>']
    return defs, els


def placed(scale, top=MARK_TOP):
    """Scale the mark about its own centre and put that centre at (50, 50)."""
    mid = (top + MARK_BOTTOM) / 2
    return f"translate(50 50) scale({scale}) translate(-50 {f(-mid)})"


def svg(comment, defs, els, size):
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 100 100">']
    out += [f"  {line}" if line else "" for line in comment.strip().splitlines()]
    if defs:
        out += ["  <defs>"] + [f"    {d}" for d in defs] + ["  </defs>"]
    out += [f"  {e}" for e in els]
    return "\n".join(out + ["</svg>"]) + "\n"


ICON = """<!-- The source of every app icon here: scripts/build-icons.sh renders the rest from it (and a macOS
     master on Apple's 824/1024 grid). Written by scripts/logo/sources.py, the mark 「晶核 · 澄空」 (the
     owner's choice, 2026-12-01): a blue shackle behind a squircle of frosted glass, its legs fading into
     the frost, the core lit at the glass's centre for the secret only this device opens. Pale azure tile
     lit from above; every gradient is light or depth. Inside the app, packages/ui's Logo.tsx draws the
     same lock on the theme's card. -->"""


def write_all():
    td, te = tile()
    md, me = mark()
    icon = svg(ICON, td + md, te + me, 1024)
    out = {
        "apps/desktop/src-tauri/icons/icon.svg": icon,
        "docs/site/public/lockra-logo.svg": svg(
            """<!-- Lockra's mark for the documentation site: the app icon (apps/desktop/src-tauri/icons/icon.svg),
     written by scripts/logo/sources.py. -->""", td + md, te + me, 1024),
        "apps/mobile/src-tauri/icon-source/lockra.svg": svg(
            """<!-- The whole mark: the app icon (apps/desktop/src-tauri/icons/icon.svg), written by
     scripts/logo/sources.py. -->""", td + md, te + me, 1024),
    }
    bd, be = tile(full_bleed=True)
    out["apps/mobile/src-tauri/icon-source/lockra-background.svg"] = svg(
        """<!-- The adaptive icon's background: the tile's pale azure, full bleed (the launcher masks it). -->""", bd, be, 1024)
    out["apps/mobile/src-tauri/icon-source/lockra-foreground.svg"] = svg(
        f"""<!-- The adaptive icon's foreground: the glass lock alone at {ANDROID_SCALE}, inside the 66 dp safe circle of the
     108 dp canvas (the generator draws an SVG canvas whole, so the scale lives here). -->""",
        md, [f'<g transform="{placed(ANDROID_SCALE)}">'] + [f"  {e}" for e in me] + ["</g>"], 1024)
    sh, gl = shackle_shape(STOP, BY + 6), f"{body()} {circle(CX, CY, CORE_R, rev=True)}"
    out["apps/mobile/src-tauri/icon-source/lockra-monochrome.svg"] = svg(
        """<!-- One colour (the launcher tints it): shackle and glass, the core cut out of the glass (a reversed
     subpath, so it cuts under the nonzero rule in every renderer). Placed as the foreground. -->""",
        [], [f'<g transform="{placed(ANDROID_SCALE)}">', f'  <path d="{sh}" fill="#FFFFFF"/>',
             f'  <path d="{gl}" fill="#FFFFFF"/>', "</g>"], 1024)
    tsh = shackle_shape(STOP, BY + 6)
    out["apps/desktop/src-tauri/icons/tray.svg"] = svg(
        """<!-- The tray's lock (src/background.rs): the app icon's lock without its tile, filling the image, in one
     azure that reads on light and dark taskbars and panels, the core lit white: the system paints the
     tray behind it (the tauri-desktop-engineering skill, "A tray icon must have no plate of its own").
     scripts/build-icons.sh renders icons/tray/ from it; scripts/logo/sources.py writes it. -->""",
        [], [f'<g transform="{placed(f"{TRAY_SCALE:.4f}")}">', f'  <path d="{tsh}" fill="{TRAY_INK}"/>',
             f'  <path d="{body()}" fill="{TRAY_INK}"/>', f'  <circle cx="{CX}" cy="{CY}" r="{f(CORE_R)}" fill="#FFFFFF"/>', "</g>"], 64)
    out["apps/desktop/src-tauri/icons/tray-template.svg"] = svg(
        """<!-- The macOS menu bar's lock (src/background.rs): tray.svg in black with the core cut out, a template
     image (the menu bar keeps only the alpha and tints it for its light and dark appearance). -->""",
        [], [f'<g transform="{placed(f"{TEMPLATE_SCALE:.4f}")}">', f'  <path d="{tsh}" fill="#000000"/>',
             f'  <path d="{body()} {circle(CX, CY, CORE_R, rev=True)}" fill="#000000"/>', "</g>"], 64)
    for rel, text in out.items():
        (ROOT / rel).write_text(text, encoding="utf-8", newline="\n")
        print(f"wrote {rel}")


if __name__ == "__main__":
    if sys.argv[1:] == ["--paths"]:
        for k, v in PATHS.items():
            print(f'  {k}: "{v}",')
    else:
        write_all()
