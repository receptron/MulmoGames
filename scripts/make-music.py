#!/usr/bin/env python3
"""Background music for the games that have it: original tunes, written here in a few lines each and laid into each
game's `sounds` as a JingleScript `jingle`, which its `music` loops.

    python3 scripts/make-music.py && yarn format

A tune is its chords (one a bar, four beats) and a melody (eight half-beats a bar: a pitch, `-` to hold, `.` to rest);
the band around it — what strums, what walks below, what ticks — is a few patterns of the same eight steps. The JSON
this writes is still the game: it plays without this script. Nobody can check a tune here but by its numbers: listen.
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
FLATS = {"Db": "C#", "Eb": "D#", "Gb": "F#", "Ab": "G#", "Bb": "A#"}


def midi(note):
    name, octave = note[:-1], int(note[-1])
    return NAMES.index(FLATS.get(name, name)) + 12 * (octave + 1)


def named(number):
    return f"{NAMES[number % 12]}{number // 12 - 1}"


def triad(chord, octave):
    """The root, third and fifth of 'G' or 'Em', from the given octave up."""
    minor = chord.endswith("m")
    root = midi(f"{chord[:-1] if minor else chord}{octave}")
    return [root, root + (3 if minor else 4), root + 7]


def melody(bars, shift=0):
    notes, step = [], 0
    for bar in bars:
        tokens = bar.split()
        assert len(tokens) == 8, bar
        for token in tokens:
            if token == "-":
                notes[-1]["len"] += 0.5
            elif token != ".":
                notes.append({"at": step / 2, "pitch": named(midi(token) + shift), "len": 0.5})
            step += 1
    return notes


def comp(chords, pattern, octave=3, vel=0.7):
    """`x` strums the whole chord; 1, 2, 3 and 4 pick one of its notes (4 is the root an octave up)."""
    notes = []
    for bar, chord in enumerate(chords):
        tones = triad(chord, octave)
        tones.append(tones[0] + 12)
        for i, mark in enumerate(pattern):
            if mark == "x":
                notes.append({"at": bar * 4 + i / 2, "pitch": [named(t) for t in tones[:3]], "vel": vel})
            elif mark in "1234":
                notes.append({"at": bar * 4 + i / 2, "pitch": named(tones[int(mark) - 1]), "vel": vel})
    return notes


def held(chords, octave=3):
    """Each chord held for its bar: a pad."""
    return [{"at": bar * 4, "pitch": [named(t) for t in triad(chord, octave)], "len": 4, "vel": 0.6} for bar, chord in enumerate(chords)]


def bass(chords, pattern, octave=2):
    """R the root, T the third, F the fifth, O the octave; `-` holds, `.` rests."""
    notes = []
    for bar, chord in enumerate(chords):
        root, third, fifth = triad(chord, octave)
        for i, mark in enumerate(pattern):
            if mark == "-" and notes:
                notes[-1]["len"] += 0.5
            elif mark in "RTFO":
                notes.append({"at": bar * 4 + i / 2, "pitch": named({"R": root, "T": third, "F": fifth, "O": root + 12}[mark]), "len": 0.5})
    return notes


def beat(bars, pattern, variant):
    return [{"at": bar * 4 + i / 2, "variant": variant} for bar in range(bars) for i, mark in enumerate(pattern) if mark == "x"]


def tune(tempo, chords, lead, tracks, reverb="room", gain=0.22):
    """A jingle of whole bars that goes round without a gap: no fade at its end."""
    score = {
        "format": "jinglescript/1",
        "tempo": tempo,
        "length": {"beats": len(chords) * 4},
        "master": {"reverb": reverb, "fadeOut": 0},
        "tracks": [lead, *tracks],
    }
    return {"jingle": score, "gain": gain}


def track(instrument, notes, gain=0, pan=0):
    """`gain` in decibels; `pan` from -1 (left) to 1 (right), written as JingleScript has it: 0 to 1."""
    return {"instrument": instrument, **({"gain": gain} if gain else {}), **({"pan": 0.5 + pan / 2} if pan else {}), "notes": notes}


TUNES = {}

# Larkspur Rally: a bright lane tune for a buggy — a marimba over a strummed ukulele.
chords = "G C G D  G C D G  Em C G D  G C D G".split()
TUNES["larkspur-rally"] = {
    "bgm": tune(
        132,
        chords,
        track(
            "marimba",
            melody(
                [
                    "D5 - B4 D5 G5 - D5 -", "E5 - C5 E5 G5 - E5 -", "D5 - B4 D5 G5 - B5 -", "A5 - F#5 - D5 - - .",
                    "D5 - B4 D5 G5 - D5 -", "E5 - G5 E5 C5 - E5 -", "F#5 - A5 F#5 D5 - F#5 -", "G5 - - - . . D5 E5",
                    "G5 - E5 - B4 - E5 G5", "E5 - C5 - G4 - C5 E5", "D5 - B4 - G4 - B4 D5", "A4 - D5 - F#5 - A5 -",
                    "B5 - G5 B5 D5 - G5 -", "C6 - G5 E5 C5 - E5 -", "D5 F#5 A5 F#5 D5 - F#5 -", "G5 - - - . . . .",
                ]
            ),
        ),
        [
            track("ukulele", comp(chords, "x..xx.x."), -8, -0.3),
            track("organ", bass(chords, "R-..F-.."), -9),
            track("clap", beat(16, "..x...x.", "hands"), -15, 0.2),
            track("clock", beat(16, "x.x.x.x.", "tick"), -17),
        ],
    )
}

# Juniper Hop: a hopping tune — a xylophone that climbs as the squirrel does.
chords = "C C F G  C C F G  Am F C G  F G C C".split()
TUNES["juniper-hop"] = {
    "bgm": tune(
        126,
        chords,
        track(
            "xylophone",
            melody(
                [
                    "E5 G5 C6 - G5 - E5 -", "E5 G5 C6 - G5 - - .", "F5 A5 C6 - A5 - F5 -", "G5 B5 D6 - B5 - G5 .",
                    "E5 G5 C6 - G5 - E5 -", "C6 - B5 A5 G5 - E5 -", "F5 - A5 - C6 - A5 -", "G5 - - . D5 E5 F5 G5",
                    "A5 - E5 - C5 - E5 A5", "A5 - F5 - C5 - F5 A5", "G5 - E5 - C5 - E5 G5", "G5 - D5 - B4 - D5 G5",
                    "A5 - C6 - A5 - F5 -", "B5 - D6 - B5 - G5 -", "C6 - G5 E5 C5 - E5 G5", "C6 - - - . . . .",
                ]
            ),
        ),
        [
            track("ukulele", comp(chords, "..x...x."), -8, 0.3),
            track("marimba", bass(chords, "R...F..."), -6),
            track("clock", beat(16, "x.x.x.x.", "tick"), -18),
        ],
    )
}

# Orchard Tumble: a music box in an orchard, unhurried, for fruit that falls in pairs.
chords = "F Dm Bb C  F Dm Gm C  Bb C F F".split()
TUNES["orchard-tumble"] = {
    "bgm": tune(
        100,
        chords,
        track(
            "musicbox",
            melody(
                [
                    "A5 - - C6 A5 - F5 -", "F5 - - A5 F5 - D5 -", "D5 - F5 - Bb5 - A5 G5", "G5 - E5 - C5 - - .",
                    "A5 - - C6 A5 - F5 -", "D5 - F5 A5 D6 - C6 -", "Bb5 - G5 - D5 - G5 Bb5", "C6 - - - G5 - E5 -",
                    "D5 - F5 - Bb5 - D6 -", "C6 - Bb5 - G5 - E5 -", "F5 - A5 - C6 - A5 -", "F5 - - - . . . .",
                ]
            ),
        ),
        [track("vibraphone", comp(chords, "1.2.3.2.", vel=0.55), -9), track("marimba", bass(chords, "R-------"), -8)],
    )
}

# Mosaic Drop: slow glass — a vibraphone thinking a move over.
chords = "Dm G Dm G  Dm C G Dm".split()
TUNES["mosaic-drop"] = {
    "bgm": tune(
        84,
        chords,
        track(
            "vibraphone",
            melody(
                [
                    "D5 - - F5 A5 - - -", "B5 - - G5 D5 - - -", "F5 - - A5 D6 - C6 -", "B5 - - - G5 - - .",
                    "A5 - - F5 D5 - F5 -", "E5 - - G5 C6 - - -", "B5 - D6 - B5 - G5 -", "A5 - - - . . . .",
                ]
            ),
        ),
        [track("organ", held(chords), -16), track("glockenspiel", comp(chords, "....4...", octave=5, vel=0.4), -12, 0.3)],
        reverb="hall",
    )
}

# Pantry Run: on tiptoe — short marimba notes, a clock, three cats somewhere.
chords = "Em Em Am B  Em Em C B  Am Em B Em".split()
TUNES["pantry-run"] = {
    "bgm": tune(
        112,
        chords,
        track(
            "marimba",
            melody(
                [
                    "E5 . G5 . B5 . G5 .", "E5 . G5 . B5 A5 G5 .", "A5 . C6 . E6 . C6 .", "B5 . D#5 . F#5 . B4 .",
                    "E5 . G5 . B5 . G5 .", "E6 . D6 . B5 . G5 .", "C6 . G5 . E5 . G5 .", "F#5 . D#5 . B4 . . .",
                    "A4 C5 E5 . A5 . E5 .", "G4 B4 E5 . G5 . E5 .", "F#5 . A5 . B5 . D#6 .", "E6 . . . E5 . . .",
                ]
            ),
        ),
        [
            track("marimba", bass(chords, "R..R..F."), -5),
            track("clock", beat(12, "x.x.x.x.", "tick"), -14, -0.3),
            track("clock", beat(12, "..x...x.", "tock"), -14, 0.3),
        ],
    )
}

# The Dawn Bell: the road between the village and the Hollow, and a fight on it.
chords = "G D Em C  G D C G".split()
battle = "Am Am F G  Am Am F E  F G Am Am  F G E E".split()
TUNES["dawn-bell"] = {
    "field": tune(
        92,
        chords,
        track(
            "musicbox",
            melody(
                [
                    "B4 - D5 - G5 - - F#5", "F#5 - D5 - A4 - - -", "G5 - - F#5 E5 - B4 -", "E5 - C5 - G4 - - .",
                    "B4 - D5 - G5 - - A5", "A5 - F#5 - D5 - - -", "E5 - G5 - C6 - B5 A5", "G5 - - - . . . .",
                ]
            ),
        ),
        [track("ukulele", comp(chords, "1.2.3.2.", vel=0.6), -8), track("organ", held(chords), -17)],
    ),
    "battle": tune(
        150,
        battle,
        track(
            "trumpet",
            melody(
                [
                    "A4 - C5 E5 A5 - E5 -", "A5 - G5 E5 C5 - E5 -", "F5 - A5 C6 A5 - F5 -", "G5 - B5 D6 B5 - G5 -",
                    "A4 - C5 E5 A5 - E5 -", "C6 - B5 A5 E5 - C5 -", "F5 - A5 - C6 - A5 -", "G#5 - B5 - E5 - - .",
                    "C6 - A5 - F5 - A5 -", "D6 - B5 - G5 - B5 -", "E6 - C6 - A5 - C6 E6", "E6 - - - . . A5 B5",
                    "C6 - A5 F5 C5 - F5 A5", "B5 - G5 D5 B4 - D5 G5", "G#5 - B5 - E5 - G#5 B5", "E5 - - - . . . .",
                ],
                shift=-12,
            ),
            -3,
        ),
        [
            track("organ", bass(battle, "R.R.R.F."), -8),
            track("xylophone", comp(battle, "x..x..x.", octave=4, vel=0.5), -11, 0.3),
            track("clap", beat(16, "..x...x.", "snappy"), -14),
        ],
        gain=0.2,
    ),
}

# The back room: a vibraphone, a bass that walks, somebody tapping a foot. One tune for each table.
chords = "Dm G C Am  Dm G C C".split()
TUNES["backroom-poker"] = {
    "bgm": tune(
        96,
        chords,
        track(
            "vibraphone",
            melody(
                [
                    "F5 - A5 - C6 - A5 .", "B5 - G5 - D5 - . .", "E5 - G5 - C6 - B5 .", "A5 - E5 - C5 - . .",
                    "F5 - D5 F5 A5 - C6 .", "B5 - D6 - B5 G5 . .", "G5 - E5 - C5 - E5 G5", "C6 - - - . . . .",
                ]
            ),
        ),
        [track("marimba", bass(chords, "R.T.F.T."), -5), track("tapdance", beat(8, "..x...x.", "toe"), -16, 0.2)],
    )
}
chords = "Gm C F Dm  Gm C F F".split()
TUNES["backroom-blackjack"] = {
    "bgm": tune(
        104,
        chords,
        track(
            "vibraphone",
            melody(
                [
                    "Bb5 - G5 - D5 - G5 .", "E5 - G5 - C6 - . .", "A5 - F5 - C5 - F5 A5", "F5 - D5 - A4 - . .",
                    "D5 - G5 - Bb5 - D6 .", "C6 - Bb5 - G5 - E5 .", "F5 - A5 - C6 - A5 F5", "F5 - - - . . . .",
                ]
            ),
        ),
        [track("marimba", bass(chords, "R.T.F.O."), -5), track("tapdance", beat(8, "..x...x.", "heel"), -16, -0.2)],
    )
}

# Yewgate: dusk in a maze — a few notes and the wind in the hedges.
chords = "Dm Bb Gm A  Dm Dm".split()
TUNES["yewgate"] = {
    "bgm": tune(
        60,
        chords,
        track(
            "vibraphone",
            melody(
                [
                    "D5 - - - F5 - - -", "D5 - - - Bb4 - - -", "G4 - - Bb4 D5 - - -", "C#5 - - - E5 - - -",
                    "A5 - - F5 D5 - - -", "D5 - - - . . . .",
                ]
            ),
        ),
        [track("organ", held(chords, octave=2), -15), track("wind", [{"at": 0, "variant": "breeze", "len": 24}], -12)],
        reverb="hall",
    )
}

# Thistle Drift: a night meadow turning — bells going round over a held chord.
chords = "Am F C G  Am F Dm E  F G Am Am".split()
TUNES["thistle-drift"] = {
    "bgm": tune(
        108,
        chords,
        track(
            "glockenspiel",
            melody(
                [
                    "A5 E5 C6 E5 A5 E5 C6 E5", "A5 F5 C6 F5 A5 F5 C6 F5", "G5 E5 C6 E5 G5 E5 C6 E5", "G5 D5 B5 D5 G5 D5 B5 D5",
                    "E6 - C6 - A5 - E5 -", "F5 - A5 - C6 - A5 -", "D6 - A5 - F5 - D5 -", "E5 - G#5 - B5 - E6 -",
                    "C6 A5 F5 A5 C6 A5 F5 A5", "D6 B5 G5 B5 D6 B5 G5 B5", "E6 C6 A5 C6 E6 C6 A5 C6", "A5 - - - . . . .",
                ]
            ),
            -4,
        ),
        [track("organ", held(chords), -12), track("marimba", bass(chords, "R---F---"), -7)],
        reverb="hall",
    )
}

# Stormglass Run: up through the front — a trumpet over a driven bass, and the rain.
chords = "Dm Dm Bb C  Dm Dm Bb A  Bb C Dm Dm  Gm A Dm Dm".split()
TUNES["stormglass-run"] = {
    "bgm": tune(
        138,
        chords,
        track(
            "trumpet",
            melody(
                [
                    "D5 - F5 A5 D6 - A5 -", "D6 - C6 A5 F5 - A5 -", "Bb5 - D6 - F6 - D6 -", "C6 - E6 - C6 - G5 -",
                    "D5 - F5 A5 D6 - A5 -", "F6 - E6 D6 A5 - F5 -", "Bb5 - D6 - Bb5 - G5 -", "A5 - C#6 - E6 - - .",
                    "D6 - Bb5 - F5 - Bb5 D6", "E6 - C6 - G5 - C6 E6", "F6 - D6 - A5 - D6 F6", "F6 - - - . . D6 E6",
                    "D6 - Bb5 G5 D5 - G5 Bb5", "C#6 - A5 E5 C#5 - E5 A5", "D6 - A5 F5 D5 - F5 A5", "D5 - - - . . . .",
                ],
                shift=-12,
            ),
            -3,
        ),
        [
            track("organ", bass(chords, "R.R.F.R."), -8),
            track("xylophone", comp(chords, "..x...x.", octave=4, vel=0.5), -11, -0.3),
            track("clap", beat(16, "..x...x.", "snappy"), -15),
            track("rain", [{"at": 0, "variant": "light", "len": 64}], -14),
        ],
        gain=0.2,
    )
}

MUSIC = {"dawn-bell": "fighting == 0 ? 'field' : 'battle'"}

def written(value, indent):
    """JSON as prettier keeps it, but a note on one line: a tune is hundreds of them."""
    pad = "  " * indent
    if isinstance(value, dict) and "at" in value:
        return "{ " + ", ".join(f"{json.dumps(k)}: {json.dumps(v)}" for k, v in value.items()) + " }"
    if isinstance(value, dict):
        return "{\n" + ",\n".join(f"{pad}  {json.dumps(k)}: {written(v, indent + 1)}" for k, v in value.items()) + f"\n{pad}}}"
    if isinstance(value, list):
        return "[\n" + ",\n".join(f"{pad}  {written(v, indent + 1)}" for v in value) + f"\n{pad}]"
    return json.dumps(value)


for game, tunes in TUNES.items():
    path = ROOT / "games" / game / "game.json"
    doc = json.loads(path.read_text())
    for name in tunes:
        doc.setdefault("sounds", {})[name] = f"@@{name}@@"
    doc["music"] = MUSIC.get(game, "'bgm'")
    text = json.dumps(doc, indent=2, ensure_ascii=False) + "\n"
    for name, sound in tunes.items():
        text = text.replace(f'"@@{name}@@"', written(sound, 2))
    path.write_text(text)
    print(game, ", ".join(tunes))
