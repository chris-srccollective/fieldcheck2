# Draws Brushline's brand art: a buck's rack rising out of a line of brush against a
# blaze-orange sunrise, on the app's dark field green.
# Run: python3 scripts/make-icons.py   (needs cairocffi, Pillow; the wordmark uses the Anton font, OFL)
import cairocffi as cairo
from PIL import Image
import io, math, os, random

BG = (0x0E / 255, 0x12 / 255, 0x0F / 255)
BG2 = (0x1D / 255, 0x27 / 255, 0x1E / 255)
ORANGE = (1.0, 0x7A / 255, 0x1A / 255)
SUN_HI = (1.0, 0xB0 / 255, 0x4A / 255)
SUN_LO = (0xF2 / 255, 0x5C / 255, 0x0E / 255)
INK = (0x0B / 255, 0x0F / 255, 0x0C / 255)
WHITE = (0.96, 0.97, 0.94)
DIM = (0xA9 / 255, 0xB3 / 255, 0xA6 / 255)
ROOT = os.path.join(os.path.dirname(__file__), '..')
OUT = os.path.join(ROOT, 'assets')
BRAND = os.path.join(OUT, 'brand')
UI = os.path.join(OUT, 'ui')
TAU = 2 * math.pi


def taper(ctx, pts, w0, w1, steps=40):
    """Fill a cubic Bezier (4 points) as a shape that narrows from width w0 to w1, round at both ends."""
    (x0, y0), (x1, y1), (x2, y2), (x3, y3) = pts
    def at(t):
        u = 1 - t
        return (u**3 * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t**3 * x3,
                u**3 * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t**3 * y3)
    left, right = [], []
    for i in range(steps + 1):
        t = i / steps
        (ax, ay), (bx, by) = at(max(t - 0.01, 0)), at(min(t + 0.01, 1))
        dx, dy = bx - ax, by - ay
        n = math.hypot(dx, dy) or 1
        nx, ny = -dy / n, dx / n
        w = (w0 + (w1 - w0) * t) / 2
        x, y = at(t)
        left.append((x + nx * w, y + ny * w))
        right.append((x - nx * w, y - ny * w))
    ctx.move_to(*left[0])
    for q in left[1:]:
        ctx.line_to(*q)
    ctx.arc(*at(1), w1 / 2, 0, TAU) if False else None
    for q in reversed(right):
        ctx.line_to(*q)
    ctx.close_path()
    ctx.fill()
    for (t, w) in ((0, w0), (1, w1)):
        ctx.arc(*at(t), w / 2, 0, TAU)
        ctx.fill()


def rack(ctx, s, cx, base_y, w):
    """A typical 8-point whitetail rack seen head-on, drawn as tapered tines. Burrs sit at base_y."""
    for side in (-1, 1):
        def P(x, y):  # x: 0 at centre, 1 at the widest point; y: 0 at the burr, up is positive
            return ((cx + side * x * w) * s, (base_y - y * w * 1.2) * s)
        W = w * s
        # main beam: low and wide, sweeping out, then forward so the tip points back in
        taper(ctx, [P(0.06, 0.10), P(0.45, 0.10), P(0.92, 0.16), P(0.99, 0.36)], 0.15 * W, 0.11 * W)
        taper(ctx, [P(0.99, 0.36), P(1.03, 0.52), P(0.92, 0.62), P(0.74, 0.64)], 0.11 * W, 0.04 * W)
        # brow tine, G2, G3: tall tines off the top of the beam, tips flaring slightly outward
        taper(ctx, [P(0.24, 0.14), P(0.22, 0.30), P(0.21, 0.44), P(0.24, 0.62)], 0.08 * W, 0.03 * W)
        taper(ctx, [P(0.55, 0.16), P(0.53, 0.50), P(0.55, 0.86), P(0.62, 1.10)], 0.10 * W, 0.034 * W)
        taper(ctx, [P(0.85, 0.22), P(0.84, 0.55), P(0.89, 0.86), P(0.98, 1.02)], 0.095 * W, 0.034 * W)


def brush(ctx, s, top, seed=7, color=INK, bottom=1.0, x0=0.0, x1=1.0):
    """A jagged brush and grass silhouette whose top edge sits around `top`."""
    rnd = random.Random(seed)
    ctx.set_source_rgb(*color)
    ctx.move_to(x0 * s, bottom * s)
    x = x0
    pts = []
    while x < x1:
        kind = rnd.random()
        if kind < 0.55:   # grass blade
            h = rnd.uniform(0.03, 0.075)
            lean = rnd.uniform(-0.02, 0.02)
            pts += [(x, top + 0.02), (x + 0.008 + lean, top + 0.02 - h), (x + 0.016, top + 0.02)]
            x += rnd.uniform(0.012, 0.022)
        else:             # rounded shrub
            wdt = rnd.uniform(0.05, 0.10)
            h = rnd.uniform(0.02, 0.045)
            for i in range(9):
                t = i / 8
                pts.append((x + t * wdt, top + 0.02 - h * math.sin(t * math.pi) * (0.85 + 0.3 * rnd.random())))
            x += wdt * 0.9
    for (px, py) in pts:
        ctx.line_to(min(px, x1) * s, py * s)
    ctx.line_to(x1 * s, (top + 0.02) * s)
    ctx.line_to(x1 * s, bottom * s)
    ctx.close_path()
    ctx.fill()


def buck(ctx, s):
    """A whitetail buck's head and neck in profile, facing right, rack up. Coordinates are in the
    mark's unit square; the neck runs down into the brush line."""
    P = lambda x, y: (x * s, y * s)
    W = s
    # neck and head
    ctx.move_to(*P(0.30, 0.76))
    ctx.curve_to(*P(0.33, 0.64), *P(0.37, 0.53), *P(0.43, 0.46))        # back of the neck
    ctx.curve_to(*P(0.46, 0.425), *P(0.50, 0.41), *P(0.535, 0.415))      # poll to forehead
    ctx.curve_to(*P(0.58, 0.425), *P(0.635, 0.475), *P(0.675, 0.515))    # face down to the nose
    ctx.curve_to(*P(0.69, 0.53), *P(0.69, 0.55), *P(0.675, 0.56))        # nose
    ctx.curve_to(*P(0.655, 0.57), *P(0.63, 0.565), *P(0.61, 0.56))       # chin
    ctx.curve_to(*P(0.575, 0.555), *P(0.55, 0.545), *P(0.53, 0.56))      # jaw
    ctx.curve_to(*P(0.505, 0.60), *P(0.50, 0.68), *P(0.52, 0.76))        # throat
    ctx.close_path()
    ctx.fill()
    # ears, laid back
    ctx.move_to(*P(0.47, 0.435))
    ctx.curve_to(*P(0.43, 0.39), *P(0.38, 0.375), *P(0.345, 0.385))
    ctx.curve_to(*P(0.37, 0.43), *P(0.41, 0.475), *P(0.465, 0.48))
    ctx.close_path()
    ctx.fill()
    # rack: far antler first (offset back), then the near one
    for dx, dy, k in ((-0.03, -0.006, 0.74), (0.0, 0.0, 0.82)):
        Q = lambda x, y: P(0.50 + dx + (x - 0.50) * k, 0.42 + dy + (y - 0.42) * k)
        taper(ctx, [Q(0.50, 0.42), Q(0.43, 0.36), Q(0.43, 0.23), Q(0.52, 0.19)], 0.032 * W, 0.024 * W)
        taper(ctx, [Q(0.52, 0.19), Q(0.58, 0.165), Q(0.64, 0.18), Q(0.68, 0.22)], 0.024 * W, 0.010 * W)
        taper(ctx, [Q(0.455, 0.355), Q(0.47, 0.34), Q(0.49, 0.33), Q(0.505, 0.33)], 0.018 * W, 0.008 * W)   # brow
        taper(ctx, [Q(0.475, 0.205), Q(0.475, 0.16), Q(0.48, 0.12), Q(0.495, 0.09)], 0.020 * W, 0.008 * W)  # G2
        taper(ctx, [Q(0.56, 0.172), Q(0.565, 0.13), Q(0.575, 0.10), Q(0.595, 0.075)], 0.018 * W, 0.008 * W) # G3


def mark(ctx, s, mono=None, horizon=True):
    """The Brushline mark in a square of side s: a buck's head in profile against a sun that sits
    on the brush line. mono=(r,g,b) draws a one-colour version (buck and brush cut out)."""
    cx, cy, r, hy = 0.5, 0.47, 0.36, 0.72
    ctx.new_path()
    ctx.save()
    ctx.arc(cx * s, cy * s, r * s, 0, TAU)
    ctx.clip()
    ctx.rectangle(0, 0, s, hy * s)
    ctx.clip()
    if mono:
        ctx.set_source_rgb(*mono)
    else:
        g = cairo.LinearGradient(0, (cy - r) * s, 0, hy * s)
        g.add_color_stop_rgb(0, *SUN_HI)
        g.add_color_stop_rgb(1, *SUN_LO)
        ctx.set_source(g)
    ctx.paint()
    if mono:
        ctx.set_operator(cairo.OPERATOR_CLEAR)
    ctx.set_source_rgb(*INK)
    buck(ctx, s)
    brush(ctx, s, hy - 0.05, color=INK, bottom=hy + 0.01)
    ctx.restore()
    ctx.set_operator(cairo.OPERATOR_OVER)
    if horizon:  # the brush line, running out past the sun and fading
        col = mono or ORANGE
        for side in (-1, 1):
            g = cairo.LinearGradient(cx * s, 0, (cx + side * 0.48) * s, 0)
            g.add_color_stop_rgba(0, *col, 1)
            g.add_color_stop_rgba(0.55, *col, 0.8)
            g.add_color_stop_rgba(1, *col, 0)
            ctx.set_source(g)
            ctx.rectangle(cx * s if side > 0 else (cx - 0.48) * s, (hy - 0.004) * s, 0.48 * s, 0.022 * s)
            ctx.fill()


def surface(w, h, draw):
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, w, h)
    ctx = cairo.Context(surf)
    draw(ctx)
    buf = io.BytesIO()
    surf.write_to_png(buf)
    return Image.open(io.BytesIO(buf.getvalue()))


def background(ctx, size):
    g = cairo.RadialGradient(size * 0.5, size * 0.40, 0, size * 0.5, size * 0.5, size * 0.78)
    g.add_color_stop_rgb(0, *BG2)
    g.add_color_stop_rgb(1, *BG)
    ctx.set_source(g)
    ctx.paint()


def inset(ctx, size, frac, fn, dy=0.0):
    inner = size * frac
    ctx.save()
    ctx.translate((size - inner) / 2, (size - inner) / 2 + dy * size)
    fn(ctx, inner)
    ctx.restore()


def wordmark(ctx, x, y, px, color=WHITE, accent=ORANGE):
    """BRUSHLINE set in Anton, with LINE in blaze orange. Returns the width drawn."""
    ctx.select_font_face('Anton', cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_NORMAL)
    ctx.set_font_size(px)
    ctx.move_to(x, y)
    ctx.set_source_rgb(*color)
    ctx.show_text('BRUSH')
    ctx.set_source_rgb(*accent)
    ctx.show_text('LINE')
    return ctx.get_current_point()[0] - x


def lockup(path, h=240, tagline=None, bg=False):
    """Mark + wordmark side by side, on transparent (or the dark field)."""
    w = int(h * (4.3 if not tagline else 4.9))
    def draw(c):
        if bg:
            background(c, w)
        mark(c, h)
        wordmark(c, h * 1.06, h * 0.70, h * 0.56)
        if tagline:
            c.select_font_face('Inter', cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
            c.set_font_size(h * 0.13)
            c.set_source_rgb(*DIM)
            c.move_to(h * 1.08, h * 0.90)
            c.show_text(tagline)
    img = surface(w, h, draw)
    img.crop(img.getbbox() if not bg else (0, 0, w, h)).save(path)


# ---- tab icons: white on transparent, tinted in the app ----

def tab_icon(name, draw, n=96):
    def d(c):
        c.set_source_rgb(1, 1, 1)
        c.set_line_cap(cairo.LINE_CAP_ROUND)
        c.set_line_join(cairo.LINE_JOIN_ROUND)
        c.set_line_width(n * 0.085)
        draw(c, n)
    surface(n, n, d).save(os.path.join(UI, f'tab-{name}.png'))


def ic_check(c, n):  # reticle
    c.arc(n / 2, n / 2, n * 0.32, 0, TAU); c.stroke()
    for (a, b, d, e) in [(0.5, 0.06, 0.5, 0.30), (0.5, 0.70, 0.5, 0.94), (0.06, 0.5, 0.30, 0.5), (0.70, 0.5, 0.94, 0.5)]:
        c.move_to(a * n, b * n); c.line_to(d * n, e * n); c.stroke()
    c.arc(n / 2, n / 2, n * 0.06, 0, TAU); c.fill()


def ic_spread(c, n):  # simple rack outline with a measuring arrow under it
    for side in (-1, 1):
        X = lambda x: n * (0.5 + side * x)
        c.move_to(X(0.06), n * 0.56)
        c.curve_to(X(0.30), n * 0.56, X(0.42), n * 0.50, X(0.40), n * 0.24)
        c.stroke()
        c.move_to(X(0.22), n * 0.54); c.line_to(X(0.20), n * 0.30); c.stroke()
    y = n * 0.80
    c.move_to(n * 0.12, y); c.line_to(n * 0.88, y); c.stroke()
    for sx in (0.12, 0.88):
        d = 0.09 if sx < 0.5 else -0.09
        c.move_to((sx + d) * n, y - 0.08 * n); c.line_to(sx * n, y); c.line_to((sx + d) * n, y + 0.08 * n); c.stroke()


def ic_cam(c, n):  # trail camera body with lens and IR panel
    def rr(x, y, w, h, r):
        c.new_sub_path()
        c.arc(x + w - r, y + r, r, -TAU / 4, 0); c.arc(x + w - r, y + h - r, r, 0, TAU / 4)
        c.arc(x + r, y + h - r, r, TAU / 4, TAU / 2); c.arc(x + r, y + r, r, TAU / 2, 3 * TAU / 4); c.close_path()
    rr(n * 0.18, n * 0.08, n * 0.64, n * 0.84, n * 0.12); c.stroke()
    c.arc(n / 2, n * 0.58, n * 0.15, 0, TAU); c.stroke()
    for i in range(3):
        c.arc(n * (0.38 + i * 0.12), n * 0.25, n * 0.035, 0, TAU); c.fill()


def ic_log(c, n):  # notebook with a pencil line
    c.rectangle(n * 0.20, n * 0.10, n * 0.56, n * 0.80); c.stroke()
    for y in (0.34, 0.50, 0.66):
        c.move_to(n * 0.34, n * y); c.line_to(n * 0.62, n * y); c.stroke()
    c.move_to(n * 0.20, n * 0.10); c.line_to(n * 0.20, n * 0.90); c.stroke()


def ic_rules(c, n):  # open book
    c.move_to(n * 0.5, n * 0.24)
    c.curve_to(n * 0.38, n * 0.14, n * 0.20, n * 0.14, n * 0.08, n * 0.20)
    c.line_to(n * 0.08, n * 0.80)
    c.curve_to(n * 0.20, n * 0.74, n * 0.38, n * 0.74, n * 0.5, n * 0.84)
    c.curve_to(n * 0.62, n * 0.74, n * 0.80, n * 0.74, n * 0.92, n * 0.80)
    c.line_to(n * 0.92, n * 0.20)
    c.curve_to(n * 0.80, n * 0.14, n * 0.62, n * 0.14, n * 0.5, n * 0.24)
    c.close_path(); c.stroke()
    c.move_to(n * 0.5, n * 0.24); c.line_to(n * 0.5, n * 0.84); c.stroke()


def topo(path, w=1200, h=600):
    """Faint topographic contour lines for the hero card background."""
    def d(c):
        c.set_line_width(2)
        rnd = random.Random(3)
        hills = [(rnd.uniform(0, w), rnd.uniform(0, h), rnd.uniform(160, 380)) for _ in range(4)]
        for (hx, hy, R) in hills:
            for k in range(1, 9):
                rad = R * k / 8
                c.set_source_rgba(*ORANGE, 0.07 + 0.015 * (8 - k))
                for i in range(181):
                    t = i / 180 * TAU
                    wob = 1 + 0.12 * math.sin(3 * t + hx) + 0.07 * math.sin(5 * t + hy)
                    x, y = hx + rad * wob * math.cos(t), hy + rad * wob * 0.62 * math.sin(t)
                    (c.move_to if i == 0 else c.line_to)(x, y)
                c.close_path(); c.stroke()
    surface(w, h, d).save(path)


def main():
    os.makedirs(BRAND, exist_ok=True)
    os.makedirs(UI, exist_ok=True)
    os.makedirs(os.path.join(OUT, 'store'), exist_ok=True)
    s = 1024
    # iOS / store icon: full bleed, no alpha (Apple rejects alpha)
    surface(s, s, lambda c: (background(c, s), inset(c, s, 0.94, mark, 0.08))).convert('RGB').save(os.path.join(OUT, 'icon.png'))
    surface(s, s, lambda c: (background(c, s), inset(c, s, 0.94, mark, 0.08))).convert('RGB').resize((512, 512), Image.LANCZOS).save(os.path.join(OUT, 'store', 'google-play-icon-512.png'))
    # Android adaptive icon: content inside the 66% safe circle
    surface(s, s, lambda c: inset(c, s, 0.68, mark, 0.06)).save(os.path.join(OUT, 'android-icon-foreground.png'))
    surface(s, s, lambda c: background(c, s)).convert('RGB').save(os.path.join(OUT, 'android-icon-background.png'))
    surface(s, s, lambda c: inset(c, s, 0.68, lambda cc, n: mark(cc, n, mono=WHITE), 0.06)).save(os.path.join(OUT, 'android-icon-monochrome.png'))
    surface(s, s, lambda c: inset(c, s, 0.95, mark)).save(os.path.join(OUT, 'splash-icon.png'))
    surface(256, 256, lambda c: (background(c, 256), inset(c, 256, 1.0, mark, 0.09))).convert('RGB').resize((48, 48), Image.LANCZOS).save(os.path.join(OUT, 'favicon.png'))
    # brand files
    surface(s, s, lambda c: mark(c, s)).save(os.path.join(BRAND, 'brushline-mark.png'))
    lockup(os.path.join(BRAND, 'brushline-logo.png'), 240)
    lockup(os.path.join(BRAND, 'brushline-logo-tagline.png'), 240, tagline='Know before you take the shot.')
    lockup(os.path.join(UI, 'header-logo.png'), 120)
    surface(120, 120, lambda c: mark(c, 120)).save(os.path.join(UI, 'mark-small.png'))
    # Play Store feature graphic, 1024 x 500
    def feature(c):
        background(c, 1024)
        c.save(); c.translate(70, 70); mark(c, 360); c.restore()
        wordmark(c, 470, 270, 118)
        c.select_font_face('Inter', cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
        c.set_font_size(34); c.set_source_rgb(*DIM)
        c.move_to(474, 330); c.show_text('Know before you take the shot.')
    surface(1024, 500, feature).convert('RGB').save(os.path.join(OUT, 'store', 'play-feature-graphic.png'))
    for name, fn in [('check', ic_check), ('spread', ic_spread), ('cam', ic_cam), ('log', ic_log), ('rules', ic_rules)]:
        tab_icon(name, fn)
    topo(os.path.join(UI, 'topo.png'))
    print('brand art written to assets/')


if __name__ == '__main__':
    main()
