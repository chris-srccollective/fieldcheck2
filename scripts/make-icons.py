# Draws FieldCheck's app icons: a blaze-orange scope reticle around a white set of antlers,
# on the app's dark field green. Run: python3 scripts/make-icons.py  (needs cairocffi, Pillow)
import cairocffi as cairo
from PIL import Image
import io, os

BG = (0x0E / 255, 0x12 / 255, 0x0F / 255)
BG2 = (0x1B / 255, 0x24 / 255, 0x1C / 255)
ORANGE = (1.0, 0x7A / 255, 0x1A / 255)
WHITE = (0.96, 0.97, 0.94)
OUT = os.path.join(os.path.dirname(__file__), '..', 'assets')


def antler(ctx, s, flip):
    """One antler in a unit box; flip mirrors it to the right side."""
    def P(x, y):
        return ((1 - x) if flip else x) * s, y * s
    ctx.set_line_cap(cairo.LINE_CAP_ROUND)
    ctx.set_line_join(cairo.LINE_JOIN_ROUND)
    ctx.set_line_width(0.058 * s)
    # main beam: out and up from the skull, tip curling slightly forward
    ctx.move_to(*P(0.475, 0.60))
    ctx.curve_to(*P(0.37, 0.585), *P(0.235, 0.53), *P(0.215, 0.40))
    ctx.curve_to(*P(0.205, 0.32), *P(0.225, 0.27), *P(0.265, 0.235))
    ctx.stroke()
    # brow tine and two upright tines
    for (x0, y0, x1, y1) in [(0.405, 0.585, 0.40, 0.505), (0.315, 0.55, 0.335, 0.405), (0.235, 0.47, 0.275, 0.33)]:
        ctx.move_to(*P(x0, y0))
        ctx.line_to(*P(x1, y1))
        ctx.stroke()


def mark(ctx, s, ring=ORANGE, horns=WHITE):
    """Reticle + antlers drawn in a square of side s."""
    c = s / 2
    ctx.set_source_rgb(*ring)
    ctx.set_line_width(0.06 * s)
    ctx.arc(c, c, 0.40 * s, 0, 6.2832)
    ctx.stroke()
    ctx.set_line_cap(cairo.LINE_CAP_BUTT)
    ctx.set_line_width(0.05 * s)
    for (x0, y0, x1, y1) in [(0.5, 0.02, 0.5, 0.17), (0.5, 0.83, 0.5, 0.98), (0.02, 0.5, 0.17, 0.5), (0.83, 0.5, 0.98, 0.5)]:
        ctx.move_to(x0 * s, y0 * s)
        ctx.line_to(x1 * s, y1 * s)
        ctx.stroke()
    # antlers, scaled into the middle of the reticle
    k = 0.76
    ctx.save()
    ctx.translate(s * (1 - k) / 2, s * 0.155)
    ctx.set_source_rgb(*horns)
    antler(ctx, s * k, False)
    antler(ctx, s * k, True)
    ctx.arc(s * k / 2, 0.625 * s * k, 0.07 * s * k, 0, 6.2832)  # skull cap where they meet
    ctx.fill()
    ctx.restore()


def surface(size, draw, alpha=True):
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, size, size)
    ctx = cairo.Context(surf)
    draw(ctx)
    buf = io.BytesIO()
    surf.write_to_png(buf)
    img = Image.open(io.BytesIO(buf.getvalue()))
    return img if alpha else img.convert('RGB')


def background(ctx, size):
    g = cairo.RadialGradient(size * 0.5, size * 0.42, 0, size * 0.5, size * 0.5, size * 0.75)
    g.add_color_stop_rgb(0, *BG2)
    g.add_color_stop_rgb(1, *BG)
    ctx.set_source(g)
    ctx.paint()


def inset(ctx, size, frac, fn):
    """Draw fn(ctx, inner) centered, scaled to frac of size."""
    inner = size * frac
    ctx.save()
    ctx.translate((size - inner) / 2, (size - inner) / 2)
    fn(ctx, inner)
    ctx.restore()


def main():
    # iOS / store icon: full bleed, no transparency (Apple rejects alpha)
    s = 1024
    surface(s, lambda c: (background(c, s), inset(c, s, 0.80, mark)), alpha=False).save(os.path.join(OUT, 'icon.png'))
    # Android adaptive icon: content inside the 66% safe circle
    s = 1024
    surface(s, lambda c: inset(c, s, 0.60, mark)).save(os.path.join(OUT, 'android-icon-foreground.png'))
    surface(s, lambda c: background(c, s), alpha=False).save(os.path.join(OUT, 'android-icon-background.png'))
    surface(s, lambda c: inset(c, s, 0.60, lambda cc, n: mark(cc, n, WHITE, WHITE))).save(os.path.join(OUT, 'android-icon-monochrome.png'))
    # Splash: mark on transparent, the splash background colour comes from app.json
    surface(1024, lambda c: inset(c, 1024, 0.9, mark)).save(os.path.join(OUT, 'splash-icon.png'))
    # Web favicon
    surface(256, lambda c: (background(c, 256), inset(c, 256, 0.84, mark)), alpha=False).resize((48, 48), Image.LANCZOS).save(os.path.join(OUT, 'favicon.png'))
    print('icons written to assets/')


if __name__ == '__main__':
    main()
