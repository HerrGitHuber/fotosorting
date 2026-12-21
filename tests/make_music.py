#!/usr/bin/env python3
"""Calm music made from sine waves (no samples, so free to use anywhere):
soft pads, a quiet bell melody and a gentle room. usage: make_music.py <out.mp3> <key> <seconds> <seed>"""
import subprocess
import sys

import numpy as np

SR = 44100


def note_hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def env(n, a, r):
    e = np.ones(n)
    na, nr = int(a * SR), int(r * SR)
    e[:na] = np.linspace(0, 1, na) ** 2
    e[-nr:] *= np.linspace(1, 0, nr) ** 1.5
    return e


def pad(freqs, dur, rng):
    n = int(dur * SR)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for f in freqs:
        for k, amp in ((1, 1.0), (2, 0.35), (3, 0.12), (4, 0.06)):
            det = 1 + rng.uniform(-0.002, 0.002)
            out += amp * np.sin(2 * np.pi * f * k * det * t + rng.uniform(0, 6.28))
    out *= 1 + 0.08 * np.sin(2 * np.pi * 0.23 * t)
    return out * env(n, 2.2, 2.8) / max(1, len(freqs))


def bell(f, dur):
    n = int(dur * SR)
    t = np.arange(n) / SR
    s = np.sin(2 * np.pi * f * t) + 0.25 * np.sin(2 * np.pi * f * 2.01 * t) * np.exp(-t * 3)
    return s * np.exp(-t * 1.6) * np.minimum(1, t * 200)


def main():
    out, key, secs, seed = sys.argv[1], int(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4])
    rng = np.random.default_rng(seed)
    # I - vi - IV - V(sus) in the key, as MIDI offsets from the key note
    chords = [[0, 4, 7, 11, 14], [-3, 0, 4, 7, 11], [-7, -3, 0, 4, 9], [-5, -1, 2, 7, 9]]
    if seed % 2:
        chords = [[0, 4, 7, 14], [-5, -1, 2, 9], [-3, 0, 4, 11], [-7, -3, 0, 7]]
    step = 6.0
    n = int((secs + 4) * SR)
    L = np.zeros(n); R = np.zeros(n)
    t0 = 0.0
    k = 0
    scale = [0, 2, 4, 7, 9, 12, 14, 16, 19]
    while t0 < secs:
        ch = chords[k % len(chords)]
        p = pad([note_hz(key + 48 + c) for c in ch], step + 3, rng)
        bass = pad([note_hz(key + 36 + ch[0])], step + 3, rng) * 0.9
        i = int(t0 * SR)
        seg = p * 0.5 + bass * 0.35
        L[i:i + len(seg)] += seg[: max(0, n - i)] * 0.95
        R[i:i + len(seg)] += seg[: max(0, n - i)] * 1.0
        # a few quiet bell notes over the chord
        for b in range(4):
            if rng.random() < 0.7:
                tb = t0 + 0.4 + b * 1.45 + rng.uniform(-0.1, 0.1)
                m = key + 72 + scale[rng.integers(0, len(scale))]
                s = bell(note_hz(m), 3.5) * 0.16
                j = int(tb * SR)
                pan = rng.uniform(0.3, 0.7)
                if j + len(s) < n:
                    L[j:j + len(s)] += s * (1 - pan) * 2
                    R[j:j + len(s)] += s * pan * 2
        t0 += step
        k += 1
    # a gentle room: convolution with a soft decaying noise tail
    ir_len = int(2.8 * SR)
    tt = np.arange(ir_len) / SR
    for ch, sd in ((L, 1), (R, 2)):
        ir = np.random.default_rng(seed * 10 + sd).standard_normal(ir_len) * np.exp(-tt * 2.4) * 0.018
        ir[0] = 1.0
        m = 1 << int(np.ceil(np.log2(len(ch) + ir_len)))
        wet = np.fft.irfft(np.fft.rfft(ch, m) * np.fft.rfft(ir, m), m)[: len(ch)]
        ch[:] = wet
    st = np.stack([L, R], 1)[: int(secs * SR)]
    fade = int(4 * SR)
    st[:fade] *= np.linspace(0, 1, fade)[:, None]
    st[-fade:] *= np.linspace(1, 0, fade)[:, None]
    st /= np.max(np.abs(st)) / 0.7
    pcm = (st * 32767).astype("<i2").tobytes()
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "s16le", "-ar", str(SR), "-ac", "2", "-i", "-",
                    "-c:a", "libmp3lame", "-b:a", "160k", out], input=pcm, check=True)


if __name__ == "__main__":
    main()
