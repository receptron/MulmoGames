"""Writes games/rustvault/game.json.

The game is MulmoGameScript like any other; it is written out from here only because its models are long lists of
parts with a great deal in common (a gun at rest and the same gun firing), which are easier to keep right as a few
functions than as a thousand lines typed twice. Nothing in the result needs this file: edit the JSON and it plays.

    python3 scripts/make-rustvault.py
"""

import json
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "games" / "rustvault" / "game.json"

# ---------------------------------------------------------------- models


# Colours of things that give light — eyes, fire, lamps, the flash of a shot: shown as they are, however dark the place.
BRIGHT = {"#ffe08a", "#ffb347", "#ff9a3c", "#7df3ff", "#b8fbff", "#ff5a4a", "#ff8a2a", "#ffd76a", "#ff3b30", "#ffe9b0", "#ff5a2a", "#7dff9a", "#f4f1e8"}


def part(shape, at, size, color, **more):
    glow = {"glow": True} if color in BRIGHT else {}
    return {"shape": shape, "at": [round(v, 4) for v in at], "size": [round(v, 4) for v in size], "color": color, **glow, **more}


def group(parts, **more):
    """Parts that move as one."""
    return {"parts": parts, **more}


def tex(frame, repeat=None):
    return {"sheet": "textures", "frame": frame, **({"repeat": repeat} if repeat else {})}


STEEL, DARK, BRASS, GLOVE = "#8b939c", "#2a2d33", "#c9a24a", "#6a4a32"
EYE = 0.62  # how high the eyes are; what is held is placed against it
HAND = -0.045  # a little to the right of the middle
SWAY = {"pivot": [0, HAND / 2, 0.45], "swing": {"axis": "x", "degrees": 2.2, "seconds": 0.62, "when": "moving"}}


def held(parts, flash=()):
    """What the hero holds: every part sways as one while walking, and a dot far ahead marks where it points.

    The parts are written at a comfortable size an arm's length away, then drawn smaller and nearer by the same
    measure — which looks the same through the eyes, and keeps the whole of it inside the hero's own box, so that it
    never reaches into a wall the hero stands against.
    """
    reach, near = 0.15, 0.5

    def bring(p):
        at = [(p["at"][0] + reach) * near, p["at"][1] * near, EYE + (p["at"][2] - EYE) * near]
        return {**p, "at": [round(v, 4) for v in at], "size": [round(v * near, 4) for v in p["size"]]}

    dot = part("sphere", [0.6, 0, EYE], [0.006, 0.006, 0.006], "#f4f1e8")
    # The flash of a shot is part of the same model, there only while the gun fires.
    fired = [group([bring(p) for p in flash], when="flash > 0")] if flash else []
    return {"parts": [group([bring(p) for p in parts] + fired, **SWAY), dot]}


def rivet():
    back = 0
    z = EYE - 0.058
    parts = [
        part("box", [0.165 + back, HAND, z + 0.006], [0.15, 0.02, 0.024], STEEL),
        part("box", [0.105 + back, HAND, z - 0.004], [0.07, 0.03, 0.046], DARK),
        part("box", [0.12 + back, HAND, z + 0.022], [0.012, 0.008, 0.012], BRASS),
        part("cylinder", [0.11 + back, HAND, z - 0.03], [0.034, 0.034, 0.02], BRASS),
        part("box", [0.082 + back, HAND, z - 0.03], [0.04, 0.034, 0.06], GLOVE, turn=[0, -14, 0]),
    ]
    flash = [
        part("sphere", [0.262, HAND, z + 0.006], [0.05, 0.05, 0.05], "#ffe08a"),
        part("cone", [0.3, HAND, z + 0.006], [0.03, 0.03, 0.07], "#ffb347", turn=[0, 90, 0]),
    ]
    return held(parts, flash)


def scatter():
    back = 0
    z = EYE - 0.062
    parts = [
        part("cylinder", [0.19 + back, HAND - 0.013, z + 0.004], [0.022, 0.022, 0.2], STEEL, turn=[0, 90, 0]),
        part("cylinder", [0.19 + back, HAND + 0.013, z + 0.004], [0.022, 0.022, 0.2], STEEL, turn=[0, 90, 0]),
        part("box", [0.12 + back, HAND, z - 0.006], [0.1, 0.05, 0.04], DARK),
        part("box", [0.075 + back, HAND, z - 0.022], [0.07, 0.036, 0.05], "#8a5a30", turn=[0, -18, 0]),
        part("box", [0.15 + back, HAND, z - 0.03], [0.06, 0.04, 0.03], GLOVE),
    ]
    flash = [
        part("sphere", [0.3, HAND, z + 0.004], [0.085, 0.085, 0.075], "#ffe08a"),
        part("cone", [0.35, HAND, z + 0.004], [0.06, 0.06, 0.1], "#ff9a3c", turn=[0, 90, 0]),
    ]
    return held(parts, flash)


def arc():
    z = EYE - 0.058
    parts = [
        part("box", [0.12, HAND, z - 0.004], [0.11, 0.034, 0.044], "#2f5d63"),
        part("box", [0.08, HAND, z - 0.03], [0.04, 0.034, 0.06], GLOVE, turn=[0, -14, 0]),
        part("cylinder", [0.185, HAND, z + 0.004], [0.012, 0.012, 0.09], BRASS, turn=[0, 90, 0]),
    ]
    parts += [part("cylinder", [0.165 + i * 0.022, HAND, z + 0.004], [0.036, 0.036, 0.008], "#c97a3a", turn=[0, 90, 0]) for i in range(3)]
    parts.append(part("sphere", [0.238, HAND, z + 0.004], [0.03, 0.03, 0.03], "#7df3ff"))
    flash = [
        part("sphere", [0.238, HAND, z + 0.004], [0.05, 0.05, 0.05], "#7df3ff"),
        part("box", [1.4, HAND * 0.5, z + 0.03], [2.2, 0.008, 0.008], "#b8fbff", turn=[0, 0, 1.4]),
    ]
    return held(parts, flash)


def legs(xs, y, z, length, color, seconds, degrees=26):
    """Thin legs to both sides, each sweeping to and fro, neighbours out of step."""
    out = []
    for i, x in enumerate(xs):
        for side in (1, -1):
            out.append(
                part(
                    "box",
                    [x, side * (y + length / 2), z],
                    [0.035, length, 0.035],
                    color,
                    pivot=[x, side * y, z],
                    swing={"axis": "z", "degrees": degrees, "seconds": seconds, "phase": (i % 2) / 2 + (0.5 if side < 0 else 0), "when": "moving"},
                )
            )
    return out


def ticker():
    return {
        "parts": [
            part("sphere", [0, 0, 0.2], [0.46, 0.38, 0.24], "tint"),
            part("sphere", [0.22, 0, 0.23], [0.2, 0.22, 0.18], DARK),
            part("sphere", [0.31, 0.055, 0.26], [0.05, 0.05, 0.05], "#ff5a4a"),
            part("sphere", [0.31, -0.055, 0.26], [0.05, 0.05, 0.05], "#ff5a4a"),
            part("cone", [0.32, 0.05, 0.16], [0.03, 0.03, 0.09], "#d9dde2", turn=[0, 110, 0]),
            part("cone", [0.32, -0.05, 0.16], [0.03, 0.03, 0.09], "#d9dde2", turn=[0, 110, 0]),
            part("cylinder", [-0.1, 0, 0.36], [0.03, 0.03, 0.1], BRASS),
            # The key in its back, turning as long as it runs.
            part("box", [-0.1, 0, 0.45], [0.02, 0.16, 0.08], BRASS, spin={"axis": "z", "seconds": 1.1}),
            *legs([0.13, 0, -0.13], 0.15, 0.1, 0.2, "#3b3f46", 0.28),
        ]
    }


def wheel(x, y, r, color="#23262b"):
    side = 1 if y > 0 else -1
    return [
        part("cylinder", [x, y, r], [2 * r, 2 * r, 0.07], color, turn=[90, 0, 0]),
        part("box", [x, y + side * 0.04, r], [2 * r * 0.8, 0.012, 0.03], STEEL, spin={"axis": "y", "seconds": 0.7, "when": "moving"}),
    ]


def stoker():
    return {
        "parts": [
            part("cylinder", [0, 0, 0.52], [0.5, 0.5, 0.62], "tint"),
            part("cylinder", [0, 0, 0.28], [0.54, 0.54, 0.06], BRASS),
            part("cylinder", [0, 0, 0.76], [0.54, 0.54, 0.06], BRASS),
            part("sphere", [0, 0, 0.84], [0.48, 0.48, 0.2], "tint"),
            part("cylinder", [-0.13, 0, 1.02], [0.12, 0.12, 0.3], DARK),
            part("cylinder", [-0.13, 0, 1.18], [0.16, 0.16, 0.04], DARK),
            part("box", [0.24, 0, 0.5], [0.08, 0.3, 0.26], DARK),
            # The fire seen through its door.
            part("box", [0.283, 0, 0.5], [0.012, 0.22, 0.17], "#ff8a2a"),
            part("box", [0.29, 0, 0.5], [0.012, 0.24, 0.02], DARK),
            part("sphere", [0.2, 0.1, 0.8], [0.07, 0.07, 0.07], "#ffd76a"),
            part("sphere", [0.2, -0.1, 0.8], [0.07, 0.07, 0.07], "#ffd76a"),
            # An arm each side, hung from the shoulder: the rod and the claw on it rock as one.
            *[
                group(
                    [part("box", [0.14, 0, 0], [0.34, 0.07, 0.07], STEEL), part("box", [0.33, 0, 0], [0.1, 0.12, 0.12], DARK)],
                    at=[0, y, 0.5],
                    swing={"axis": "y", "degrees": 14, "seconds": 1.3, "phase": phase},
                )
                for y, phase in ((0.31, 0), (-0.31, 0.5))
            ],
            *wheel(0.08, 0.2, 0.13),
            *wheel(0.08, -0.2, 0.13),
            part("sphere", [-0.2, 0, 0.07], [0.14, 0.14, 0.14], "#23262b"),
        ]
    }


def anvil():
    def leg(y, phase):
        return part("box", [0, y, 0.25], [0.22, 0.24, 0.5], DARK, pivot=[0, y, 0.5], swing={"axis": "y", "degrees": 20, "seconds": 0.9, "phase": phase, "when": "moving"})

    def arm(y, phase):
        swing = {"axis": "y", "degrees": 24, "seconds": 0.9, "phase": phase, "when": "moving"}
        return [
            part("sphere", [0.02, y, 0.97], [0.24, 0.24, 0.24], BRASS),
            # The arm hangs from the shoulder, a hammer for a hand: both swing as one.
            group([part("box", [0, 0, -0.25], [0.14, 0.14, 0.46], "tint"), part("box", [0.04, 0, -0.53], [0.3, 0.2, 0.2], "#4a4f57")], at=[0.02, y, 0.95], swing=swing),
        ]

    return {
        "parts": [
            leg(0.19, 0),
            leg(-0.19, 0.5),
            part("box", [0.03, 0.19, 0.03], [0.32, 0.24, 0.06], "#4a4f57"),
            part("box", [0.03, -0.19, 0.03], [0.32, 0.24, 0.06], "#4a4f57"),
            part("box", [0, 0, 0.78], [0.4, 0.6, 0.52], "tint", texture=tex(13)),
            part("box", [0.2, 0, 0.8], [0.03, 0.3, 0.22], DARK),
            part("cylinder", [0.215, 0, 0.8], [0.14, 0.14, 0.02], "#ffb347", turn=[0, 90, 0]),
            part("box", [0.03, 0, 1.13], [0.26, 0.3, 0.2], "#4a4f57"),
            part("box", [0.165, 0, 1.14], [0.02, 0.24, 0.06], "#ff3b30"),
            part("cylinder", [-0.14, 0.2, 1.1], [0.1, 0.1, 0.34], DARK),
            part("cylinder", [-0.14, -0.2, 1.1], [0.1, 0.1, 0.34], DARK),
            *arm(0.42, 0.5),
            *arm(-0.42, 0),
        ]
    }


def wreck():
    return {
        "parts": [
            part("sphere", [0, 0, 0.07], [0.5, 0.42, 0.14], "tint"),
            part("box", [0.2, 0.14, 0.04], [0.24, 0.07, 0.07], DARK, turn=[0, 0, 35]),
            part("box", [-0.18, -0.16, 0.04], [0.22, 0.07, 0.07], DARK, turn=[0, 0, -50]),
            part("cylinder", [-0.12, 0.2, 0.04], [0.16, 0.16, 0.06], BRASS),
            part("box", [0.1, -0.2, 0.03], [0.1, 0.1, 0.05], STEEL, turn=[0, 0, 20]),
        ]
    }


def turning(parts, z=0.34, seconds=3.2):
    """A thing to pick up: it hangs in the air and turns."""
    return {"parts": [group(parts, spin={"axis": "z", "seconds": seconds})]}


PICKUPS = {
    "medkit": turning(
        [
            part("box", [0, 0, 0.32], [0.28, 0.14, 0.22], "#f4f1e8"),
            part("box", [0, 0.072, 0.32], [0.16, 0.006, 0.05], "#e5484d"),
            part("box", [0, 0.072, 0.32], [0.05, 0.006, 0.16], "#e5484d"),
            part("box", [0, -0.072, 0.32], [0.16, 0.006, 0.05], "#e5484d"),
            part("box", [0, -0.072, 0.32], [0.05, 0.006, 0.16], "#e5484d"),
            part("box", [0, 0, 0.445], [0.1, 0.03, 0.03], DARK),
        ]
    ),
    "plate": turning(
        [
            part("box", [0, 0, 0.34], [0.3, 0.1, 0.3], "#5b7fa6"),
            part("box", [0, 0, 0.5], [0.4, 0.12, 0.06], "#44617f"),
            part("box", [0, 0.055, 0.34], [0.16, 0.01, 0.16], BRASS),
            part("box", [0, -0.055, 0.34], [0.16, 0.01, 0.16], BRASS),
        ]
    ),
    "shells": turning(
        [part("box", [0, 0, 0.26], [0.26, 0.16, 0.12], "#8a5a30")]
        + [part("cylinder", [-0.08 + i * 0.08, 0, 0.36], [0.06, 0.06, 0.1], "#d9433f") for i in range(3)]
        + [part("cylinder", [-0.08 + i * 0.08, 0, 0.42], [0.062, 0.062, 0.02], BRASS) for i in range(3)]
    ),
    "cells": turning(
        [
            part("cylinder", [0, 0, 0.34], [0.14, 0.14, 0.28], "#35c2c9"),
            part("cylinder", [0, 0, 0.49], [0.15, 0.15, 0.03], BRASS),
            part("cylinder", [0, 0, 0.19], [0.15, 0.15, 0.03], BRASS),
            part("cylinder", [0, 0, 0.52], [0.05, 0.05, 0.04], STEEL),
        ]
    ),
    "scatter": turning(
        [
            part("cylinder", [0.1, 0.02, 0.36], [0.04, 0.04, 0.4], STEEL, turn=[0, 90, 0]),
            part("cylinder", [0.1, -0.02, 0.36], [0.04, 0.04, 0.4], STEEL, turn=[0, 90, 0]),
            part("box", [-0.12, 0, 0.35], [0.16, 0.08, 0.07], DARK),
            part("box", [-0.24, 0, 0.32], [0.14, 0.06, 0.1], "#8a5a30", turn=[0, -18, 0]),
        ],
        seconds=2.4,
    ),
    "arc": turning(
        [
            part("box", [-0.08, 0, 0.35], [0.22, 0.07, 0.09], "#2f5d63"),
            part("cylinder", [0.1, 0, 0.36], [0.024, 0.024, 0.2], BRASS, turn=[0, 90, 0]),
            *[part("cylinder", [0.06 + i * 0.05, 0, 0.36], [0.08, 0.08, 0.014], "#c97a3a", turn=[0, 90, 0]) for i in range(3)],
            part("sphere", [0.22, 0, 0.36], [0.07, 0.07, 0.07], "#7df3ff"),
        ],
        seconds=2.4,
    ),
    "card": turning(
        [
            part("box", [0, 0, 0.36], [0.26, 0.02, 0.17], "tint"),
            part("box", [-0.06, 0, 0.36], [0.05, 0.026, 0.05], DARK),
            part("box", [0.05, 0, 0.4], [0.1, 0.026, 0.014], "#f4f1e8"),
            part("box", [0.05, 0, 0.36], [0.1, 0.026, 0.014], "#f4f1e8"),
        ],
        seconds=1.8,
    ),
}

MODELS = {
    # In the hand: names of their own, apart from the same tools lying on the floor to be found.
    "heldRivet": rivet(),
    "heldScatter": scatter(),
    "heldArc": arc(),
    # On the map from above: a pointer, high enough to be seen over the walls.
    "pointer": {"parts": [part("cone", [0.05, 0, 1.6], [0.8, 0.8, 1.3], "#7dff9a", turn=[0, 90, 0])]},
    "ticker": ticker(),
    "stoker": stoker(),
    "anvil": anvil(),
    "wreck": wreck(),
    "barrel": {
        "parts": [
            part("cylinder", [0, 0, 0.36], [0.58, 0.58, 0.72], "#7a4a2c", texture=tex(13, [2, 1])),
            part("cylinder", [0, 0, 0.2], [0.62, 0.62, 0.05], DARK),
            part("cylinder", [0, 0, 0.52], [0.62, 0.62, 0.05], DARK),
            part("cylinder", [0, 0, 0.36], [0.6, 0.6, 0.14], "#f2b632", texture=tex(9, [6, 1])),
            part("cylinder", [0.12, 0.08, 0.735], [0.1, 0.1, 0.03], STEEL),
        ]
    },
    "lift": {
        "parts": [
            part("box", [0, 0, 0.02], [0.96, 0.96, 0.04], "#f2b632", texture=tex(9)),
            *[part("box", [sx * 0.44, sy * 0.44, 0.6], [0.06, 0.06, 1.2], DARK) for sx in (1, -1) for sy in (1, -1)],
            part("sphere", [0, 0, 1.08], [0.16, 0.16, 0.16], "#7dff9a", pivot=[0, 0, 1.3], swing={"axis": "x", "degrees": 10, "seconds": 2.4}),
            part("cylinder", [0, 0, 1.2], [0.03, 0.03, 0.12], DARK),
        ]
    },
    "lamp": {
        "parts": [
            part("cylinder", [0, 0, 1.2], [0.04, 0.04, 0.1], DARK),
            part("cone", [0, 0, 1.11], [0.34, 0.34, 0.12], "#3b3f46"),
            part("sphere", [0, 0, 1.05], [0.14, 0.14, 0.1], "#ffe9b0"),
        ]
    },
    "ember": {
        "parts": [
            part("sphere", [0, 0, 0.5], [0.2, 0.2, 0.2], "#ff8a2a"),
            part("sphere", [0, 0, 0.5], [0.12, 0.12, 0.12], "#ffe08a", spin={"axis": "z", "seconds": 0.3}),
            part("box", [-0.14, 0, 0.5], [0.2, 0.05, 0.05], "#ff5a2a"),
        ]
    },
    **PICKUPS,
}

# ---------------------------------------------------------------- the game

SKINS = {"brick": ("#8a4a36", 0), "plate": ("#5d6670", 1), "stone": ("#77736a", 2), "pipes": ("#4c5560", 10), "glaze": ("#5e6a52", 12)}
FOES = {
    "ticker": {"hp": 3, "speed": 3.0, "reach": 0.95, "bite": 6, "cool": 26, "w": 0.5, "name": "ticker"},
    "stoker": {"hp": 6, "speed": 1.7, "reach": 8, "bite": 10, "cool": 66, "w": 0.6, "name": "stoker"},
    "anvil": {"hp": 18, "speed": 1.35, "reach": 1.2, "bite": 22, "cool": 42, "w": 0.8, "name": "anvil"},
}
GUNS = {
    "rivet": {"name": "Rivet gun", "dmg": 2, "pellets": 1, "spread": 0.012, "cool": 9, "ammo": "", "reach": 24, "sound": "rivet", "kick": 0},
    "scatter": {"name": "Scatter", "dmg": 1, "pellets": 7, "spread": 0.2, "cool": 24, "ammo": "shells", "reach": 12, "sound": "scatter", "kick": 0.25},
    "arc": {"name": "Arc coil", "dmg": 1, "pellets": 1, "spread": 0.04, "cool": 3, "ammo": "cells", "reach": 18, "sound": "arc", "kick": 0},
}

seen = "mapOpen ? 1 : 1"
wall_states = [{"when": f"it.skin == '{name}'", "color": color, "texture": tex(frame)} for name, (color, frame) in SKINS.items() if name != "brick"]
pick_colors = {"medkit": "#f4f1e8", "plate": "#5b7fa6", "shells": "#d9433f", "cells": "#35c2c9", "scatter": "#8b939c", "arc": "#2f5d63", "brass": "#f2b632", "teal": "#35c2c9"}

archetypes = {
    "wall": {
        "components": {"solid": True, "skin": "brick"},
        "view": {"shape": "box", "color": SKINS["brick"][0], "size": 1, "height": 1.25, "layer": 1, "texture": tex(0), "states": wall_states},
    },
    # Glass: it stops feet and shots, and eyes see through it — a machine behind it wakes at the sight of the hero.
    "pane": {"components": {"solid": True}, "view": {"shape": "box", "color": "#9fd8e0", "size": 1, "width": 1, "height": 1.25, "layer": 1, "opacity": "mapOpen ? 0.6 : 0.26"}},
    "crate": {"components": {"solid": True}, "view": {"shape": "box", "color": "#9a6b3c", "size": 0.94, "height": 0.9, "layer": 1, "texture": tex(8)}},
    "barrel": {"components": {"solid": True, "fuse": 0}, "view": {"shape": "cylinder", "color": "#7a4a2c", "size": 0.6, "height": 0.72, "layer": 1, "model": "barrel"}},
    "door": {
        "components": {"solid": True, "lock": "", "open": 0, "turn": 0},
        "view": {
            "shape": "box",
            "color": "#6c7580",
            "size": 1,
            "width": 0.34,
            "height": 1.25,
            "layer": 1,
            "angle": "it.turn * pi() / 2",
            "texture": tex(5),
            "states": [
                {"when": "it.lock == 'brass'", "color": "#b8923a", "texture": tex(6)},
                {"when": "it.lock == 'teal'", "color": "#2f9aa0", "texture": tex(7)},
                {"when": "it.open > 0.2", "height": 0.95},
                {"when": "it.open > 0.4", "height": 0.65},
                {"when": "it.open > 0.6", "height": 0.35},
                {"when": "it.open > 0.8", "height": 0.12},
                {"when": "it.open >= 1", "height": 0.03},
            ],
        },
    },
    "hero": {
        "components": {"a": 0, "body": {"w": 0.5, "h": 0.5, "middle": True, "mass": 1}, "vel": {"x": 0, "y": 0}},
        "view": {
            "shape": "circle",
            "color": "#7dff9a",
            "size": 0.6,
            "layer": 5,
            "angle": "it.a",
            "model": "heldRivet",
            "states": [
                {"when": "gun == 'scatter'", "model": "heldScatter"},
                {"when": "gun == 'arc'", "model": "heldArc"},
                {"when": "mapOpen", "model": "pointer"},
            ],
        },
    },
    "foe": {
        "components": {"kind": "ticker", "hp": 1, "most": 1, "awake": False, "a": 0, "cool": 0, "n": 0, "hit": -9, "way": None, "body": {"w": 0.5, "h": 0.5, "middle": True, "mass": 1}, "vel": {"x": 0, "y": 0}},
        "view": {
            "shape": "sphere",
            "color": "#b8862e",
            "size": 0.5,
            "height": 0.4,
            "layer": 3,
            "angle": "it.a",
            "model": "ticker",
            "bar": {"value": "it.hp", "max": "it.most", "color": "#ff6b5a", "when": "it.hp < it.most && it.kind != 'ticker'"},
            "states": [
                {"when": "it.kind == 'stoker'", "model": "stoker", "color": "#55606b"},
                {"when": "it.kind == 'anvil'", "model": "anvil", "color": "#6b4a3a"},
                {"when": "step - it.hit < 3", "color": "#ffffff"},
            ],
        },
    },
    "wreck": {
        "components": {"kind": "ticker", "a": 0},
        "view": {
            "shape": "circle",
            "color": "#6e5524",
            "size": 0.5,
            "layer": 0,
            "angle": "it.a",
            "model": "wreck",
            "scale": "it.kind == 'anvil' ? 1.7 : it.kind == 'stoker' ? 1.25 : 1",
            "states": [{"when": "it.kind == 'stoker'", "color": "#3c444c"}, {"when": "it.kind == 'anvil'", "color": "#4d362b"}],
        },
    },
    "ember": {
        "components": {"born": 0, "a": 0, "body": {"w": 0.2, "h": 0.2, "middle": True}, "vel": {"x": 0, "y": 0}},
        "view": {"shape": "sphere", "color": "#ff8a2a", "size": 0.2, "layer": 4, "angle": "it.a", "model": "ember"},
    },
    "pickup": {
        "components": {"kind": "medkit"},
        "view": {
            "shape": "diamond",
            "color": {"by": "kind", "map": pick_colors},
            "size": 0.5,
            "layer": 2,
            "model": "medkit",
            "states": [{"when": f"it.kind == '{kind}'", "model": kind} for kind in ("plate", "shells", "cells", "scatter", "arc")]
            + [{"when": "it.kind == 'brass' || it.kind == 'teal'", "model": "card"}],
        },
    },
    "lift": {"view": {"shape": "square", "color": "#f2b632", "size": 0.96, "layer": 0, "texture": tex(9), "model": "lift"}},
    "lamp": {"view": {"shape": "ring", "color": "#ffe9b0", "size": 0.3, "layer": 6, "model": "lamp", "opacity": "mapOpen ? 0 : 1"}},
    "spark": {
        "components": {"born": 0, "hot": False},
        "view": {
            "shape": "sphere",
            "color": "#d9dde2",
            "size": 0.09,
            "height": 0.09,
            "layer": 4,
            "scale": "1 + (step - it.born) * 0.35",
            "opacity": "1 - (step - it.born) * 0.2",
            "states": [{"when": "it.hot", "color": "#ffb347"}],
        },
    },
    "blast": {
        "components": {"born": 0},
        "view": {"shape": "sphere", "color": "#ffb347", "size": 1.2, "height": 1.2, "layer": 4, "scale": "0.5 + (step - it.born) * 0.32", "opacity": "0.9 - (step - it.born) * 0.11"},
    },
}


def foe(kind):
    return {"type": "foe", "with": {"kind": kind}}


def wall(skin):
    return {"type": "wall", "with": {"skin": skin}}


def pick(kind):
    return {"type": "pickup", "with": {"kind": kind}}


legend = {
    "#": "wall",
    "%": wall("plate"),
    "=": wall("stone"),
    "&": wall("pipes"),
    "g": wall("glaze"),
    "c": "crate",
    "w": "pane",
    "o": "barrel",
    "D": "door",
    "B": {"type": "door", "with": {"lock": "brass"}},
    "T": {"type": "door", "with": {"lock": "teal"}},
    "b": pick("brass"),
    "t": pick("teal"),
    "+": pick("medkit"),
    "a": pick("plate"),
    "s": pick("shells"),
    "e": pick("cells"),
    "S": pick("scatter"),
    "A": pick("arc"),
    "1": foe("ticker"),
    "2": foe("stoker"),
    "3": foe("anvil"),
    "P": "hero",
    "X": "lift",
    "*": "lamp",
}

HELD = "event.held != null ? event.held : event.dir != null ? [event.dir] : []"
PRESSED = lambda name: f"(event.buttons != null && event.buttons.{name} == true)"

procedures = {
    # What the hero takes: plate soaks up half of it while there is plate.
    "wound": {
        "args": ["n"],
        "do": [
            {"let": {"soak": "min(plate, floor(n / 2))"}},
            {"set": {"plate": "plate - soak", "hp": "max(0, hp - (n - soak))"}},
            {"shake": 0.4},
            {"sound": "hurt"},
        ],
    },
    "strike": {
        "args": ["f", "dmg"],
        "do": [
            {
                "if": {
                    "when": "f.hp <= dmg",
                    "then": [
                        {"spawn": {"type": "wreck", "at": "{ x: f.pos.x, y: f.pos.y }", "with": {"kind": "f.kind", "a": "f.a"}}},
                        {"destroy": "f"},
                        {"set": {"felled": "felled + 1"}},
                        {"sound": "fall"},
                    ],
                    "else": [{"update": {"entity": "f", "set": {"hp": "it.hp - dmg", "awake": "true", "hit": "step"}}}, {"sound": "clang"}],
                }
            }
        ],
    },
    # A barrel goes up: everything near is struck, and barrels near it are lit to follow.
    "burst": {
        "args": ["o"],
        "do": [
            {"let": {"where": "{ x: o.pos.x, y: o.pos.y }"}},
            {"destroy": "o"},
            {"spawn": {"type": "blast", "at": "{ x: where.x, y: where.y, z: 0.1 }", "with": {"born": "step"}}},
            {"each": {"in": "filter('foe', f => hypot(f.pos.x - where.x, f.pos.y - where.y) < data.blast)", "as": "near", "do": [{"call": {"name": "strike", "with": {"f": "near", "dmg": "9"}}}]}},
            {"update": {"entity": "filter('barrel', b => b.fuse == 0 && hypot(b.pos.x - where.x, b.pos.y - where.y) < data.blast)", "set": {"fuse": "5"}}},
            {"if": {"when": "hypot(me().pos.x - where.x, me().pos.y - where.y) < data.blast", "then": [{"call": {"name": "wound", "with": {"n": "28"}}}]}},
            {"shake": 0.7},
            {"sound": "boom"},
        ],
    },
    "shoot": {
        "args": ["g"],
        "do": [
            {"let": {"w": "data.guns[gun]"}},
            {
                "if": {
                    "when": "w.ammo != '' && ammo() <= 0",
                    "then": [{"set": {"gun": "'rivet'", "cool": "8"}}, {"sound": "dry"}, {"toast": "Empty. Back to the rivet gun."}, {"return": True}],
                }
            },
            {"set": {"shells": "gun == 'scatter' ? shells - 1 : shells", "cells": "gun == 'arc' ? cells - 1 : cells", "cool": "w.cool", "flash": "3"}},
            {
                "each": {
                    "in": "range(w.pellets)",
                    "as": "i",
                    "do": [
                        {"let": {"r": "ray(me(), me().a + (random(2001) - 1000) / 1000 * w.spread, w.reach, 'foe')"}},
                        {"spawn": {"type": "spark", "at": "{ x: r.x, y: r.y, z: 0.5 }", "with": {"born": "step", "hot": "r.hit != null && is(r.hit, 'foe')"}}},
                        {
                            "if": {
                                "when": "r.hit != null && is(r.hit, 'foe')",
                                "then": [{"call": {"name": "strike", "with": {"f": "r.hit", "dmg": "w.dmg"}}}],
                                "else": [{"if": {"when": "r.hit != null && is(r.hit, 'barrel')", "then": [{"call": {"name": "burst", "with": {"o": "r.hit"}}}]}}],
                            }
                        },
                    ],
                }
            },
            # A shot is heard: what sleeps near by wakes.
            {"update": {"entity": "filter('foe', f => !f.awake && gap(f, me()) < data.heard)", "set": {"awake": "true"}}},
            {"if": {"when": "w.kick > 0", "then": [{"shake": 0.2}]}},
            # No two shots sound quite alike — by the step, not by chance, so nothing is drawn from the state.
            {"sound": {"name": "w.sound", "pitch": "0.94 + (step % 5) * 0.03"}},
        ],
    },
    "take": {
        "args": ["p"],
        "do": [
            {"let": {"k": "p.kind"}},
            {"if": {"when": "(k == 'medkit' && hp >= 100) || (k == 'plate' && plate >= 100)", "then": [{"return": True}]}},
            {
                "set": {
                    "hp": "k == 'medkit' ? min(100, hp + 30) : hp",
                    "plate": "k == 'plate' ? min(100, plate + 50) : plate",
                    "shells": "k == 'shells' || k == 'scatter' ? shells + 8 : shells",
                    "cells": "k == 'cells' || k == 'arc' ? cells + 40 : cells",
                    "owned": "(k == 'scatter' || k == 'arc') && !contains(owned, k) ? push(owned, k) : owned",
                    "gun": "k == 'scatter' || k == 'arc' ? k : gun",
                    "brass": "brass || k == 'brass'",
                    "teal": "teal || k == 'teal'",
                }
            },
            {"toast": "{data.found[k]}"},
            {"sound": "pick"},
            {"destroy": "p"},
        ],
    },
    # One foe's tick: wake, find the hero, close in, strike or throw.
    "think": {
        "args": ["f", "g"],
        "do": [
            {"let": {"d": "gap(f, g)", "b": "bearing(f, g)", "k": "data.foes[f.kind]", "mine": "(step + f.n) % 4 == 0"}},
            {
                "if": {
                    "when": "!f.awake",
                    "then": [
                        {"if": {"when": "mine && d < data.sight && sees(f, g)", "then": [{"update": {"entity": "f", "set": {"awake": "true", "a": "b"}}}, {"sound": "wake"}]}},
                        {"return": True},
                    ],
                }
            },
            {"let": {"clear": "sees(f, g)"}},
            # Out of sight it goes by the passages, asking the way now and then.
            {"if": {"when": "!clear && mine", "then": [{"update": {"entity": "f", "set": {"way": "wayTo(spot(f), spot(g), 40)"}}}]}},
            {
                "let": {
                    "h": "clear || f.way == null ? b : atan2(round(f.pos.y) + data.step[f.way][1] - f.pos.y, round(f.pos.x) + data.step[f.way][0] - f.pos.x)",
                    "near": "f.kind == 'stoker' ? clear && d < 4.5 : d < k.reach * 0.8",
                }
            },
            {
                "update": {
                    "entity": "f",
                    "set": {"a": "h", "cool": "max(0, it.cool - 1)", "vel": "near ? vec(0, 0) : vec(cos(h) * k.speed, sin(h) * k.speed)"},
                }
            },
            {
                "if": {
                    "when": "f.cool == 0 && clear && d < k.reach",
                    "then": [
                        {"update": {"entity": "f", "set": {"cool": "k.cool"}}},
                        {
                            "if": {
                                "when": "f.kind == 'stoker'",
                                "then": [
                                    {
                                        "spawn": {
                                            "type": "ember",
                                            "at": "{ x: f.pos.x + cos(b) * 0.45, y: f.pos.y + sin(b) * 0.45 }",
                                            "with": {"born": "step", "a": "b", "vel": "vec(cos(b) * data.ember, sin(b) * data.ember)"},
                                        }
                                    },
                                    {"sound": "throw"},
                                ],
                                "else": [{"call": {"name": "wound", "with": {"n": "k.bite"}}}, {"sound": "bite"}],
                            }
                        },
                    ],
                }
            },
        ],
    },
}

rules = [
    {
        "on": "start",
        "do": [
            {"update": {"entity": "'hero'", "set": {"a": "face * pi() / 2"}}},
            {
                "update": {
                    "entity": "'foe'",
                    "set": {
                        "hp": "data.foes[it.kind].hp",
                        "most": "data.foes[it.kind].hp",
                        "n": "random(4)",
                        "a": "random(8) * pi() / 4",
                        "body": "{ w: data.foes[it.kind].w, h: data.foes[it.kind].w, middle: true, mass: it.kind == 'anvil' ? 4 : 1 }",
                    },
                }
            },
            # A door stands across its passage: between walls to its left and right, or above and below.
            {"update": {"entity": "'door'", "set": {"turn": "size(at(cell(it.pos.x - 1, it.pos.y), 'wall')) > 0 ? 0 : 1"}}},
            {"set": {"foes": "count('foe')"}},
        ],
    },
    {
        "on": "tick",
        "let": {"g": "me()", "held": HELD},
        "do": [
            {"set": {"step": "step + 1", "cool": "max(0, cool - 1)", "flash": "max(0, flash - 1)"}},
            # Turning: the mouse or a finger, and the two keys.
            {"update": {"entity": "g", "set": {"a": f"it.a + event.look + (({PRESSED('right')} ? 1 : 0) - ({PRESSED('left')} ? 1 : 0)) * data.turn"}}},
            {
                "let": {
                    "fwd": "(contains(held, 'up') ? 1 : 0) - (contains(held, 'down') ? 1 : 0)",
                    "side": "(contains(held, 'right') ? 1 : 0) - (contains(held, 'left') ? 1 : 0)",
                }
            },
            {"let": {"pace": "data.speed * (fwd != 0 && side != 0 ? 0.7071 : 1)"}},
            {"update": {"entity": "g", "set": {"vel": "vec((cos(it.a) * fwd - sin(it.a) * side) * pace, (sin(it.a) * fwd + cos(it.a) * side) * pace)"}}},
            {"each": {"in": "filter('foe', f => gap(f, g) < data.far)", "as": "f", "do": [{"call": {"name": "think", "with": {"f": "f", "g": "g"}}}]}},
            {"update": {"entity": "filter('foe', f => gap(f, g) >= data.far)", "set": {"vel": "vec(0, 0)"}}},
            {"if": {"when": f"cool == 0 && !mapOpen && {PRESSED('fire')}", "then": [{"call": {"name": "shoot", "with": {"g": "g"}}}]}},
            {"each": {"in": "filter('barrel', b => b.fuse == 1)", "as": "lit", "do": [{"call": {"name": "burst", "with": {"o": "lit"}}}]}},
            {"update": {"entity": "filter('barrel', b => b.fuse > 1)", "set": {"fuse": "it.fuse - 1"}}},
            {"physics.step": {}},
            {"each": {"in": "filter('pickup', p => gap(p, me()) < data.grab)", "as": "p", "do": [{"call": {"name": "take", "with": {"p": "p"}}}]}},
            # Doors: one that may open does so as the hero comes near; a locked one says what it wants.
            {
                "each": {
                    "in": "filter('door', d => d.open == 0 && gap(d, me()) < data.door)",
                    "as": "d",
                    "do": [
                        {
                            "if": {
                                "when": "d.lock == '' || (d.lock == 'brass' && brass) || (d.lock == 'teal' && teal)",
                                "then": [{"update": {"entity": "d", "set": {"open": "0.05"}}}, {"sound": "door"}],
                                "else": [{"if": {"when": "step - said > 75", "then": [{"set": {"said": "step"}}, {"toast": "This door wants the {d.lock} card."}, {"sound": "dry"}]}}],
                            }
                        }
                    ],
                }
            },
            {"update": {"entity": "filter('door', d => d.open > 0 && d.open < 1)", "set": {"open": "min(1, it.open + 0.09)", "solid": "it.open + 0.09 < 0.75"}}},
            {"destroy": "filter('spark', s => step - s.born >= 5)"},
            {"destroy": "filter('blast', s => step - s.born >= 8)"},
            {"destroy": "filter('ember', e => step - e.born > 160)"},
            {"if": {"when": "any('lift', l => gap(l, me()) < 0.6)", "then": [{"set": {"done": "true"}}, {"sound": "out"}]}},
        ],
    },
    # An ember stops at a wall, and burns the hero it reaches.
    {
        "on": "physics.hit",
        "when": "is(event.entity, 'ember')",
        "do": [{"spawn": {"type": "spark", "at": "{ x: event.entity.pos.x, y: event.entity.pos.y, z: 0.5 }", "with": {"born": "step", "hot": "true"}}}, {"destroy": "event.entity"}],
    },
    {
        "on": "physics.contact",
        "when": "is(event.entity, 'ember') && is(event.other, 'hero')",
        "do": [{"destroy": "event.entity"}, {"call": {"name": "wound", "with": {"n": "data.foes.stoker.bite"}}}],
    },
    {"on": "input.button", "when": "event.name == 'fire' && cool == 0 && !mapOpen", "do": [{"call": {"name": "shoot", "with": {"g": "me()"}}}]},
    {
        "on": "input.button",
        "when": "event.name == 'swap' && size(owned) > 1",
        "do": [{"set": {"gun": "owned[(indexOf(owned, gun) + 1) % size(owned)]", "cool": "max(cool, 6)"}}, {"sound": "swap"}],
    },
    {"on": "input.button", "when": "event.name == 'map'", "do": [{"set": {"mapOpen": "!mapOpen"}}]},
    {"on": "input.restart", "do": [{"restart": True}]},
]

game = {
    "format": "mulmogamescript/0",
    "id": "rustvault",
    "title": "Rustvault",
    "description": "A foundry gone to rust, walked through your own eyes with a rivet gun in hand: clockwork tickers, ember-throwing stokers and hammer-fisted anvils between you and the lift. The first game with models built of parts and pictures on its walls; the looking, the walking, the shots and the machines' wits are all the script's own arithmetic on a clock.",
    "howToPlay": "Find the lift. W A S D (or the arrows up and down) walk and step aside; the mouse turns you once you click the picture (Escape lets it go), and so do Left and Right, or Q and E. Click or Space fires; F changes what you hold once you have found more; M shows the map. On a phone: the cross walks, a finger dragged over the picture turns. Doors open as you come near; a door with a brass or teal band wants the card of that colour. Barrels go up when shot — stand back.",
    "kits": ["grid", "physics"],
    "clock": {"ticksPerSecond": 30},
    "camera": {"follow": "hero", "chase": {"angle": "it.a", "distance": 0, "height": EYE, "level": True, "when": "!mapOpen", "fov": 66}},
    "assets": {"sheets": {"textures": {"src": "assets/textures.png", "cell": 256}}, "models": MODELS},
    "data": {
        "speed": 3.4,
        "turn": 0.075,
        "far": 15,
        "sight": 10,
        "heard": 7,
        "grab": 0.6,
        "door": 1.7,
        "blast": 2.1,
        "ember": 5.5,
        "foes": FOES,
        "guns": GUNS,
        "step": {"up": [0, -1], "down": [0, 1], "left": [-1, 0], "right": [1, 0]},
        "found": {
            "medkit": "Patched up.",
            "plate": "Boiler plate, strapped on.",
            "shells": "Eight shells.",
            "cells": "Forty cells.",
            "scatter": "A scatter gun! F changes what you hold.",
            "arc": "The arc coil! F changes what you hold.",
            "brass": "The brass card.",
            "teal": "The teal card.",
        },
    },
    "controls": {
        "dpad": True,
        # The mouse turns and its buttons fire and change tool — except over the map, where it is the page's again.
        "look": {"button": "fire", "second": "swap", "when": "!mapOpen"},
        "restart": True,
        "tools": "top-right",
        "buttons": {
            "fire": {"label": "Fire", "keys": [" "], "place": "bottom-right", "size": "large", "shape": "circle", "color": "#c8423f"},
            "left": {"label": "⟲", "keys": ["ArrowLeft", "q"], "place": "bottom-right", "size": "medium", "shape": "circle"},
            "right": {"label": "⟳", "keys": ["ArrowRight", "e"], "place": "bottom-right", "size": "medium", "shape": "circle"},
            "swap": {"label": "{data.guns[gun].name}", "keys": ["f"], "when": "size(owned) > 1", "place": "right", "size": "small"},
            "map": {"label": "{mapOpen ? 'Back' : 'Map'}", "keys": ["m"], "place": "top-left", "size": "small"},
        },
    },
    "functions": {
        "me": {"args": [], "value": "first(entities('hero'))"},
        "gap": {"args": ["a", "b"], "value": "hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y)"},
        "bearing": {"args": ["a", "b"], "value": "atan2(b.pos.y - a.pos.y, b.pos.x - a.pos.x)"},
        "spot": {"args": ["e"], "value": "cell(round(e.pos.x), round(e.pos.y))"},
        # Whether a line from one to the hero meets nothing on the way.
        "sees": {"args": ["f", "g"], "value": "is(ray(f, bearing(f, g), gap(f, g) + 1, 'hero', 'pane').hit, 'hero')"},
        "ammo": {"args": [], "value": "gun == 'scatter' ? shells : gun == 'arc' ? cells : -1"},
    },
    "procedures": procedures,
    "state": {
        "step": 0,
        "face": 0,
        "hp": 100,
        "plate": 0,
        "shells": 0,
        "cells": 0,
        "gun": "rivet",
        "owned": ["rivet"],
        "cool": 0,
        "flash": 0,
        "brass": False,
        "teal": False,
        "felled": 0,
        "foes": 0,
        "said": -99,
        "done": False,
        "mapOpen": False,
    },
    "archetypes": archetypes,
    "legend": legend,
    "rules": rules,
    "outcomes": [
        {"result": "win", "when": "done", "message": "The lift takes you up, with {hp} health left and {felled} of {foes} machines stopped."},
        {"result": "lose", "when": "hp <= 0", "message": "The vault keeps you. {felled} of {foes} machines stopped."},
    ],
    "levelChecks": [
        {"check": "count('hero') == 1", "message": "A level needs exactly one hero (P)."},
        {"check": "count('lift') >= 1", "message": "A level needs a lift to leave by (X)."},
    ],
    "hud": [
        {"label": "Health", "value": "hp", "bar": {"max": "100", "color": "#e5484d"}, "place": "bottom-left", "size": "large"},
        {"label": "Plate", "value": "plate", "when": "plate > 0", "place": "bottom-left", "size": "medium", "color": "#8fb4dc"},
        {"label": "Holding", "value": "data.guns[gun].name + (ammo() < 0 ? '' : ' × ' + ammo())", "place": "bottom-left", "size": "medium", "color": "#ffd166"},
        {"label": "Cards", "value": "(brass ? 'Brass ' : '') + (teal ? 'Teal' : '')", "when": "brass || teal", "place": "top", "size": "medium", "color": "#ffd166"},
        {"label": "Machines", "value": "count('foe')", "place": "top", "size": "small"},
    ],
    "sounds": {
        # The tools, the blast and what is found are JingleScript's own effects; the rest are plain tones.
        "rivet": {"sfx": "pistol", "variant": "cartoon", "len": 0.5, "gain": 0.7},
        "scatter": {
            "jingle": {
                "format": "jinglescript/1",
                "tempo": 60,
                "length": {"seconds": 1.2},
                "master": {"reverb": "room"},
                "tracks": [
                    {"instrument": "pistol", "notes": [{"at": {"seconds": 0}, "variant": "shot"}]},
                    {"instrument": "impact", "gain": -6, "notes": [{"at": {"seconds": 0}, "variant": "hard"}]},
                ],
            }
        },
        "arc": {"sfx": "laser", "pitch": "C6", "len": 0.35, "gain": 0.45},
        "dry": {"sfx": "knock", "variant": "table", "len": 0.3, "gain": 0.5},
        "clang": {"tone": {"freq": 1250, "ms": 60, "wave": "triangle", "slideTo": 700, "gain": 0.3}},
        "fall": {"notes": [{"freq": 300, "ms": 70, "wave": "sawtooth", "slideTo": 120, "gain": 0.4}, {"freq": 110, "ms": 140, "wave": "noise", "gain": 0.3}]},
        "hurt": {"tone": {"freq": 220, "ms": 200, "wave": "sawtooth", "slideTo": 70, "gain": 0.6}},
        "bite": {"tone": {"freq": 700, "ms": 60, "wave": "square", "slideTo": 300, "gain": 0.3}},
        "throw": {"sfx": "whoosh", "variant": "fast", "len": 0.6, "gain": 0.6},
        "wake": {"notes": [{"freq": 90, "ms": 90, "wave": "sawtooth", "gain": 0.3}, {"freq": 130, "ms": 120, "wave": "sawtooth", "gain": 0.3}]},
        "door": {"sfx": "whoosh", "variant": "soft", "len": 0.8, "gain": 0.5},
        "pick": {"sfx": "powerup", "variant": "chime", "pitch": "C5", "len": 0.9, "gain": 0.6},
        "swap": {"sfx": "clock", "variant": "tock", "len": 0.3},
        "boom": {"sfx": "explosion", "variant": "large", "len": 2.6, "reverb": "room"},
        "out": {"notes": [{"freq": 392, "ms": 110, "wave": "triangle"}, {"freq": 523, "ms": 110, "wave": "triangle"}, {"freq": 784, "ms": 260, "wave": "triangle"}]},
        "hum": {
            "notes": [
                {"freq": 55, "ms": 1800, "wave": "triangle", "gain": 0.2},
                {"freq": 52, "ms": 1800, "wave": "triangle", "gain": 0.2},
                {"freq": 58, "ms": 1800, "wave": "triangle", "gain": 0.2},
                {"freq": 49, "ms": 1800, "wave": "triangle", "gain": 0.2},
            ]
        },
    },
    "music": "done || hp <= 0 ? null : 'hum'",
    "theme": {
        "background": "#0c0d10",
        "sky": "#0b0c10",
        "board": "#2b2e36",
        "cell": "#2b2e36",
        "ground": {"sheet": "textures", "frame": 3, "cells": 1},
        "ceiling": {"height": 1.25, "color": "#24272e", "texture": tex(4)},
        "fog": {"color": "#0b0c10", "near": 3, "far": 17},
        "font": "condensed",
        "text": "#e8e3d6",
        "accent": "#ffb347",
        "button": "#2a2d33",
        "buttonText": "#f4f1e8",
        "readout": "plate",
    },
}

OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps(game, indent=2, ensure_ascii=False) + "\n")
print(f"{OUT}: {len(MODELS)} models, {sum(len(m['parts']) for m in MODELS.values())} parts")

# ---------------------------------------------------------------- the levels
# Drawn here with '.' for bare floor, which a level document writes as a space. Each is won by the bot in
# tests/bots-rustvault.ts before it is kept (tests/games.test.ts).

# A place's own looks, where they are not the game's: the boilers glow, the gallery is cold, the deep vault is darker
# and floored with flagstones.
SCENES = {
    "Boiler Row": {"sky": "#1a0d08", "fog": {"color": "#1a0d08", "near": 3, "far": 15}},
    "Coil Gallery": {"sky": "#07141a", "fog": {"color": "#07141a", "near": 4, "far": 19}, "ceiling": {"height": 1.25, "color": "#1c2a30", "texture": tex(11)}},
    "The Deep Vault": {"sky": "#050608", "fog": {"color": "#050608", "near": 2, "far": 12}, "ground": {"sheet": "textures", "frame": 14, "cells": 1}},
}

LEVELS = [
    (
        "Loading Dock",
        0,
        [
            "#####################",
            "#...#....*.....%....#",
            "#.P.D..........%..X.#",
            "#...#...1..c...%....#",
            "##D##..........%%D%%%",
            "#...#....o.....#....#",
            "#.+.#..1.......D.1..#",
            "#...#..........#..+.#",
            "#####=====D=====#####",
            "    =....*....=",
            "    =.1.....a.=",
            "    =....c....=",
            "    ===========",
        ],
    ),
    (
        "Boiler Row",
        0,
        [
            "%%%%%%%%%%%%%%%%%%%%%%%%%",
            "%...%......*......%..b..%",
            "%P..D.....2.......D..1..%",
            "%.s.%..c......c...%.....%",
            "%%%%%.............%%%%%%%",
            "    %..o..1...o...%",
            "%%%%%.............%%%%%%%",
            "%S..D......*......B...X.%",
            "%..1%....2........%.2...%",
            "%...%.............%...+.%",
            "%%%%%%%%%%%D%%%%%%%%%%%%%",
            "       &.......&",
            "       &.+.o.a.&",
            "       &&&&&&&&&",
        ],
    ),
    (
        "The Press Hall",
        0,
        [
            "===========================",
            "=.....w.........=....t....=",
            "=P....D....c....D..3......=",
            "=..+..w...1..1..=.........=",
            "===D===.........====..=====",
            "=.....=...cc....=.........=",
            "=..2..=.........=...o.o...=",
            "=.....=====T=====.........=",
            "=..a..=....*....=....2....=",
            "===B===.........=====D=====",
            "=..s..=..1...1..=.........=",
            "=.....=.........=..1...1..=",
            "=..S..=....X....=....b....=",
            "===========================",
        ],
    ),
    (
        "Coil Gallery",
        0,
        [
            "ggggggggggggggggggggggggg",
            "g..A.g.......1.......g.Xg",
            "gP...D..o.........o..B..g",
            "g.e..g....1.....1....g..g",
            "gggggg...............gggg",
            "g.+..g.1....cc....1..g",
            "g....D.......*.......g",
            "g.a..g...1.......1...g",
            "gggggg..o....2....o..g",
            "     g...............g",
            "     g..1....b....1..g",
            "     ggggggggggggggggg",
        ],
    ),
    (
        "The Deep Vault",
        0,
        [
            "&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&",
            "&....&......*......&....3.....&",
            "&P...D...1.....1...D.......t..&",
            "&.+..&.............&..o.....o.&",
            "&&D&&&....cc.......&&&&&..&&&&&",
            "&...&..............&.........&",
            "&.S.&&&&&&T&&&&&&&&&...2.....&",
            "&...&.....*.......&..........&",
            "&s..&..2.....2....&....cc....&",
            "&&&&&.............&..........&",
            "&A.e&...o.....o...&&&&B&&&&&&&",
            "&...D.............&....*.....&",
            "&.1.&....3........&.1.....1..&",
            "&&&&&.............&..........&",
            "    &......b......&....X..+..&",
            "    &&&&&&&&&&&&&&&&&&&&&&&&&&",
        ],
    ),
]

WALLS = set("#%=&gw")
for n, (title, face, rows) in enumerate(LEVELS, 1):
    wide = max(len(row) for row in rows)
    rows = [row.ljust(wide) for row in rows]
    # Nothing the hero can reach may touch the edge of the map: a body that walks off the top or the bottom is gone.
    (py, px) = next((y, row.index("P")) for y, row in enumerate(rows) if "P" in row)
    reached, edge = {(px, py)}, [(px, py)]
    while edge:
        x, y = edge.pop()
        assert 0 < x < wide - 1 and 0 < y < len(rows) - 1, f"{title}: the floor at {x},{y} is open to the edge"
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if (nx, ny) not in reached and rows[ny][nx] not in WALLS:
                reached.add((nx, ny))
                edge.append((nx, ny))
    assert any(rows[y][x] == "X" for x, y in reached), f"{title}: no lift can be reached"
    level = {
        "format": "mulmogamescript-level/0",
        "game": "rustvault",
        "title": title,
        "author": "MulmoGameScript",
        "map": [row.replace(".", " ").rstrip() for row in rows],
        "vars": {"face": face},
        **({"scene": SCENES[title]} if title in SCENES else {}),
    }
    path = OUT.parent / "levels" / f"{n:02d}.json"
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(level, indent=2, ensure_ascii=False) + "\n")
print(f"{len(LEVELS)} levels")
