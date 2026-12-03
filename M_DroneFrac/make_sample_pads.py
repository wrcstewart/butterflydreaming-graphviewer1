#!/usr/bin/env python3
"""Build the drone pads that come from CC0 Freesound samples.

SOURCE: freesound.org/s/625157/ — "VOX Pad chord Dmin7" by voxlab,
**Creative Commons 0** (verified on the sound's page, not assumed). A synth pad
made by processing a male vocal recording through Steinberg HALion's grain
engine, Acustica Ultramarine and MTurboEQ; itself an edit of a vocal recording
by PerMagnusLindborg. 11.63 s, 96 kHz, 24-bit stereo.

WHY NOT JUST CUT AND LOOP. The file is a pad with a long swell and a long
decay: it rises from -38 dB to about -11 dB at 3.75 s and falls away to -43 dB.
Measured, the flattest 2 s window sits at 2.90 s with 4.4 dB of spread. Loop a
segment with a slow tilt in it and the tilt becomes a pulse — you hear the loop
as a breathing, which is worse than the click it replaced.

So the slow envelope is DIVIDED OUT before looping. The gain curve is smoothed
over 0.5 s, long enough to remove the swell and far too slow to touch the
texture, which is the thing worth keeping — this is a vocal chord and its fine
movement is why it sounds alive where four detuned organ notes do not.

Unlike the organ pads this source is ALREADY A CHORD (D minor 7), so no pitches
are stacked on top: the extra voices are detuned copies of the same material,
there to beat against each other and to stagger the loop seams.
"""
import math, os, struct, subprocess, sys, wave

HERE = os.path.dirname(os.path.abspath(__file__))
SRCDIR = os.path.join(HERE, 'sources')
TMP  = os.environ.get('TMPDIR', '/tmp')

END_FADE = 0.005      # both ends to zero — a step at the wrap is then impossible
LENGTH   = 36         # seconds of finished pad

# Each entry is one bundled pad. `win` is (start, length) in seconds of the
# section to take; `smooth` is the moving-RMS window used to divide out slow
# level drift; `transpose` and `voices` are cents; `target` is the per-VOICE RMS
# in dB, which the voice count then sums above (three voices ~ +5 dB).
PADS = [
    dict(
        out='vox_pad_Dmin7',
        src='625157__voxlab__vox-pad-chord-dmin7.wav',
        win=(2.75, 2.50),      # the loud central section of a long swell
        smooth=0.50,           # short, because the swell is steep
        transpose=-1200,
        voices=[0, 6, -6],
        target=-28.4,
    ),
    dict(
        out='j8_pad_Amin9',
        src='624728__voxlab__j8-jupiter-8-citylights-pd-amin9-chord.wav',
        # A LONG window, because this source needs no hunting: measured across
        # its whole 20.25 s it sits between -11.9 and -14.2 dB, a 2.3 dB range
        # with no swell and no decay. Sixteen seconds transposed down an octave
        # becomes a 32 s loop inside a 36 s pad — so it barely repeats at all,
        # which is the best answer to loop seams there is.
        win=(1.00, 16.00),
        # Long smoothing: there is almost no drift to remove, and a short window
        # here would flatten the pad's own slow movement, which is its character.
        smooth=2.00,
        # TWO octaves. At -1200 this patch still measured only 0.1% of its
        # energy below C2 with a centroid of 394 Hz — brighter than the vocal
        # pad, because an Amin9 voicing from three Jupiter-8 layers sits high.
        # -2400 brings it into the organ pads' register. It also slows the
        # patch's own chorus movement fourfold, which suits a drone, and
        # stretches the 16 s window to a 64 s loop — longer than the finished
        # pad, so the voices never wrap and there is no seam at all.
        transpose=-2400,
        voices=[0, 6, -6],
        # Quieter than the organ pads on purpose. This patch swings 11 dB
        # (its own chorus movement, slowed fourfold by the transposition), so
        # its peaks sit far above its average — matching the organ's LOUDNESS
        # would leave it peaking at -3.7 dB with nothing spare for grains to
        # sum into. Headroom is matched in preference to loudness throughout.
        target=-29.0,
    ),
    dict(
        out='aura_pad_Amin',
        src='697998__deleted_user_15018884__atm-aura-amin-135bpm.wav',
        # A SHORT WINDOW ON PURPOSE — see the note on loop length below. Taken
        # from 13-17 s, the fullest and flattest part of a long slow swell
        # (the file rises from -51 dB and falls back to -32 dB over 28 s).
        # "135BPM" in the filename is only a tempo label: checked for
        # transients and there are none, 0 of 1422 windows above 3x the median,
        # so it is a texture and not a rhythm.
        # TWO s and TWO octaves, chosen together. At -1200 this source still
        # measured only 2.9% of its energy below C2 (centroid 398 Hz), so it
        # needs -2400 like the J8. But transposing DOWN lengthens the loop
        # fourfold, and a 4 s window would have become a 16 s loop — long
        # enough to lose the repetition that makes a pad interesting. Halving
        # the window to 2 s gives an 8 s loop at the lower pitch: low AND
        # recognisable, which is the combination the two previous pads each got
        # only half of. 13.5-15.5 s is the flattest stretch of the swell.
        win=(13.50, 2.00),
        smooth=1.00,
        transpose=-2400,
        voices=[0, 6, -6],
        target=-28.0,
    ),
    dict(
        out='gtr_pad_Cmaj7',
        src='870087__laps-catalog__sustained-g-c-maj-7-gtr-chord.wav',
        # Freesound 870087, "Sustained G-C maj 7 gtr chord" by LAPS-Catalog,
        # CC0. A guitar chord held with a FREEZE PEDAL, which is why it has no
        # pick attack: 0 of 458 windows above 3x the median, and flat to 2.8 dB
        # across all 9.17 s. The best-behaved source in the set.
        #
        # Float32 at 48 kHz — the file that forced read_any() to stop parsing
        # WAV by hand.
        #
        # Short window and two octaves, chosen together as for the aura pad:
        # low AND recognisable. 2.85 s in is the flattest stretch.
        win=(2.85, 2.00),
        smooth=1.00,
        # -2400 like the J8 and aura pads. At -1200 it measured 18.9% below C2
        # but a centroid of 326 Hz, against 205-211 for the other two — a
        # guitar chord carries a lot of upper harmonic, so the energy sits
        # higher than the percentage below C2 suggests. The 2 s window becomes
        # an 8 s loop, which is the same recurrence rate as the aura pad.
        transpose=-2400,
        voices=[0, 6, -6],
        target=-28.5,
    ),
    dict(
        out='alchemy_gtr_Cmaj7',
        src='alchemy_gtr_Cmaj7.wav',
        # DERIVED WORK: the author imported Freesound 870087 (CC0) into Logic's
        # Alchemy on its SPECTRAL engine and bounced 78 s of one held note.
        # 24-bit/48k, unnormalised, flat to 2.5 dB across the whole file, 0 of
        # 3899 windows transient. See SOURCES.md for the licence reasoning.
        #
        # NO TRANSPOSITION, unlike every other Freesound pad here. Alchemy's
        # spectral resynthesis ALREADY dropped the centroid from the original's
        # 553 Hz to 204 Hz — a factor of 2.7, which is more than the two octaves
        # the other pads needed. Transposing again would put it near 51 Hz,
        # below the useful range. Measured, not assumed.
        win=(20.00, 2.50),
        smooth=1.00,
        transpose=0,
        voices=[0, 6, -6],
        target=-25.0,
    ),
    dict(
        out='gtr_ens_Cmaj7',
        src='gtr_ens_verb.wav',
        # DERIVED WORK: Freesound 870087 (CC0) looped on a Logic audio track
        # through **Ensemble** (LFO1 1.5 Hz, 3 voices) and **ChromaVerb**, both
        # ALGORITHMIC — no convolution, no sampled content, so the CC0 holds.
        # 58 s bounced, 24-bit/48k, unnormalised, 0 of 2899 windows transient.
        #
        # The Ensemble did its job: spectral flux inside a 2 s window went from
        # 0.136 in the raw file to 0.291. The companion `gtr_pad_Cmaj7` is the
        # same source untreated, so the two are a controlled comparison of what
        # the processing adds.
        #
        # -1200, ONE octave. It was built at -2400 like its untreated twin,
        # since the treatment barely moved the register (centroid 553 -> 530 Hz)
        # — but at two octaves it came out too low by ear, 55.4% of its energy
        # at or below C2 and a centroid of 162 Hz, the deepest of the set.
        # One octave is the correction. The untreated twin keeps -2400, so the
        # two remain a comparison of treatment at different registers rather
        # than duplicates.
        win=(19.00, 2.50),
        smooth=1.00,
        transpose=-1200,
        voices=[0, 6, -6],
        target=-28.0,
    ),
    dict(
        out='paulx_drone',
        src='paulx_stretch.wav',
        # DERIVED WORK via **PaulXStretch** — free, standalone, and pure
        # processing: extreme time-stretching with spectral smear, contributing
        # no audio of its own, so whatever CC0 goes in comes out CC0.
        # 27.1 s, 24-bit/48k, unnormalised, 0 of 1355 windows transient.
        #
        # THE MOST MOVEMENT OF ANY TREATMENT TRIED. Spectral flux inside a 2 s
        # window: raw 0.136, Ensemble+ChromaVerb 0.291, Alchemy 0.407,
        # PaulXStretch **0.430** — against the vox pad's 0.449, which is the
        # author's own benchmark for "interesting". Smearing a sound across
        # time is apparently a better way to make granular material than
        # modulating it.
        #
        # NO TRANSPOSITION. Built at -1200 and rejected as "an octave at least
        # too low", which is the THIRD time a downward shift has had to be
        # undone — gtr_ens went -2400 to -1200, this one -1200 to 0, and the
        # Alchemy pad needed none from the start.
        #
        # The pattern is now clear enough to state: **smeared and resynthesised
        # material wants LESS transposition than raw material, often none.**
        # Reverb tails, spectral smear and time-stretching all fill the low and
        # mid range on their own, so the pad is already dark before anything is
        # shifted; shifting then buries it. The organ pads' two-octave drop is
        # not a precedent for a processed source.
        #
        # Start a processed source at 0 and move DOWN only if the author asks.
        win=(2.95, 2.50),
        smooth=1.00,
        transpose=0,
        voices=[0, 6, -6],
        target=-28.0,
    ),
    dict(
        out='plugdata_drone',
        src='plugdata_drone_7692.wav',
        # MADE BY THE AUTHOR WITH CLAUDE IN PLUGDATA (2026-12-02), delivered as
        # drone-take-7692.wav: 60.0 s, 24-bit/44.1k stereo, unnormalised
        # (RMS -34.5 dB, peak -21.5). CC0 — the author's own work, no upstream.
        #
        # Measured before choosing anything:
        #  - 0 of 1199 windows transient; 1 s RMS wanders -33.7 to -40.9 dB with
        #    no swell or decay, so any window will do and none needs hunting
        #  - centroid 151 Hz, 11.3% below C2 — already in register, so NO
        #    transposition (the rule above: start a processed source at 0)
        #  - spectral flux 0.407 in a 2 s window, in the Alchemy/PaulXStretch
        #    range; side/mid -0.5 dB, i.e. the channels are nearly independent,
        #    the widest source in the set
        # 2.5 s window (13.75 s in, the flattest at that length, 3.9 dB spread)
        # for the recognisable-loop reason in the note below.
        win=(13.75, 2.50),
        smooth=1.00,
        transpose=0,
        voices=[0, 6, -6],
        target=-28.0,
    ),
    dict(
        out='plugdata_drone_raw',
        src='plugdata_drone_7692.wav',
        # THE SAME TAKE WITH AS LITTLE PROCESSING AS POSSIBLE (2026-12-02), at the
        # author's request: the plugdata patch ALREADY detunes three saw waves, so
        # the builder's three detuned voices duplicate work the source has done.
        # "I'm curious to know how it plays with just granulation."
        #
        # Everything optional is off:
        #  - voices=[0]: one copy, no added detuning (beating on top of beating)
        #  - smooth=0: no flattening — the source wanders only ~7 dB over 60 s
        #    with no swell, and its slow movement is left as it is
        #  - transpose 0
        #  - a 36 s window, the pad's full length, so nothing repeats inside it;
        #    the only loop is the module's own wrap at 36 s
        # What remains: one gain to bring it to the set's level, and the 5 ms
        # fades at both ends. Compare against `plugdata_drone` (2.5 s loop x 3
        # voices) to hear what the builder's processing adds.
        win=(12.00, 36.00),
        smooth=0,
        transpose=0,
        voices=[0],
        # -23.3 measured, not derived: at -20 the finished pad came out at
        # -16.4 dB RMS with a -3.4 dB peak, too hot for grain summing. Lowered
        # by the 3.3 dB that matches plugdata_drone (-19.7 RMS).
        target=-23.3,
    ),
    dict(
        out='synth_pad_A2',
        src='synth_r110_20s_p9_1-2-3-4-5-6-8-2p41-5p13.wav',
        # SYNTHESISED by ../make_synth_pad.js — no upstream, no licence to
        # establish, CC0 by construction. See that file for the design.
        #
        # A LONG window and NO flattening, both unlike every sampled pad:
        #  - the source loops seamlessly by construction (every frequency is a
        #    multiple of 1/duration), so a long window costs nothing and there
        #    is no seam to avoid
        #  - smooth=0 because this source's MOVEMENT is slow level drift, with
        #    periods of 2.7 to 14 s. Flattening would divide out exactly what
        #    makes it alive.
        #
        # transpose 0: root 110 Hz (A2) and a measured centroid of 273 Hz, so
        # it is already in the register the author has been asking for.
        win=(0.00, 20.00),
        smooth=0,
        transpose=0,
        voices=[0],
        # ONE voice, not three: the source already contains 20 detuned
        # oscillators, so adding more detuned copies of the whole thing would
        # be beating on top of beating.
        #
        # -22.0 measured, not derived. At -19 the finished pad came out at
        # -15.4 dB RMS with a -3.3 dB peak — too hot for grain summing — so the
        # figure was solved from the result like every other gain here.
        target=-22.0,
    ),
]

# ── ON LOOP LENGTH, WHICH TURNS OUT TO BE A MUSICAL CHOICE ─────────────────
# The author noticed that the vox pad, cut from a 2.5 s window, was "more
# interesting musically" than the J8 pad cut from 16 s — which is the opposite
# of what the measurements predicted, the J8 being by far the steadier source.
#
# The reason is repetition. A 2.5 s window transposed down an octave gives a 5 s
# loop, so in a 36 s pad you hear the same phrase seven times, and each time the
# three detuned voices stand in a slightly different relation to one another —
# theme and variation, which the ear follows. The J8's 16 s window transposed
# two octaves gives a 64 s loop: longer than the pad itself, so it is heard once
# and never recurs. Nothing to recognise, so nothing develops. Formless drift.
#
# So the seam-free long loop, which cost three rounds to arrive at, is
# musically the WEAKER option. Steadiness is a suitability measure, not an
# interest measure, and `win` is the knob that trades one for the other:
# roughly 2-5 s to be recognisable, longer to be ambient and shapeless.

def read_any(path):
    """Decode ANY audio file ffmpeg can read into float channel lists.

    This parsed 24-bit integer WAV by hand until the first Float32 file
    arrived (Freesound 870087). Python's own `wave` module cannot read format
    3 either — nor WAVE_FORMAT_EXTENSIBLE (0xFFFE), which is what ffmpeg emits
    for any depth above 16 bits, so converting to a 24-bit WAV first does not
    help.

    So: decode to RAW 32-bit PCM on a pipe and skip headers entirely. ffprobe
    supplies the rate and channel count. FLAC, AIFF, float, 16-bit, mp3 and
    anything else ffmpeg handles now work without a parser each.
    """
    probe = subprocess.run(
        ['ffprobe', '-v', 'error', '-select_streams', 'a:0',
         '-show_entries', 'stream=sample_rate,channels',
         '-of', 'default=nw=1:nk=1', path],
        capture_output=True, text=True, check=True).stdout.split()
    sr, ch = int(probe[0]), int(probe[1])
    raw = subprocess.run(
        ['ffmpeg', '-loglevel', 'error', '-i', path,
         '-f', 's32le', '-acodec', 'pcm_s32le', '-'],
        capture_output=True, check=True).stdout
    n = len(raw) // (4 * ch)
    vals = struct.unpack('<%di' % (n * ch), raw[:n * ch * 4])
    FULL = 2147483648.0
    return [[vals[i * ch + c] / FULL for i in range(n)] for c in range(ch)], sr


def _flatten(seg, N, sr, smooth):
    """Divide out level variation slower than `smooth` seconds."""
    half = max(1, int(smooth * sr / 2))
    mono = [sum(ch[i] for ch in seg) / len(seg) for i in range(N)]
    ps = [0.0] * (N + 1)
    for i, x in enumerate(mono):
        ps[i+1] = ps[i] + x * x
    env = []
    for i in range(N):
        lo, hi = max(0, i - half), min(N, i + half)
        env.append(math.sqrt((ps[hi] - ps[lo]) / (hi - lo)) or 1e-9)
    mean_env = sum(env) / N
    for ch in seg:
        for i in range(N):
            ch[i] *= mean_env / env[i]
    return seg


def build(cfg, outdir=None):
    outdir = outdir or SRCDIR
    src = cfg.get('src_path') or os.path.join(SRCDIR, cfg['src'])
    if not os.path.exists(src):
        print('  SKIP %s — source not found' % cfg['out']); return
    chans, sr = read_any(src)
    a = int(cfg['win'][0] * sr)
    b = a + int(cfg['win'][1] * sr)
    seg = [c[a:b] for c in chans]
    N = len(seg[0])

    # ── divide out slow level drift ─────────────────────────────────────
    # A centred moving RMS, so the correction does not lag what it corrects.
    # Prefix sums make it O(N) rather than O(N * window).
    #
    # smooth=0 SKIPS IT, and that matters for more than tidiness. This step
    # removes any level variation SLOWER than its window — which is right for a
    # recording with a swell to flatten, and destructive for a source whose
    # movement IS slow level variation. The synthesised pad drifts with periods
    # of 2.7 to 14 s by design; at smooth=1.0 every one of them would be
    # divided straight out, leaving the static sine stack the drift exists to
    # avoid. A generated source is already level-controlled by construction and
    # needs no flattening at all.
    if cfg['smooth'] <= 0:
        pass
    else:
        seg = _flatten(seg, N, sr, cfg['smooth'])

    # ── level, then fades to zero at both ends ──────────────────────────
    rms = math.sqrt(sum(x * x for ch in seg for x in ch) / (N * len(seg)))
    gain = (10 ** (cfg['target'] / 20)) / rms
    nf = int(END_FADE * sr)
    for ch in seg:
        for i in range(N):
            g = gain
            if i < nf:
                g *= math.sin(math.pi / 2 * i / nf)
            elif i > N - nf:
                g *= math.sin(math.pi / 2 * (N - i) / nf)
            ch[i] = max(-1.0, min(1.0, ch[i] * g))

    loop = os.path.join(TMP, '%s_loop.wav' % cfg['out'])
    w = wave.open(loop, 'wb')
    w.setnchannels(len(seg)); w.setsampwidth(2); w.setframerate(sr)
    w.writeframes(b''.join(struct.pack('<%dh' % len(seg),
                  *[int(ch[i] * 32767) for ch in seg]) for i in range(N)))
    w.close()

    args, mix = [], ''
    for k, cents in enumerate(cfg['voices']):
        ratio = 2 ** ((cents + cfg['transpose']) / 1200.0)
        v = os.path.join(TMP, '%s_v%d.wav' % (cfg['out'], k))
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', loop,
                        '-af', 'asetrate=%d*%.9f,aresample=44100' % (sr, ratio),
                        '-c:a', 'pcm_s16le', v], check=True)
        args += ['-stream_loop', '-1', '-t', str(LENGTH), '-i', v]
        mix += '[%d:a]' % k
    wavout = os.path.join(TMP, '%s.wav' % cfg['out'])
    n = len(cfg['voices'])
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y'] + args +
                   ['-filter_complex',
                    '%samix=inputs=%d:normalize=0[m];[m]alimiter=limit=0.63[o]' % (mix, n),
                    '-map', '[o]', '-c:a', 'pcm_s16le', wavout], check=True)
    out = os.path.join(outdir, '%s.mp3' % cfg['out'])
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', wavout,
                    '-codec:a', 'libmp3lame', '-b:a', '128k', out], check=True)
    print('  %-18s loop %5.2f s x %d voices  ->  %d KB' % (
        cfg['out'] + '.mp3', N / sr * 2 ** (-cfg['transpose'] / 1200.0) if False else N / sr,
        n, os.path.getsize(out) // 1024))
    return out


# ── ONE TAKE FROM THE COMMAND LINE (2026-12-03, the drone workbench) ─────
#
#   python3 make_sample_pads.py --wav take.wav --name pd_12345 [--variant both]
#
# Builds one take without editing PADS by hand. Three things the hand-written
# entries above did by eye are done here by measurement:
#
#  - THE WINDOW: the flattest stretch of the take at the variant's length,
#    found on a 50 ms RMS envelope (as `win` was chosen by hand, 2026-12-02).
#  - THE LEVEL: built, measured, corrected and rebuilt until the finished pad's
#    RMS is TARGET_RMS. Every `target` above was "measured, not derived" — the
#    figure that goes in never equals the figure that comes out (the voice sum,
#    the limiter, the codec) — so the loop does that solving instead of a person.
#  - THE RECORD: the settings actually used go into pads_auto.json, which
#    `main()` builds after PADS, so a plain `python3 make_sample_pads.py` still
#    rebuilds every pad, the workbench ones included (given their masters).
#
# Variants — the two built for take 7692 on 2026-12-02:
#   x3   2.5 s loop, three voices at 0/+6/-6 cents, slow level divided out
#   raw  36 s, one voice, no flattening: the take with granulation alone
# Neither transposes: synthesised material has wanted none (see paulx_drone).
#
# With no arguments the script behaves exactly as before.

import json
AUTO_JSON  = os.path.join(HERE, 'pads_auto.json')
TARGET_RMS = -19.7     # dB, the level of paulx_drone and both plugdata pads
VARIANTS = {
    'x3':  dict(length=2.50,   smooth=1.00, voices=[0, 6, -6], suffix='',     target=-28.0),
    'raw': dict(length=LENGTH, smooth=0,    voices=[0],        suffix='_raw', target=-23.3),
}


def envelope_db(chans, sr, hop=0.05):
    """50 ms RMS envelope of the channel average, in dB."""
    w = int(hop * sr); n = len(chans[0]) // w; out = []
    for k in range(n):
        acc = 0.0
        for i in range(k * w, (k + 1) * w):
            x = sum(c[i] for c in chans) / len(chans)
            acc += x * x
        out.append(10 * math.log10(acc / w + 1e-20))
    return out, hop


def flattest_window(env, hop, length, margin=1.0):
    """Start time of the `length`-second window with the smallest max-min
    spread of the envelope, keeping `margin` s clear of both ends (where the
    take may still be settling or cut). Returns (start, spread_db)."""
    span = int(round(length / hop)); lo = int(round(margin / hop))
    hi = len(env) - lo - span
    if hi < lo:
        raise SystemExit('take too short for a %.1f s window' % length)
    best = None
    for a in range(lo, hi + 1, max(1, int(0.25 / hop))):
        seg = env[a:a + span]; d = max(seg) - min(seg)
        if best is None or d < best[1]:
            best = (a * hop, d)
    return best


def measure_rms(path):
    chans, sr = read_any(path)
    n = len(chans[0]) * len(chans)
    rms = math.sqrt(sum(x * x for c in chans for x in c) / n)
    peak = max(abs(x) for c in chans for x in c)
    return 20 * math.log10(rms + 1e-12), 20 * math.log10(peak + 1e-12)


def build_take(wav, name, variants, outdir=None, record=True, note=''):
    chans, sr = read_any(wav)
    env, hop = envelope_db(chans, sr)
    del chans
    results = []
    for v in variants:
        spec = VARIANTS[v]
        start, spread = flattest_window(env, hop, spec['length'])
        cfg = dict(out=name + spec['suffix'], src=os.path.basename(wav),
                   src_path=os.path.abspath(wav),
                   win=(round(start, 2), spec['length']), smooth=spec['smooth'],
                   transpose=0, voices=spec['voices'], target=spec['target'])
        for attempt in range(4):
            out = build(cfg, outdir)
            rms, peak = measure_rms(out)
            err = TARGET_RMS - rms
            if abs(err) <= 0.3:
                break
            cfg['target'] = round(cfg['target'] + err, 2)
        print('  %-22s window %.2f s at %.2f s (spread %.1f dB)  RMS %.1f  peak %.1f  target %.2f'
              % (cfg['out'], spec['length'], start, spread, rms, peak, cfg['target']))
        cfg.pop('src_path')
        cfg.update(variant=v, measured=dict(rms=round(rms, 1), peak=round(peak, 1),
                                            window_spread_db=round(spread, 1)))
        if note:
            cfg['note'] = note
        results.append(dict(cfg, mp3=out))
        if record:
            entries = json.load(open(AUTO_JSON)) if os.path.exists(AUTO_JSON) else []
            entries = [e for e in entries if e['out'] != cfg['out']] + [cfg]
            json.dump(entries, open(AUTO_JSON, 'w'), indent=2)
            open(AUTO_JSON, 'a').write('\n')
    return results


def main():
    import argparse
    ap = argparse.ArgumentParser(description='Build the drone pads (all, or one take).')
    ap.add_argument('--wav', help='build ONE take from this WAV instead of every pad')
    ap.add_argument('--name', help='pad name for --wav, e.g. pd_12345')
    ap.add_argument('--variant', choices=['x3', 'raw', 'both'], default='both')
    ap.add_argument('--out-dir', help='write the mp3s here instead of sources/ (and do not record them)')
    ap.add_argument('--note', default='', help='free text stored with the take')
    a = ap.parse_args()
    if a.wav:
        if not a.name:
            ap.error('--wav needs --name')
        vs = ['x3', 'raw'] if a.variant == 'both' else [a.variant]
        build_take(a.wav, a.name, vs, a.out_dir, record=not a.out_dir, note=a.note)
        return
    for cfg in PADS:
        build(cfg)
    if os.path.exists(AUTO_JSON):
        for cfg in json.load(open(AUTO_JSON)):
            build(cfg)


if __name__ == '__main__':
    main()
