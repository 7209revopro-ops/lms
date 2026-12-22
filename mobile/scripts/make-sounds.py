"""Synthesises the app's sound effects into assets/sounds/*.wav.

Original sounds made from sine tones and a little noise, so there is no licence to track and
anyone can regenerate or retune them:

    python3 scripts/make-sounds.py

Every sound is short, quiet and soft at both ends (no click), mono 44.1 kHz.
"""
import math
import struct
import wave
from pathlib import Path

RATE = 44_100
OUT = Path(__file__).resolve().parent.parent / "assets" / "sounds"


def note(freq: float, dur: float, *, vol: float = 0.5, decay: float = 6.0,
         attack: float = 0.004, partials=((1, 1.0), (2, 0.25), (3, 0.08))):
    """A bell-like tone: a few harmonics under an exponential decay."""
    n = int(RATE * dur)
    out = []
    for i in range(n):
        t = i / RATE
        env = min(1.0, t / attack) * math.exp(-decay * t)
        s = sum(a * math.sin(2 * math.pi * freq * k * t) for k, a in partials)
        out.append(vol * env * s / sum(a for _, a in partials))
    return out


def click(f0: float, f1: float, dur: float, *, decay: float = 70.0, snap: float = 0.5, seed: int = 7):
    """A soft button click: a short body whose pitch drops (the thump of a key
    going down) under a few milliseconds of filtered noise (the snap)."""
    import random
    rnd = random.Random(seed)
    n = int(RATE * dur)
    out, phase, low = [], 0.0, 0.0
    for i in range(n):
        t = i / RATE
        k = t / dur
        f = f1 + (f0 - f1) * math.exp(-6 * k)
        phase += 2 * math.pi * f / RATE
        body = math.sin(phase) * math.exp(-decay * t) * min(1.0, t / 0.0012)
        low += 0.35 * (rnd.uniform(-1, 1) - low)
        noise = low * math.exp(-900 * t)
        out.append(0.8 * body + snap * noise)
    return out


def silence(dur: float):
    return [0.0] * int(RATE * dur)


def mix(*tracks):
    """Overlays tracks given as (start_seconds, samples)."""
    end = max(int(RATE * start) + len(s) for start, s in tracks)
    out = [0.0] * end
    for start, s in tracks:
        o = int(RATE * start)
        for i, v in enumerate(s):
            out[o + i] += v
    peak = max(1e-9, max(abs(v) for v in out))
    return [v / peak * 0.9 for v in out] if peak > 0.9 else out


def write(name: str, samples, gain: float = 1.0):
    # A 6 ms fade at the end so nothing clicks when it stops.
    fade = int(RATE * 0.006)
    for i in range(min(fade, len(samples))):
        samples[-1 - i] *= i / fade
    OUT.mkdir(parents=True, exist_ok=True)
    with wave.open(str(OUT / f"{name}.wav"), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, v * gain)) * 32767)) for v in samples))
    print(f"  {name}.wav  {len(samples) / RATE * 1000:.0f} ms")


# Note frequencies (equal temperament, A4 = 440).
def hz(semitones_from_a4: int) -> float:
    return 440.0 * 2 ** (semitones_from_a4 / 12)


C5, E5, G5, C6, E6, G6, B6, A4, F4 = (hz(3), hz(7), hz(10), hz(15), hz(19), hz(22), hz(26), hz(0), hz(-4))

if __name__ == "__main__":
    print(f"writing to {OUT}")
    # A press: a soft, low click, like a rounded key going down.
    write("tap", click(760, 250, 0.07, decay=62, snap=0.55), gain=0.8)
    # A tab change: the same click, lighter and a little higher.
    write("select", click(980, 420, 0.05, decay=85, snap=0.4, seed=11), gain=0.7)
    # Something worked: two bell notes, a fourth apart.
    write("success", mix((0, note(E6, 0.35, decay=9)), (0.09, note(B6, 0.45, decay=8))), gain=0.6)
    # XP earned: a quick sparkle up a major triad.
    write("xp", mix((0, note(C6, 0.18, decay=18)), (0.06, note(E6, 0.18, decay=18)), (0.12, note(G6, 0.3, decay=12))), gain=0.55)
    # Level up: a short fanfare, the last note held.
    write("levelup", mix(
        (0.00, note(C5, 0.25, decay=10)), (0.11, note(E5, 0.25, decay=10)),
        (0.22, note(G5, 0.25, decay=10)), (0.33, note(C6, 0.9, decay=3.5)),
        (0.33, note(E6, 0.9, decay=3.5, vol=0.3)),
    ), gain=0.6)
    # Refused or failed: two soft low notes going down. Never harsh.
    write("error", mix((0, note(A4, 0.16, decay=14, partials=((1, 1.0), (2, 0.1)))),
                       (0.12, note(F4, 0.24, decay=12, partials=((1, 1.0), (2, 0.1))))), gain=0.5)
