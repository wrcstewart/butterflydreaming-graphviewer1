---
title: "Drone workbench: handover for Claude Code on William's Mac"
date: "3 December 2026"
---

## 0. How to use this document

This is a briefing for Claude Code (CC) running on William's Mac. It records what has been built so far in the "Logic Pro" project, what the aim is, and the workflow CC should build and then run. Read it in full before starting, then do the "First tasks for CC" in section 7. The patch files mentioned are in the project files folder; copy them into a working folder on the Mac (suggested: `~/DroneWorkbench/`).

## 1. The aim

Produce a synthesiser that generates **interesting drone material**, with an option to **steady its volume**, so that recordings can be shipped into William's fractal drone player, **BD** ("butterfly dreaming", the JavaScript app `M_DroneFrac`). BD granulates a steady looped drone file and plays fractal-derived notes of varying pitch and length from it, so the source must be roughly constant in level over the whole file. Granular playback takes each grain's loudness and tone from the point in the file it was read from, so swells in the source turn into uneven notes [1], and any regular slow change becomes an audible "breathing" once the file loops [2].

A second aim is to **remove Logic Pro from the chain** and run the synth in the **plugdata standalone** app, with the Akai MPK mini IV as the MIDI controller, so the whole loop (play, record, process, ship, test in BD) is short and repeatable.

## 2. What has been done so far

### 2.1 The pad synth (vanilla Pure Data, run in plugdata)

All versions are single self-contained `.pd` files that use only vanilla Pd objects (no ELSE or cyclone), so they run in plugdata and in plain Pd [3][4].

| File | What it adds |
|---|---|
| `simple-synth.pd` | First test: mono synth (notein, mtof, osc~, velocity envelope). |
| `lush-pad.pd` | 5-voice pad: `poly 5 1` voice allocation, three detuned saws plus a sub oscillator per voice, `vcf~` low-pass, slow envelopes, shared filter LFO, chorus, 4-line FDN reverb, on-screen sliders. |
| `lush-pad-sustain.pd` | Sustain pedal (CC 64) holds notes. |
| `lush-pad-v3.pd` | Live detune and resonance sliders, band-pass toggle. |
| `lush-pad-v4.pd` | Filter LFO in octaves (fixes slow note starts at high LFO depth). |
| `lush-pad-v5.pd` | Akai knob control K1 to K8; on-screen slider order matches the knob order. |
| `lush-pad-v6.pd` | Knob CC numbers changed to 24 to 31 (William's real MPK settings). Confirmed working. |
| `lush-pad-v7.pd` | **Drone mode** and **WAV recorder** (details in 2.3). Loads in Pd 0.54 with one harmless comment-text warning; not yet played in plugdata. |
| `lush-pad-v8.pd` | v7 with a **one-button delayed recorder** for this workbench (section 5). Tested in headless Pd 0.54 (section 5.3). |

Other patches in the project: `N-IRIS-synth.pd` / `N-IRIS-synth-V2.pd` (a filter synth feeding the third-party N-IRIS spectral disperser; it must sit in the N-IRIS folder for its images). These are not part of the drone workbench.

### 2.2 Akai MPK mini IV mapping

Knobs K1 to K8 send CC 24 to 31 when a **User preset** is loaded on the controller; the DAW and Plugin modes do not send plain knob CCs [5, pp. 6-7, 20]. In the pad, the CC numbers live in one message box (`; knobccs 24 25 26 27 28 29 30 31`) and a "last CC" number box shows any incoming CC, so a changed mapping can be checked by turning a knob. Knob order equals on-screen slider order:

K1 volume, K2 attack, K3 release, K4 cutoff, K5 LFO depth, K6 LFO rate, K7 detune, K8 resonance. Reverb size, reverb mix and the band-pass toggle have no knob.

### 2.3 Drone mode and recorder (v7)

Drone mode was designed from the drone-mode plan [2]:

1. **Hold:** notes latch while the DRONE_MODE toggle is on (reuses the sustain logic).
2. **Fixed velocity 100**, so all notes are equally loud.
3. **Slow random drift instead of the sine filter LFO** (noise, sample-and-hold, low-pass smoothing), plus per-voice random pitch drift of about plus or minus 5 cents. Random drift never forms a regular cycle, so it does not "breathe" when the file loops.
4. **Drone-safe caps:** LFO depth capped at 0.3 octave and resonance at Q 1.5 while drone mode is on.
5. **Recorder:** `writesf~ 2` on the final stereo output writes a numbered 24-bit stereo WAV next to the patch [3]. An RMS meter (`env~`) shows the level in dB (100 = full scale) so a steady take can be checked by eye.

### 2.4 Reports already in the project

- *BioTek techniques for our pad* [6]: what makes the BioTek 3 instrument sound lush (stacked detuned layers, heavy random modulation, macro morphing, stereo effects busses) and a ranked list of next additions for our pad.
- *Drone mode plan* [2]: how the pad should feed BD; the basis of v7.
- *Lush ambient Pd patches* (PDF): earlier survey of ambient Pd techniques.

## 3. The drone player (BD) facts CC must respect

From William's description of his code (CC should confirm each point by reading the repository):

- BD is a JavaScript app, `M_DroneFrac`, using Tone.js `GrainPlayer` with `loop: true` [7].
- Drones are **stereo MP3, 128 kbit/s, 44.1 kHz, 36.05 s loops** in `M_DroneFrac/sources/`, listed in `sources/manifest.json`, with provenance in `sources/SOURCES.md`.
- William's `make_sample_pads.py` builds them from longer WAVs: cuts the steadiest section, transposes, stacks 2 to 3 detuned copies, divides out slow level changes over 0.5 to 2 s windows, sets the level to about -28/-29 dB average with headroom, adds 5 ms end fades and encodes the MP3 with ffmpeg [8]. A new drone is currently added as an entry in the `PADS` list inside that script.

Consequences for the synth: it only has to supply a **long (60 to 90 s), steady stereo WAV at 44.1 kHz**. The script's levelling removes slow *loudness* changes but not slow *tone* changes, so the synth must avoid regular slow modulation; and loudness changes faster than about 0.5 s survive the levelling, so no tremolo or arpeggios in drone material [2].

## 4. The current setup and the target setup

**Current:** Logic Pro on the Mac, with plugdata loaded as an AU instrument on a track named "Aura" (BioTek 3 also loaded in Logic). The MPK mini IV plays into Logic. Two cautions learned the hard way: Logic stores plugdata's open patch inside the Logic project, so re-selecting plugdata in the slot reloads the old patch (change patches inside plugdata instead); and Cmd-W closes whichever window is in front.

**Target:** the **plugdata standalone** app, no Logic:

1. In plugdata's standalone, open Settings (Cmd-,), **Audio**: choose the output device and set the sample rate to **44100 Hz** [9]. `writesf~` records at the engine's sample rate [3], and BD wants 44.1 kHz, so this avoids a resampling step.
2. Settings, **MIDI**: tick the MPK mini IV input port (MIDI settings are stored separately for the standalone and the plugin) [9]. Load a User preset on the MPK so the knobs send CC 24 to 31 [5].
3. Open `lush-pad-v8.pd` with File > Open from the working folder. Make sure DSP is on (the power button in the status bar) [9].

Recordings land next to the patch, so the patch's folder is the folder CC watches.

## 5. lush-pad-v8.pd: the one-button recorder

### 5.1 What William sees

- **RECORD** button (replaces v7's "record 60 s / record 90 s"), **stop** button.
- Two number boxes: **settle_s** (default 10) and **take_s** (default 75; allowed 10 to 600).
- A status line (`idle`, `settling`, `recording`, `done_-_ready_to_ship`, `cancelled`), a **secs_left** countdown, the file name, and the existing level meter.

### 5.2 What it does

1. RECORD (ignored if already busy) shows `settling` and counts down `settle_s` seconds, letting the attack and reverb tail build up.
2. It then opens `drone-take-NNNNN.wav` (24-bit stereo) next to the patch, records `take_s` seconds, and stops.
3. On finishing it writes a marker file **`drone-take-NNNNN.done`** (contents: `drone-take-NNNNN.wav done;`) using `[text define]` [3]. **This marker is CC's signal that the take is complete.**
4. STOP during settling cancels (no file). STOP during recording ends the take early and still writes the `.done` marker; CC should reject takes shorter than about 45 s.

The take number is the number of milliseconds since the patch was loaded (mod 90000) plus 10000. This replaced v7's `[random]`, which gives the same sequence every time Pd starts and so would overwrite earlier takes in a new session.

### 5.3 Testing done

In headless Pd 0.54 (`pd -nogui -nosound -batch`) with test harness patches: a full cycle (settle, record, `.done` written, WAV is 44.1 kHz 24-bit stereo of the exact take length), cancel during settling (no file), and early stop during recording (short WAV plus `.done`) all behaved as designed. Not yet tested: in the plugdata standalone itself, and with real notes from the MPK. Also fixed: an unescaped comma in a comment that made Pd print "canvas: no method for 'note-offs'" (present in v6 and v7 too; harmless).

## 6. The envisaged workflow

### 6.1 William's role

1. Start the plugdata standalone with `lush-pad-v8.pd` (and, once built, the CC watcher).
2. Switch DRONE_MODE on, play and hold the notes on the MPK, and shape the sound with knobs K1 to K8.
3. Press RECORD and keep hands off for settle plus take time (about 85 s by default). Watch the level meter stay steady.
4. Listen to the result in BD, and say what to keep, discard or change (sound design decisions stay with William).

### 6.2 Claude Code's role (to build, then run)

A small Python watcher/ship script, say `drone_ship.py`, run by CC or left running in a terminal:

1. **Watch** the patch folder for new `drone-take-*.done` files (polling every 2 s is enough; `watchdog` is optional). When one appears, wait until the matching WAV's size has been stable for about 2 s (writesf~ closes the file on a background thread [3]).
2. **Check** the WAV: stereo, 44.1 kHz (resample with ffmpeg if not), at least about 45 s long, not clipped (peak below about -0.5 dBFS), and level steady (for example the spread of 1 s RMS values in the middle of the take under about 3 dB). Report the numbers. Reject with a clear message otherwise.
3. **Archive** the raw take into, for example, `~/DroneWorkbench/takes/`, with a short JSON sidecar (date, note names if William types them, knob values if known).
4. **Preprocess** with William's existing `make_sample_pads.py`, not a re-implementation. Because a new drone is currently added via the `PADS` list in that script, CC should first read the script and then choose (with William's agreement) one of: (a) add a small command-line entry point to `make_sample_pads.py`, such as `python make_sample_pads.py --wav take.wav --name pd_drone_01`, that builds one pad; or (b) import its functions from `drone_ship.py`. Option (a) is the cleaner long-term choice.
5. **Ship into BD:** copy the 36.05 s MP3 into `M_DroneFrac/sources/`, add the entry to `sources/manifest.json` in exactly the existing format, and add a provenance line to `sources/SOURCES.md` (for example "lush-pad-v8, plugdata standalone, take 12345, 3 Dec 2026"). Make a backup of the manifest before writing it, and validate the JSON after writing.
6. **Tell William** the take passed and its new name in BD, then (optionally) open BD in the browser for listening. If `M_DroneFrac` is a git repository, CC should commit the new drone on a branch, so a bad drone can be removed with one revert.

"For the time being ship into BD" means every passing take goes straight in; once there are many takes, a keep/discard step before shipping is likely to be worth adding.

## 7. First tasks for Claude Code

1. Ask William where `M_DroneFrac` and `make_sample_pads.py` live on the Mac (and whether `M_DroneFrac` is on GitHub), then read `make_sample_pads.py`, `sources/manifest.json` and `sources/SOURCES.md`.
2. Confirm ffmpeg and the Python packages the script uses are installed.
3. Ask William to do one short test take in the plugdata standalone (settle 5 s, take 20 s) to confirm v8 records and writes the `.done` file there.
4. Build `drone_ship.py` and dry-run it on that test take (a `--dry-run` flag that does everything except writing into `M_DroneFrac`).
5. Then a real 75 s take, end to end, and William listens in BD.

## 8. Other important points

- **Open questions for William:** where `M_DroneFrac` lives and whether it is under git; the exact interface of `make_sample_pads.py` (and whether he is happy to add a command-line entry point); how new drones should be named in the manifest; the root pitch his script assumes when it transposes (the pad should record at or near that pitch, or the script should be told the played note).
- **Risks:** plugdata standalone behaviour has not been tried yet (DSP on/off at start, where relative file paths resolve, and the `[text define]` write); a v8 test take answers all three. If plugdata's audio is not at 44.1 kHz the WAV will be at another rate, so CC must check and resample. Takes under about 45 s may not give the script a steady 36.05 s section to cut.
- **Sound development next** (from the BioTek report [6]): per-note random offsets and pan; 5 to 7 saws per voice with stereo spread (voices are currently mono into the reverb); a modulated stereo delay before the reverb. Later: a granular or nature-sample layer and an XY macro on the MPK joystick. Each should be checked against the "steady, no regular breathing" rule in section 3.
- **Later project:** a standalone fractal music player that mirrors BD's fractal-drone module, so module changes can be tried quickly without the full BD app. The ship step should write drones in exactly BD's format so both players can share them.
- **Standing preferences:** William codes in JavaScript and Python, likes to be asked clarifying questions, and wants numbered references in reports. Give him Pd changes either as a full `.pd` file to open, or as patch text (`#X obj` / `#X connect` lines) to paste with Cmd-V into an open patch.

## References

[1] C. Roads, *Microsound*. Cambridge, MA: MIT Press, 2001.

[2] Project report, *Plan: drone mode for the lush pad, feeding the fractal drone player*, 2 Dec. 2026 (`reports/Drone-mode-plan.pdf`).

[3] M. Puckette, *Pure Data documentation and reference* (writesf~, env~, text define, timer). https://msp.ucsd.edu/Pd_documentation/

[4] plugdata team, *plugdata* (source code and releases; latest v0.9.3-2). https://github.com/plugdata-team/plugdata/releases/latest

[5] Akai Professional, *MPK mini IV User Guide*, v1.1. https://cdn.inmusicbrands.com/akai/mpk-mini-4/MPK%20mini%20IV%20-%20User%20Guide%20-%20v1.1.pdf

[6] Project report, *BioTek 3's sound-design techniques, and which to borrow for our Pd pad*, 2 Dec. 2026 (`reports/BioTek-techniques-for-our-pad.pdf`).

[7] Tone.js, *GrainPlayer* class documentation, v15.0.4. https://tonejs.github.io/docs/15.0.4/classes/GrainPlayer.html

[8] William (project owner), `make_sample_pads.py` and `M_DroneFrac/sources/SOURCES.md` (private code; described by the author, not yet read by Claude).

[9] plugdata team, *Presets and settings* and *Plugin vs standalone* guides. https://www.mintlify.com/plugdata-team/plugdata/guides/presets-and-settings ; https://www.mintlify.com/plugdata-team/plugdata/concepts/plugin-vs-standalone
