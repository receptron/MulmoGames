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
CELL = 48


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


def figures(path):
    """Every figure of a picture on magenta, as RGBA crops, row by row and left to right."""
    rgb = np.asarray(Image.open(path).convert("RGB")).astype(int)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    # Magenta at any brightness (the lines between cells are a dark one): red and blue equal and
    # well above green. A violet has less red than blue, a pink more green; both are kept.
    solid = ~((r - g > 60) & (b - g > 60) & (abs(r - b) < 40))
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
            crop = Image.fromarray(rgb[y0:y1, left:right].astype(np.uint8)).convert("RGBA")
            crop.putalpha(alpha)
            row.append(crop)
        out.append(row)
    return out


def shrink(figure, size):
    """A figure resized to (w, h) with crisp edges: a pixel is there or it is not."""
    w, h = max(1, round(size[0])), max(1, round(size[1]))
    premultiplied = np.asarray(figure).astype(float)
    premultiplied[..., :3] *= premultiplied[..., 3:] / 255
    small = np.asarray(Image.fromarray(premultiplied.astype(np.uint8)).resize((w, h), Image.BOX)).astype(float)
    alpha = small[..., 3:]
    colour = np.where(alpha > 0, small[..., :3] * 255 / np.maximum(alpha, 1), 0)
    return Image.fromarray(np.dstack([colour, np.where(alpha >= 128, 255, 0)]).clip(0, 255).astype(np.uint8))


PLACE = ("stand", "centre", "fill", "tall", "top")
# A vine or a root drawn to scale is a hairline in a small cell; it is made this much thicker.
THICKEN = 2.2


def place(figure, how, scale):
    """One figure in a transparent cell. `how` is one of PLACE; `scale` is shared by the figure's group."""
    cell = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0))
    if how == "fill":  # a block that is the whole cell
        cell.alpha_composite(shrink(figure, (CELL, CELL)))
    elif how == "tall":  # reaches the top and the bottom, so stacked cells join (a vine)
        small = shrink(figure, (min(CELL, THICKEN * figure.width * CELL / figure.height), CELL))
        cell.alpha_composite(small, ((CELL - small.width) // 2, 0))
    elif how == "top":  # reaches both sides, along the top of the cell (something to hang from)
        small = shrink(figure, (CELL, THICKEN * figure.height * CELL / figure.width))
        cell.alpha_composite(small, (0, 5))
    else:  # whole, on the bottom edge ("stand") or in the middle ("centre")
        small = shrink(figure, (figure.width * scale, figure.height * scale))
        y = CELL - small.height - 1 if how == "stand" else (CELL - small.height) // 2
        cell.alpha_composite(small, ((CELL - small.width) // 2, y))
    return cell


def sheet(cells, columns):
    rows = -(-len(cells) // columns)
    out = Image.new("RGBA", (columns * CELL, rows * CELL), (0, 0, 0, 0))
    for i, cell in enumerate(cells):
        out.alpha_composite(cell, ((i % columns) * CELL, (i // columns) * CELL))
    return out


def cut_out(game, name, plan, columns=4, pick=None):
    """Writes games/<game>/assets/<name>.png from source/<name>.jpg.

    `plan` gives, for each figure in reading order, how to place it and which group it scales
    with: "stand:keeper". One entry alone is used for every figure.
    """
    assets = GAMES / game / "assets"
    found = figures(assets / "source" / f"{name}.jpg")
    chosen = pick(found) if pick else [figure for row in found for figure in row]
    plan = plan * len(chosen) if len(plan) == 1 else plan
    assert len(plan) == len(chosen), f"{game}/{name}: {len(chosen)} figures found, {len(plan)} planned"
    hows, groups = zip(*[(entry.split(":") + [str(i)])[:2] for i, entry in enumerate(plan)])
    assert all(how in PLACE for how in hows), hows
    largest = {}
    for figure, group in zip(chosen, groups):
        largest[group] = max(largest.get(group, 0), figure.width, figure.height)
    cells = [place(figure, how, (CELL - 4) / largest[group]) for figure, how, group in zip(chosen, hows, groups)]
    sheet(cells, columns).save(assets / f"{name}.png")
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
cut_out("dawn-bell", "hero", ["stand:hero"], pick=hero)
cut_out("dawn-bell", "things", ["stand:all"])
cut_out("lantern-keeper", "sprites", ["fill", "centre", *["stand:lantern"] * 3, *["stand:keeper"] * 3])
cut_out("pebble-pop", "sprites", ["centre:pebble"], columns=5)
cut_out("mosaic-drop", "sprites", ["fill"], columns=5)
cut_out(
    "glowroot",
    "sprites",
    ["fill", "fill", "tall", "top", "centre:seed", "centre:seed", "centre", "stand:beetle", "stand:beetle", *["stand:spirit"] * 3],
)


def both_ways(rows):
    """The picture's 16 figures, then the hare and the grubs again looking the other way."""
    flat = [figure for row in rows for figure in row]
    return [*flat, *[ImageOps.mirror(f) for f in flat[12:16]], *[ImageOps.mirror(f) for f in flat[10:12]]]


def one_of_each(rows):
    """The generator drew the moths and the keeper twice: the first moths, the second keeper (no glow), the last row."""
    return [*rows[0][:4], rows[1][4], *rows[2]]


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
    pick=one_of_each,
)
cut_out("stoneloft", "sprites", ["fill"])
# The generator drew some of these twice; one of each is taken.
cut_out("juniper-hop", "parts", ["top", "fill", "fill", "fill"], pick=lambda rows: [rows[0][0], rows[0][1], rows[1][2], rows[0][2]])


def stones():
    """Grove Doubles: the numbered stones are drawn here, not generated — a number has to be exact.

    Twelve stones, 2 to 4096, growing from moss to gold to violet, and one standing stone.
    """
    from PIL import ImageDraw, ImageFont

    size = 64
    hues = ["#3b5d4a", "#4c7a55", "#5f9960", "#7fb069", "#a7c957", "#d4d05a", "#e9c46a", "#f4a261", "#e76f51", "#d1495b", "#9d4edd", "#5a67d8"]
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
            points = {1: 132, 2: 116, 3: 92, 4: 74}[len(label)]
            font = ImageFont.truetype(path, points) if path else ImageFont.load_default(points)
            dark = int(colour[1:3], 16) * 0.3 + int(colour[3:5], 16) * 0.59 + int(colour[5:7], 16) * 0.11 > 150
            box = draw.textbbox((0, 0), label, font=font)
            at = ((s - box[2] - box[0]) / 2, (s - 16 - box[3] - box[1]) / 2)
            draw.text(at, label, font=font, fill=(30, 40, 34, 255) if dark else (245, 245, 235, 255))
        return cell.resize((size, size), Image.LANCZOS)

    cells = [stone(hue, str(2 ** (i + 1))) for i, hue in enumerate(hues)] + [stone("#565f89", "")]
    out = Image.new("RGBA", (size * 4, size * 4), (0, 0, 0, 0))
    for i, cell in enumerate(cells):
        out.alpha_composite(cell, ((i % 4) * size, (i // 4) * size))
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


picture("harbour-fresco", "picture", 4, 96)
cut_out("glassworks", "sprites", [*["fill"] * 7, "centre", "fill", "fill", "fill", "centre"])
cut_out("ivory-pairs", "tiles", ["fill"], columns=6)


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
    cell, scale = 64, 4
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
