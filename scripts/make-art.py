"""Turns the generated pictures in games/<id>/assets/source/ into the sprite sheets the games use.

The source pictures came from an image generator (prompts in source/PROMPTS.md). They are close to
a grid but not exactly one, so characters and objects are cut out by their outlines, not by cell:
the magenta background is removed, each figure is found as a block of what is left, and each is
placed in a square cell in the way its kind needs (see PLACE). Figures that are frames of one
thing share a scale, so nothing changes size as it animates.

Run from the repository root:  python3 scripts/make-art.py   (needs Pillow and numpy)
"""

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageOps

GAMES = Path(__file__).resolve().parent.parent / "games"
ROOT = GAMES / "dawn-bell" / "assets"
# Pixel art (the RPG) is cut into small cells with hard edges; everything else into large, smooth ones.
CELL = 48
SMOOTH = 128


def runs(flags, min_len):
    """Start and end of each stretch of True at least min_len long."""
    out, start = [], None
    for i, flag in enumerate(list(flags) + [False]):
        if flag and start is None:
            start = i
        elif not flag and start is not None:
            if i - start >= min_len:
                out.append((start, i))
            start = None
    return out


def figures(path, soft=False):
    """Every figure of a picture on magenta, as RGBA crops, row by row and left to right."""
    rgb = np.asarray(Image.open(path).convert("RGB")).astype(int)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    # Magenta at any brightness (the lines between cells are a dark one): red and blue equal and
    # well above green. A violet has less red than blue, a pink more green; both are kept.
    solid = ~((r - g > 60) & (b - g > 60) & (abs(r - b) < 40))
    if soft:
        # A painting has violets and pinks of its own: only the flat background itself is taken for magenta, and
        # then whatever is tinted with it in a narrow band along each outline (a glow, a blended edge).
        solid = ~((r > 190) & (b > 190) & (g < 90) & (abs(r - b) < 50))
        inner = np.asarray(Image.fromarray((solid * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(13))) > 0
        solid &= inner | ~((r - g > 60) & (b - g > 60) & (r > b - 30))
    # The generator drew thin black lines between cells: a line is black nearly all the way across.
    black = rgb.max(axis=2) < 70
    # (Not merely mostly black: a column through two heads of dark hair is that too.)
    solid[black.mean(axis=1) > 0.9, :] = False
    solid[:, black.mean(axis=0) > 0.9] = False
    out = []
    for top, bottom in runs(solid.any(axis=1), 40):
        row = []
        for left, right in runs(solid[top:bottom].any(axis=0), 60):
            box = solid[top:bottom, left:right]
            ys = np.where(box.any(axis=1))[0]
            y0, y1 = top + ys[0], top + ys[-1] + 1
            # Pull the edge in by a pixel: what is left of the magenta after JPEG compression lives there.
            alpha = Image.fromarray((solid[y0:y1, left:right] * 255).astype(np.uint8))
            alpha = alpha.filter(ImageFilter.MinFilter(3))
            if soft:  # a painted edge is blended with the magenta for a pixel or two more; take that off, then soften
                alpha = alpha.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))
            crop = Image.fromarray(rgb[y0:y1, left:right].astype(np.uint8)).convert("RGBA")
            crop.putalpha(alpha)
            row.append(crop)
        out.append(row)
    return out


def shrink(figure, size, soft=False):
    """A figure resized to (w, h): with crisp edges (a pixel is there or it is not), or `soft`, with smooth ones."""
    w, h = max(1, round(size[0])), max(1, round(size[1]))
    premultiplied = np.asarray(figure).astype(float)
    premultiplied[..., :3] *= premultiplied[..., 3:] / 255
    if soft:
        small = np.asarray(Image.fromarray(premultiplied.astype(np.uint8)).resize((w, h), Image.LANCZOS)).astype(float)
        alpha = small[..., 3:]
        colour = np.where(alpha > 0, small[..., :3] * 255 / np.maximum(alpha, 1), 0)
        return Image.fromarray(np.dstack([colour, alpha]).clip(0, 255).astype(np.uint8))
    small = np.asarray(Image.fromarray(premultiplied.astype(np.uint8)).resize((w, h), Image.BOX)).astype(float)
    alpha = small[..., 3:]
    colour = np.where(alpha > 0, small[..., :3] * 255 / np.maximum(alpha, 1), 0)
    return Image.fromarray(np.dstack([colour, np.where(alpha >= 128, 255, 0)]).clip(0, 255).astype(np.uint8))


PLACE = ("stand", "centre", "fill", "tall", "top")
# A vine or a root drawn to scale is a hairline in a small cell; it is made this much thicker.
THICKEN = 2.2


def place(figure, how, scale, cell_size=CELL):
    """One figure in a transparent cell. `how` is one of PLACE; `scale` is shared by the figure's group."""
    CELL, soft = cell_size, cell_size != 48
    cell = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
    if how == "fill":  # a block that is the whole cell
        cell.alpha_composite(shrink(figure, (CELL, CELL), soft))
    elif how == "tall":  # reaches the top and the bottom, so stacked cells join (a vine)
        small = shrink(figure, (min(CELL, THICKEN * figure.width * CELL / figure.height), CELL), soft)
        cell.alpha_composite(small, ((CELL - small.width) // 2, 0))
    elif how == "top":  # reaches both sides, along the top of the cell (something to hang from)
        small = shrink(figure, (CELL, THICKEN * figure.height * CELL / figure.width), soft)
        cell.alpha_composite(small, (0, round(CELL * 0.1)))
    else:  # whole, on the bottom edge ("stand") or in the middle ("centre")
        small = shrink(figure, (figure.width * scale, figure.height * scale), soft)
        y = CELL - small.height - round(CELL / 48) if how == "stand" else (CELL - small.height) // 2
        cell.alpha_composite(small, ((CELL - small.width) // 2, y))
    return cell


def sheet(cells, columns, CELL=CELL):
    rows = -(-len(cells) // columns)
    out = Image.new("RGBA", (columns * CELL, rows * CELL), (0, 0, 0, 0))
    for i, cell in enumerate(cells):
        out.alpha_composite(cell, ((i % columns) * CELL, (i // columns) * CELL))
    return out


def cut_out(game, name, plan, columns=4, pick=None, cell=SMOOTH):
    """Writes games/<game>/assets/<name>.png from source/<name>.jpg.

    `plan` gives, for each figure in reading order, how to place it and which group it scales
    with: "stand:keeper". One entry alone is used for every figure.
    """
    assets = GAMES / game / "assets"
    found = figures(assets / "source" / f"{name}.jpg", soft=cell != CELL)
    chosen = pick(found) if pick else [figure for row in found for figure in row]
    plan = plan * len(chosen) if len(plan) == 1 else plan
    assert len(plan) == len(chosen), f"{game}/{name}: {len(chosen)} figures found, {len(plan)} planned"
    hows, groups = zip(*[(entry.split(":") + [str(i)])[:2] for i, entry in enumerate(plan)])
    assert all(how in PLACE for how in hows), hows
    largest = {}
    for figure, group in zip(chosen, groups):
        largest[group] = max(largest.get(group, 0), figure.width, figure.height)
    cells = [place(figure, how, cell * (1 - 4 / 48) / largest[group], cell) for figure, how, group in zip(chosen, hows, groups)]
    sheet(cells, columns, cell).save(assets / f"{name}.png")
    print(f"{game}/{name}.png: {len(chosen)} figures")


def terrain():
    """Twelve ground tiles: the middle of each cell of a 4 x 3 picture, where the pattern has no border."""
    picture = Image.open(ROOT / "source" / "terrain.jpg").convert("RGB")
    cw, ch = picture.width / 4, picture.height / 3
    side = 150
    cells = []
    for i in range(12):
        cx, cy = (i % 4 + 0.5) * cw, (i // 4 + 0.5) * ch
        # The cave wall is rock above and shadow below; its tile is the rock.
        if i == 11:
            cy -= 55
        box = tuple(round(v) for v in (cx - side / 2, cy - side / 2, cx + side / 2, cy + side / 2))
        tile = picture.crop(box).resize((CELL, CELL), Image.BOX)
        # The meadow came out a neon green that tires the eye across a whole map; calm it.
        if i == 0:
            tile = ImageEnhance.Brightness(ImageEnhance.Color(tile).enhance(0.62)).enhance(0.86)
        cells.append(tile.convert("RGBA"))
    sheet(cells, 4).save(ROOT / "terrain.png")
    print("dawn-bell/terrain.png: 12 tiles")


def hero(rows):
    """Four steps for each way of facing, in sheet order: down, left, right, up.

    The picture has a row each for front, side (facing right) and back; left is the side row mirrored.
    """
    front, side, back = rows
    return [*front, *[ImageOps.mirror(f) for f in side], *side, *back]


terrain()
cut_out("dawn-bell", "hero", ["stand:hero"], pick=hero, cell=CELL)
cut_out("dawn-bell", "things", ["stand:all"], cell=CELL)
cut_out("lantern-keeper", "sprites", ["fill", "centre", *["stand:lantern"] * 3, *["stand:keeper"] * 3])
cut_out("pebble-pop", "sprites", ["centre:pebble"], columns=5)
cut_out("mosaic-drop", "sprites", ["fill"], columns=5)
cut_out(
    "glowroot",
    "sprites",
    ["fill", "fill", "tall", "top", "centre:seed", "centre:seed", "centre", "stand:beetle", "stand:beetle", *["stand:spirit"] * 3],
    # The generator drew the beetle four times: the two in the second row are kept.
    pick=lambda rows: [*rows[0], *rows[1][:5], *rows[2][2:]],
)


def both_ways(rows):
    """The picture's 16 figures, then the hare and the grubs again looking the other way."""
    flat = [figure for row in rows for figure in row]
    # The grubs were drawn looking right; the sheet has them looking left first.
    grubs = flat[10:12]
    return [*flat[:10], *[ImageOps.mirror(f) for f in grubs], *flat[12:], *[ImageOps.mirror(f) for f in flat[12:16]], *grubs]


cut_out(
    "juniper-hop",
    "sprites",
    [*["fill"] * 6, "centre:acorn", "centre:acorn", "stand", "stand", "stand:grub", "stand:grub", *["stand:hare"] * 8, "stand:grub", "stand:grub"],
    pick=both_ways,
)
cut_out(
    "moth-watch",
    "sprites",
    ["centre:moth", "centre:moth", "centre:hawk", "centre:hawk", "stand", "fill", "fill", "fill", "centre", "centre"],
    columns=5,
)
cut_out("stoneloft", "sprites", ["fill"])
cut_out("juniper-hop", "parts", ["top", "fill", "fill", "fill"])


def stones():
    """Grove Doubles: the numbered stones are drawn here, not generated — a number has to be exact.

    Seventeen stones, 2 to 131072 (the game has no last one), growing from moss to gold to violet to night, and one standing stone.
    """
    from PIL import ImageDraw, ImageFont

    size = 128
    hues = ["#3b5d4a", "#4c7a55", "#5f9960", "#7fb069", "#a7c957", "#d4d05a", "#e9c46a", "#f4a261", "#e76f51", "#d1495b", "#9d4edd", "#5a67d8", "#3d7fc4", "#2a9d8f", "#264653", "#3a2a55", "#1c1c2b"]
    fonts = ["/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "C:/Windows/Fonts/arialbd.ttf"]
    path = next((f for f in fonts if Path(f).exists()), None)

    def shade(hex_colour, by):
        r, g, b = (int(hex_colour[i : i + 2], 16) for i in (1, 3, 5))
        return tuple(max(0, min(255, round(c * by))) for c in (r, g, b)) + (255,)

    def stone(colour, label):
        cell = Image.new("RGBA", (size * 4, size * 4), (0, 0, 0, 0))
        draw = ImageDraw.Draw(cell)
        s = size * 4
        draw.rounded_rectangle((12, 12, s - 12, s - 12), radius=44, fill=shade(colour, 0.55))
        draw.rounded_rectangle((12, 12, s - 12, s - 28), radius=44, fill=shade(colour, 1.0))
        draw.rounded_rectangle((28, 24, s - 28, 60), radius=18, fill=shade(colour, 1.18))
        if label:
            points = {1: 132, 2: 116, 3: 92, 4: 74, 5: 60, 6: 50}[len(label)]
            font = ImageFont.truetype(path, points) if path else ImageFont.load_default(points)
            dark = int(colour[1:3], 16) * 0.3 + int(colour[3:5], 16) * 0.59 + int(colour[5:7], 16) * 0.11 > 150
            box = draw.textbbox((0, 0), label, font=font)
            at = ((s - box[2] - box[0]) / 2, (s - 16 - box[3] - box[1]) / 2)
            draw.text(at, label, font=font, fill=(30, 40, 34, 255) if dark else (245, 245, 235, 255))
        return cell.resize((size, size), Image.LANCZOS)

    cells = [stone(hue, str(2 ** (i + 1))) for i, hue in enumerate(hues)] + [stone("#565f89", "")]
    out = Image.new("RGBA", (size * 6, size * 3), (0, 0, 0, 0))
    for i, cell in enumerate(cells):
        out.alpha_composite(cell, ((i % 6) * size, (i // 6) * size))
    out.save(GAMES / "grove-doubles" / "assets" / "stones.png")
    print(f"grove-doubles/stones.png: {len(cells)} stones")


stones()


def picture(game, name, across, cell):
    """A picture puzzle: the middle square of the source, cut into `across` by `across` pieces of `cell` pixels."""
    assets = GAMES / game / "assets"
    source = Image.open(assets / "source" / f"{name}.jpg").convert("RGBA")
    side = min(source.size)
    left = (source.width - side) // 2
    whole = source.crop((left, 0, left + side, side)).resize((across * cell, across * cell), Image.LANCZOS)
    whole.save(assets / f"{name}.png")
    print(f"{game}/{name}.png: {across * across} pieces")


picture("harbour-fresco", "picture", 4, 160)
cut_out(
    "glassworks",
    "sprites",
    [*["fill"] * 7, "centre", "fill", "fill", "fill", "centre"],
    # Five panes, two marbles and four pieces of tray were drawn; the game has four, one and three.
    pick=lambda rows: [*rows[0][:4], *rows[1][:4], rows[2][0], rows[2][1], rows[2][3], rows[2][4]],
)


def mahjong():
    """Ivory Pairs: the faces of a mahjong set, drawn here — numbers and characters have to be exact.

    34 tiles in rows of 9: circles 1-9, bamboo 1-9, characters 1-9, then the four winds and the three dragons.
    A tile is taller than it is wide, three to four, as the real ones are.
    """
    from PIL import ImageFont

    cell, scale = (SMOOTH * 3 // 4, SMOOTH), 3
    wide_px, big = cell[0] * scale, cell[1] * scale
    fonts = [
        "/System/Library/Fonts/ヒラギノ明朝 ProN.ttc",
        "/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc",
        "/usr/share/fonts/truetype/noto/NotoSerifCJK-Bold.ttc",
        "C:/Windows/Fonts/msmincho.ttc",
    ]
    path = next((f for f in fonts if Path(f).exists()), None)
    assert path, "mahjong tiles need a font with Chinese characters; none of the known ones is installed"
    red, green, blue, ink = "#c0392b", "#1e8449", "#1f4e9c", "#1c2733"

    def blank():
        tile = Image.new("RGBA", (wide_px, big), (0, 0, 0, 0))
        pen = ImageDraw.Draw(tile)
        m, r = 0.045 * wide_px, 0.14 * wide_px
        pen.rounded_rectangle((m, m, wide_px - m, big - m), radius=r, fill="#3a3226")
        pen.rounded_rectangle((m + 5, m + 5, wide_px - m - 5, big - m - 5), radius=r - 4, fill="#c9a86a")
        pen.rounded_rectangle((m + 5, m + 5, wide_px - m - 5, big - m - 0.07 * big), radius=r - 4, fill="#fbf6e6")
        pen.rounded_rectangle((m + 14, m + 12, wide_px - m - 14, m + 0.08 * big), radius=r - 10, fill="#fffdf4")
        return tile, pen

    # The face is drawn from 0.15 to 0.85 across and 0.12 to 0.82 down; `face` is its width, which sizes what is drawn in it.
    face = 0.7 * wide_px

    def at(u, v):
        return (0.15 + 0.7 * u) * wide_px, (0.12 + 0.7 * v) * big

    spots = {
        1: [(0.5, 0.5)],
        2: [(0.5, 0.24), (0.5, 0.76)],
        3: [(0.2, 0.2), (0.5, 0.5), (0.8, 0.8)],
        4: [(0.25, 0.25), (0.75, 0.25), (0.25, 0.75), (0.75, 0.75)],
        5: [(0.2, 0.2), (0.8, 0.2), (0.5, 0.5), (0.2, 0.8), (0.8, 0.8)],
        6: [(0.28, 0.18), (0.72, 0.18), (0.28, 0.5), (0.72, 0.5), (0.28, 0.82), (0.72, 0.82)],
        7: [(0.18, 0.12), (0.5, 0.24), (0.82, 0.36), (0.28, 0.62), (0.72, 0.62), (0.28, 0.88), (0.72, 0.88)],
        8: [(0.28, y) for y in (0.14, 0.38, 0.62, 0.86)] + [(0.72, y) for y in (0.14, 0.38, 0.62, 0.86)],
        9: [(x, y) for y in (0.18, 0.5, 0.82) for x in (0.18, 0.5, 0.82)],
    }
    spot_colours = {
        1: [red],
        2: [green, blue],
        3: [blue, red, green],
        4: [blue, green, green, blue],
        5: [blue, green, red, green, blue],
        6: [green, green, red, red, red, red],
        7: [green, green, green, red, red, red, red],
        8: [blue] * 8,
        9: [blue] * 3 + [red] * 3 + [green] * 3,
    }

    def circles(n):
        tile, pen = blank()
        radius = {1: 0.3, 2: 0.2, 3: 0.15, 4: 0.17, 5: 0.14, 6: 0.135, 7: 0.115, 8: 0.11, 9: 0.125}[n] * face
        for (u, v), colour in zip(spots[n], spot_colours[n]):
            x, y = at(u, v)
            pen.ellipse((x - radius, y - radius, x + radius, y + radius), fill=colour)
            pen.ellipse((x - radius * 0.72, y - radius * 0.72, x + radius * 0.72, y + radius * 0.72), fill="#fbf6e6")
            pen.ellipse((x - radius * 0.5, y - radius * 0.5, x + radius * 0.5, y + radius * 0.5), fill=colour)
            if n == 1:
                for k in range(8):
                    a = k * np.pi / 4
                    px, py = x + radius * 0.86 * np.cos(a), y + radius * 0.86 * np.sin(a)
                    pen.ellipse((px - radius * 0.07, py - radius * 0.07, px + radius * 0.07, py + radius * 0.07), fill="#fbf6e6")
                pen.ellipse((x - radius * 0.2, y - radius * 0.2, x + radius * 0.2, y + radius * 0.2), fill="#fbf6e6")
        return tile

    sticks = {
        1: [(0.5, 0.5)],
        2: [(0.5, 0.25), (0.5, 0.75)],
        3: [(0.5, 0.25), (0.28, 0.75), (0.72, 0.75)],
        4: [(0.28, 0.25), (0.72, 0.25), (0.28, 0.75), (0.72, 0.75)],
        5: [(0.2, 0.25), (0.8, 0.25), (0.5, 0.5), (0.2, 0.75), (0.8, 0.75)],
        6: [(x, y) for y in (0.25, 0.75) for x in (0.2, 0.5, 0.8)],
        7: [(0.5, 0.17)] + [(x, y) for y in (0.5, 0.83) for x in (0.2, 0.5, 0.8)],
        8: [(x, y) for y in (0.25, 0.75) for x in (0.14, 0.38, 0.62, 0.86)],
        9: [(x, y) for y in (0.17, 0.5, 0.83) for x in (0.2, 0.5, 0.8)],
    }
    stick_colours = {5: [green, green, red, green, green], 7: [red] + [green] * 6, 9: [green, red, green] * 3, 1: [green]}

    def bamboo(n):
        tile, pen = blank()
        tall = {1: 0.74, 2: 0.4, 3: 0.4, 4: 0.4, 5: 0.34, 6: 0.4, 7: 0.27, 8: 0.4, 9: 0.27}[n] * 0.7 * big
        wide = (0.2 if n == 1 else 0.11) * face
        colours = stick_colours.get(n, [green] * n)
        for (u, v), colour in zip(sticks[n], colours):
            x, y = at(u, v)
            pen.rounded_rectangle((x - wide / 2, y - tall / 2, x + wide / 2, y + tall / 2), radius=wide * 0.35, fill=colour)
            for k in (-0.5, 0, 0.5):  # the joints of the cane
                pen.rounded_rectangle((x - wide * 0.72, y + k * tall - wide * 0.16, x + wide * 0.72, y + k * tall + wide * 0.16), radius=wide * 0.14, fill=colour)
            pen.line((x - wide * 0.14, y - tall * 0.4, x - wide * 0.14, y + tall * 0.4), fill="#fbf6e6", width=max(2, round(wide * 0.14)))
        return tile

    def written(top, bottom=None, colour=ink, bottom_colour=red):
        tile, pen = blank()
        if bottom is None:
            font = ImageFont.truetype(path, round(0.86 * face), index=1)
            pen.text(at(0.5, 0.5), top, font=font, fill=colour, anchor="mm")
        else:
            pen.text(at(0.5, 0.22), top, font=ImageFont.truetype(path, round(0.52 * face), index=1), fill=colour, anchor="mm")
            pen.text(at(0.5, 0.72), bottom, font=ImageFont.truetype(path, round(0.6 * face), index=1), fill=bottom_colour, anchor="mm")
        return tile

    def frame():
        """The white dragon: an empty frame."""
        tile, pen = blank()
        (x0, y0), (x1, y1) = at(0.1, 0.06), at(0.9, 0.94)
        pen.rounded_rectangle((x0, y0, x1, y1), radius=0.04 * face, outline=blue, width=round(0.05 * face))
        pen.rounded_rectangle((x0 + 0.09 * face, y0 + 0.09 * face, x1 - 0.09 * face, y1 - 0.09 * face), radius=0.03 * face, outline=blue, width=round(0.018 * face))
        return tile

    faces = [circles(n) for n in range(1, 10)] + [bamboo(n) for n in range(1, 10)]
    faces += [written(numeral, "萬") for numeral in "一二三四五六七八九"]
    faces += [written(wind, colour=ink) for wind in "東南西北"] + [written("中", colour=red), written("發", colour=green), frame()]
    columns = 9
    out = Image.new("RGBA", (columns * cell[0], -(-len(faces) // columns) * cell[1]), (0, 0, 0, 0))
    for i, drawn in enumerate(faces):
        out.alpha_composite(drawn.resize(cell, Image.LANCZOS), ((i % columns) * cell[0], (i // columns) * cell[1]))
    out.save(GAMES / "ivory-pairs" / "assets" / "tiles.png")
    print(f"ivory-pairs/tiles.png: {len(faces)} faces")


mahjong()


def shaded(game, name, by):
    """Adds a darker copy of every picture below the sheet: a tile that cannot be taken yet."""
    path = GAMES / game / "assets" / f"{name}.png"
    bright = Image.open(path).convert("RGBA")
    dark = ImageEnhance.Brightness(bright.convert("RGB")).enhance(by).convert("RGBA")
    dark.putalpha(bright.getchannel("A"))
    out = Image.new("RGBA", (bright.width, bright.height * 2), (0, 0, 0, 0))
    out.alpha_composite(bright, (0, 0))
    out.alpha_composite(dark, (0, bright.height))
    out.save(path)


shaded("ivory-pairs", "tiles", 0.55)


def pipes():
    """Millrace: pipe pieces drawn exactly, so that their ends meet from cell to cell.

    48 cells in rows of 8: (dry, wet, source) x (end, straight, elbow, tee) x four quarter turns.
    Turn 0 opens: end up; straight up and down; elbow up and right; tee up, right and down.
    """
    cell, scale = 128, 2
    big = cell * scale
    opens = {"end": "u", "straight": "ud", "elbow": "ur", "tee": "urd"}
    looks = [("#5b6472", "#8b95a5", None), ("#2f6fb3", "#59b7ff", None), ("#2f6fb3", "#59b7ff", "#e0af68")]
    sheet = Image.new("RGBA", (cell * 8, cell * 6), (0, 0, 0, 0))
    mid, half, core = big // 2, int(big * 0.19), int(big * 0.09)
    arms = {"u": (mid, 0), "r": (big, mid), "d": (mid, big), "l": (0, mid)}
    for look, (rim, flow, hub) in enumerate(looks):
        for kind_index, (kind, base) in enumerate(opens.items()):
            for turns in range(4):
                ends = ["urdl"[("urdl".index(e) + turns) % 4] for e in base]
                tile = Image.new("RGBA", (big, big), (0, 0, 0, 0))
                pen = ImageDraw.Draw(tile)
                pen.rounded_rectangle((6, 6, big - 6, big - 6), radius=26, fill="#1c2431", outline="#2b3648", width=6)
                for width, colour in ((half, "#10151d"), (half - 10, rim), (core, flow)):
                    for end in ends:
                        x, y = arms[end]
                        pen.line((mid, mid, x, y), fill=colour, width=width * 2)
                    pen.ellipse((mid - width, mid - width, mid + width, mid + width), fill=colour)
                if kind == "end":
                    pen.ellipse((mid - half - 10, mid - half - 10, mid + half + 10, mid + half + 10), fill="#10151d")
                    pen.ellipse((mid - half, mid - half, mid + half, mid + half), fill=rim)
                    pen.ellipse((mid - core - 6, mid - core - 6, mid + core + 6, mid + core + 6), fill=flow)
                if hub:
                    pen.ellipse((mid - half - 16, mid - half - 16, mid + half + 16, mid + half + 16), fill="#10151d")
                    pen.ellipse((mid - half - 6, mid - half - 6, mid + half + 6, mid + half + 6), fill=hub)
                    pen.ellipse((mid - core - 4, mid - core - 4, mid + core + 4, mid + core + 4), fill=flow)
                index = look * 16 + kind_index * 4 + turns
                sheet.alpha_composite(tile.resize((cell, cell), Image.LANCZOS), ((index % 8) * cell, (index // 8) * cell))
    out = GAMES / "millrace" / "assets"
    out.mkdir(parents=True, exist_ok=True)
    sheet.save(out / "pipes.png")
    print("millrace/pipes.png: 48 pieces")


cut_out("bramble-patch", "sprites", ["fill", "fill", "fill", "fill", "fill", "centre", "centre", "centre"])
cut_out("ivy-trail", "sprites", ["centre:head", "centre:head", "centre:head", "centre:head", "fill", "centre", "fill", "centre"])
pipes()
cut_out("orchard-tumble", "sprites", ["centre:fruit"] * 5 + ["centre", "centre", "centre"])
cut_out("pantry-run", "sprites", [*["centre:mouse"] * 4, *["centre:cat"] * 4, "centre", "centre", "fill", "fill"])


def cards(games):
    """
    A deck of playing cards, drawn so every rank and pip is exact: 52 faces (clubs, diamonds,
    hearts, spades; ace to king within each) and the back as frame 52, in rows of 13.
    A cell is 2 by 3, the shape of a card lying on two cells by three.
    """
    from PIL import ImageDraw, ImageFont

    w, h, scale = 168, 252, 3
    W, H = w * scale, h * scale
    first = lambda fonts: next((f for f in fonts if Path(f).exists()), None)
    letters = first(["/System/Library/Fonts/Supplemental/Georgia Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf", "C:/Windows/Fonts/georgiab.ttf"])
    symbols = first(["/System/Library/Fonts/Apple Symbols.ttf", "/System/Library/Fonts/Supplemental/Arial Unicode.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "C:/Windows/Fonts/seguisym.ttf"])
    assert letters and symbols, "no font with letters and card suits was found"
    red, black, paper, edge = "#c8272d", "#1d2230", "#fbf8f0", "#b9b2a3"
    suits = [("♣", black), ("♦", red), ("♥", red), ("♠", black)]
    ranks = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"]
    # Where the pips of each number stand, as fractions of the card; those below the middle are drawn upside down.
    left, mid, right = 0.3, 0.5, 0.7
    rows = {1: 0.2, 2: 0.35, 3: 0.4, 4: 0.5, 5: 0.6, 6: 0.65, 7: 0.8}
    pips = {
        1: [(mid, 0.5)],
        2: [(mid, 0.2), (mid, 0.8)],
        3: [(mid, 0.2), (mid, 0.5), (mid, 0.8)],
        4: [(left, 0.2), (right, 0.2), (left, 0.8), (right, 0.8)],
        5: [(left, 0.2), (right, 0.2), (mid, 0.5), (left, 0.8), (right, 0.8)],
        6: [(left, 0.2), (right, 0.2), (left, 0.5), (right, 0.5), (left, 0.8), (right, 0.8)],
        7: [(left, 0.2), (right, 0.2), (mid, 0.35), (left, 0.5), (right, 0.5), (left, 0.8), (right, 0.8)],
        8: [(left, 0.2), (right, 0.2), (mid, 0.35), (left, 0.5), (right, 0.5), (mid, 0.65), (left, 0.8), (right, 0.8)],
        9: [(left, 0.2), (right, 0.2), (left, 0.4), (right, 0.4), (mid, 0.5), (left, 0.6), (right, 0.6), (left, 0.8), (right, 0.8)],
        10: [(left, 0.2), (right, 0.2), (mid, 0.3), (left, 0.4), (right, 0.4), (left, 0.6), (right, 0.6), (mid, 0.7), (left, 0.8), (right, 0.8)],
    }
    del rows

    def blank(fill):
        card = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        pen = ImageDraw.Draw(card)
        m = round(0.02 * W)
        pen.rounded_rectangle((m, m, W - m, H - m), radius=round(0.09 * W), fill=fill, outline=edge, width=round(0.012 * W))
        return card, pen

    def stamp(card, text, font, colour, x, y, turned=False):
        """Draws text centred on a point of the card; `turned` draws it upside down."""
        box = font.getbbox(text)
        tile = Image.new("RGBA", (box[2] - box[0] + 8, box[3] - box[1] + 8), (0, 0, 0, 0))
        ImageDraw.Draw(tile).text((4 - box[0], 4 - box[1]), text, font=font, fill=colour)
        if turned:
            tile = tile.rotate(180)
        card.alpha_composite(tile, (round(x * W - tile.width / 2), round(y * H - tile.height / 2)))

    def face(suit, rank):
        symbol, colour = suits[suit]
        card, pen = blank(paper)
        index = ImageFont.truetype(letters, round((0.15 if ranks[rank] != "10" else 0.125) * W))
        small = ImageFont.truetype(symbols, round(0.17 * W))
        for turned in (False, True):
            x, y = (0.13, 0.085) if not turned else (0.87, 0.915)
            stamp(card, ranks[rank], index, colour, x, y, turned)
            stamp(card, symbol, small, colour, x, y + (0.09 if not turned else -0.09), turned)
        if rank < 10:
            size = 0.62 if rank == 0 else 0.27
            pip = ImageFont.truetype(symbols, round(size * W))
            for x, y in pips[rank + 1]:
                stamp(card, symbol, pip, colour, x, y, y > 0.5)
        else:
            # A court card: its letter in a frame, a suit at two corners of the frame.
            x0, y0, x1, y1 = 0.25 * W, 0.17 * H, 0.75 * W, 0.83 * H
            pen.rounded_rectangle((x0, y0, x1, y1), radius=round(0.03 * W), fill="#f1e9d2", outline=colour, width=round(0.012 * W))
            stamp(card, ranks[rank], ImageFont.truetype(letters, round(0.42 * W)), colour, 0.5, 0.5)
            corner = ImageFont.truetype(symbols, round(0.2 * W))
            stamp(card, symbol, corner, colour, 0.36, 0.25)
            stamp(card, symbol, corner, colour, 0.64, 0.75, True)
        return card

    def back():
        card, pen = blank(paper)
        m = round(0.08 * W)
        inner = Image.new("RGBA", (W - 2 * m, H - 2 * m), "#27407a")
        ink = ImageDraw.Draw(inner)
        step = round(0.11 * W)
        for i in range(-inner.height, inner.width + inner.height, step):
            ink.line((i, 0, i + inner.height, inner.height), fill="#5b78c0", width=round(0.012 * W))
            ink.line((i, inner.height, i + inner.height, 0), fill="#5b78c0", width=round(0.012 * W))
        mask = Image.new("L", inner.size, 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, inner.width - 1, inner.height - 1), radius=round(0.05 * W), fill=255)
        card.paste(inner, (m, m), mask)
        pen.rounded_rectangle((m, m, W - m, H - m), radius=round(0.05 * W), outline="#e0af68", width=round(0.014 * W))
        return card

    faces = [face(suit, rank) for suit in range(4) for rank in range(13)] + [back()]
    columns = 13
    out = Image.new("RGBA", (columns * w, -(-len(faces) // columns) * h), (0, 0, 0, 0))
    for i, card in enumerate(faces):
        out.alpha_composite(card.resize((w, h), Image.LANCZOS), ((i % columns) * w, (i // columns) * h))
    for game in games:
        (GAMES / game / "assets").mkdir(parents=True, exist_ok=True)
        out.save(GAMES / game / "assets" / "cards.png")
        print(f"{game}/cards.png: {len(faces)} cards")


cards(["backroom-blackjack", "backroom-poker"])


def scenes(game, names, size, columns):
    """The pictures behind a story, one frame each in the order given: every source cropped to the frame's shape and put in one sheet."""
    w, h = size
    out = Image.new("RGB", (columns * w, -(-len(names) // columns) * h))
    for i, name in enumerate(names):
        picture = ImageOps.fit(Image.open(GAMES / game / "assets" / "source" / f"{name}.jpg").convert("RGB"), size, Image.LANCZOS)
        out.paste(picture, ((i % columns) * w, (i // columns) * h))
    out.save(GAMES / game / "assets" / "scenes.jpg", quality=86)
    print(f"{game}/scenes.jpg: {len(names)} pictures")


scenes("foghorn-night", ["cape", "stairs", "lamp", "desk", "pier", "dawn"], (960, 540), 3)


def crop(game, source, name, box, size, columns=1):
    """Squares cut from a picture, each shrunk to `size` and put side by side: `box` is one (left, top, side) or a list of them."""
    picture = Image.open(GAMES / game / "assets" / "source" / f"{source}.jpg").convert("RGB")
    boxes = box if isinstance(box, list) else [box]
    out = Image.new("RGB", (columns * size, -(-len(boxes) // columns) * size))
    for i, (left, top, side) in enumerate(boxes):
        out.paste(picture.crop((left, top, left + side, top + side)).resize((size, size), Image.LANCZOS), ((i % columns) * size, (i // columns) * size))
    out.save(GAMES / game / "assets" / f"{name}.jpg", quality=88)
    print(f"{game}/{name}.jpg: {len(boxes)} pictures")


cut_out("frost-bowl", "sprites", ["centre:stone", "centre:stone", "centre:stone", "centre"])
# The rings of the house are centred in the picture; the outer one is 320 pixels from the middle.
crop("frost-bowl", "house", "house", (688 - 345, 384 - 345, 690), 640)
crop("foghorn-night", "faces", "faces", [(0, 0, 688), (688, 0, 688)], 256, columns=2)
cut_out("thistle-drift", "sprites", ["centre"])
