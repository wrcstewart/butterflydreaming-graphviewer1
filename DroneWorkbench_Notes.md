# Drone workbench — notes (2026-12-03)

The workflow that turns a sound played in plugdata into a pad in BD's drone
module (`M_DroneFrac`), with no Logic Pro in the chain. The original design
brief is `Drone-workbench-handover.md`, written by Claude chat. This file
records what was actually built, and where it differs from that brief.

The author's aims, in their words: a workbench for (1) "getting nice sounds which
may be polyphonic and controlled with the MPK", and (2) "when drone selected
take a sound for the drone".

---

## 1. The pieces

| piece | where | what |
|---|---|---|
| the synth | `~/DroneWorkbench/lush-pad-v9.pd` (v9 since 2026-12-18: v8 plus a NOTE PLAYED readout; v8 is kept beside it) | vanilla Pd pad played from the MPK mini IV. DRONE_MODE, and RECORD (settle, then take) write `drone-take-NNNNN.wav` and then `drone-take-NNNNN.done` next to the patch |
| the watcher | `M_DroneFrac/drone_ship.py` | sees each `.done`, checks the take, builds two pads, ships them into BD, commits and pushes |
| the launcher | `~/DroneWorkbench/Start-drone-watcher.command` | double-click to start the watcher in a Terminal window |
| the builder | `M_DroneFrac/make_sample_pads.py --wav … --name …` | the existing pad builder, given a one-take command-line form |
| the record | `M_DroneFrac/pads_auto.json` | the settings used for every workbench pad, so `python3 make_sample_pads.py` with no arguments rebuilds them along with `PADS` |
| the archive | `~/DroneWorkbench/takes/` (and `takes/rejected/`) | each raw take, its `.done`, and a JSON sidecar of measurements and outcome |

## 2. Corrections to the handover (checked against the repository)

1. **−28/−29 dB is a target per voice, not the finished level.** The finished
   pads sit at about **−19.7 dB RMS**. A target has never equalled its result,
   because of the voice sum, the limiter and the codec. So the builder now
   builds, measures, corrects and rebuilds (up to 4 times, to within 0.3 dB).
2. **There is no assumed root pitch.** The module's notes are `detune` offsets
   in cents applied to whatever is in the file. A held chord is moved as a whole,
   and its reference pitch is simply what was played. Polyphonic sources are fine:
   Dmin7, Amin9 and Cmaj7 pads were already in the set.
3. **The manifest is never written by hand.** `make_manifest.py` regenerates it
   and adds each file's content hash, which is what keeps caches honest.
4. **There is no "1 s RMS spread under 3 dB" check.** Take 7692 spread 7.2 dB
   at 1 s and made a good pad, because the builder divides slow level out. The
   check uses 5 s blocks instead, which catch a swell or a decay and ignore texture.
5. **Commits go on the current branch.** Every take is one commit, so removing a
   bad drone is one `git revert`.
6. **`M_DroneFrac` is not its own repository.** It is a folder inside BD.

## 3. Checks on a take (`check_take` in drone_ship.py)

| check | rule | why |
|---|---|---|
| rate and channels | not 44.1 kHz → resampled; not stereo → spread to stereo | `writesf~` records at plugdata's engine rate |
| length | ≥ 45 s | the raw variant needs 36 s plus a 1 s margin at each end |
| clipping | peak < −0.5 dBFS | a flattened peak is in every grain read from there |
| silence | RMS > −60 dB | DSP off records zeros without complaint |
| attacks | ≤ 3 windows of 50 ms above 3× the median | every shipped pad scored 0; a note struck mid-take is heard in every grain read from that point |
| swell | 5 s block levels span ≤ 6 dB (first and last 2 s trimmed) | a fade-in or a decay across the take, which no window choice can hide |

A rejected take is kept in `takes/rejected/` with its reasons in the JSON. It is
never deleted.

## 4. The two variants (each passing take ships both)

| name | what | from |
|---|---|---|
| `pd_NNNNN` | 2.5 s loop × 3 voices (0/+6/−6 cents), slow level divided out over 1 s, auto-chosen flattest window | the first pad built from take 7692 (`plugdata_drone`) |
| `pd_NNNNN_raw` | 36 s, one voice, no flattening: only level and the 5 ms end fades | `plugdata_drone_raw`, the author's "how it plays with just granulation" |

Neither variant transposes (synthesised material has never wanted it). If a
take number recurs, the name gets `_b`, `_c`… The patch derives the number from
a clock mod 90000, so a recurrence is possible.

## 5. Running it

1. Start the plugdata standalone. Settings (Cmd-,): Audio at **44100 Hz**,
   MIDI input = the MPK, with a User preset loaded on the MPK. Open
   `~/DroneWorkbench/lush-pad-v9.pd`, with DSP on.
2. Double-click `~/DroneWorkbench/Start-drone-watcher.command`.
3. Play. For a drone: DRONE_MODE on, hold the chord, press RECORD, hands off
   for settle + take (10 + 75 s by default).
4. The watcher prints the measurements, then either **READY — pick pd NNNNN,
   pd NNNNN raw**, or **REJECTED — reason**. Reload the drone module and choose
   from the dropdown.

Options:
- `--once file.wav` processes a single take;
- `--dry-run` builds into a scratch folder and touches nothing;
- `--variant x3|raw`;
- `--note "text"`, or `--ask` to be prompted for a note on each passing take;
- `--no-push`.

## 6. How it was tested (2026-12-03)

All runs were on copies; the real repository was untouched until commit.

- **Builder, take 7692:** the auto window found **13.75 s**, the same window
  chosen by hand on 12-02. Both variants reached −19.7 dB on the first build.
  Time: 12 s.
- **Rejections:**
  - a 20 s slice: "too short";
  - 50 s of silence at 48 kHz: resampled, then "silent (is DSP on?)";
  - a 40 s fade-in: "swell 21.1 dB";
  - clicks every 10 s: clipped, plus 30 attacks, plus swell.
- **Watch mode, run for real** in a throwaway git copy of `M_DroneFrac`: one
  `.done` for a short take and one for a good take. The short take went to
  `takes/rejected/`. The good take shipped:
  - 2 mp3s;
  - manifest regenerated;
  - 2 table rows plus a new section in SOURCES.md;
  - `pads_auto.json` written;
  - archived with its sidecar;
  - one commit of five named files.
- **Not tested:**
  - the patch in the plugdata standalone (whether `.done` is written, the
    rate, relative paths). The author's short test take answers all three;
  - real MPK playing;
  - the served-manifest line saying "yes" on a real ship (it correctly said
    "NO" in the unserved copy).

## 7. The live monitor: `music_module.html?live=1` (2026-12-03)

The author: "Option 1 sounds the way to go … Effectively we are developing both
the monitor (therefore the module player) and the originating sound via
plugdata patch." Detuning stays in both places: in the patch (baked into the
sound) and in the module's own controls (applied fresh on each grain).

**Not a copy.** The monitor is the drone module itself, opened directly with
`?live=1`. Inside BD the flag is never set and nothing changes. So the monitor
and the module cannot drift apart: anything developed in the monitor is
already in the module.

**The plumbing.** plugdata → **BlackHole 2ch** (a virtual audio device that is
an output for plugdata and an input for the browser) → the page. BlackHole is
not about matching: it is only a cable, because a web page can read an INPUT
device and nothing else.

**What the page does:**
- it keeps the last 40 s of input in a ring buffer, through an AudioWorklet;
- **Grab** turns the latest `length` s (default 8) into the GrainPlayers'
  sample, by `buffer.set()` on the running players, so playback never stops;
- **every** N s (default 10, 0 = off) repeats the grab while "◉ live input" is
  selected. Picking a file sample stops it.
- each grab is levelled to −19.7 dB RMS, peak capped at 0.89, and its loop is
  made seamless with a 0.25 s equal-power crossfade of the extra tail into the
  start. That last part is better than the builder's 5 ms fades, which leave a
  dip at every wrap.
- **Bake** renders the live material too.
- the x3 variant (3 detuned copies) is NOT emulated.

**Setup (once):**
1. `brew install blackhole-2ch` (asks for the password; the Mac may need to
   restart its audio).
2. plugdata Settings → Audio → output **BlackHole 2ch** at 44100 Hz. To hear
   the dry patch as well, make a Multi-Output Device (BlackHole + speakers) in
   Audio MIDI Setup and choose that.
3. Open `http://localhost:8080/bd_M_DroneFrac/music_module.html?live=1` in
   Chrome. Press **Connect input** and allow microphone access; BlackHole is
   picked automatically if present. Then **Grab**, then **Play**.

**Recording takes still works as before:** plugdata's `writesf~` records
whatever the output device is, and the watcher ships the takes.

**Tested (headless Chrome, fake audio input standing in for BlackHole):**
- the row appears and "◉ live input" heads the dropdown;
- Connect lists the inputs; the meter reads −17.0 dB;
- Grab of 8 s: input −17.1 dB, gain −2.6 dB, and the dropdown switches to live;
- Play runs.

The first run caught `createScriptProcessor` missing on Tone's wrapped
context, which is why the AudioWorklet is used.

**Not tested:**
- real BlackHole (not installed at the time);
- hearing the swap;
- the auto-refresh timer firing.

## 8. Session end, 2026-12-03 — status and an open question

**Done:**
- BlackHole 2ch is installed, and the Mac rebooted. BD, the tunnel and Memgraph
  all came back by themselves (launchd agents, and the Docker container's
  restart policy is `unless-stopped`).
- The watcher was restarted by double-clicking `Start-drone-watcher.command`. A
  reboot does NOT restart it.
- plugdata's output is set to BlackHole. So plugdata itself is now SILENT,
  correctly: its test tone and the keyboard both go into BlackHole. The Mac's
  own output must stay on the speakers, because that is where the monitor (in
  Chrome) plays.

**Not yet confirmed:** the monitor meter reading a level from BlackHole, Grab,
and hearing it. Start the next session there.
- plugdata's Audio settings showed no sample-rate field. That does not matter:
  the browser converts any rate, and the watcher resamples takes. To fix it
  anyway, use Audio MIDI Setup → BlackHole 2ch → 44,100 Hz.
- plugdata's DSP switch was not found either. The patch's init message ends
  `pd dsp 1`, so DSP turns on when the patch loads.

**The author's question: "the sounds are sounding better than they do in the
BD player — I wonder why?"** It is not yet clear which two things were
compared, so these are the candidate reasons for each pairing. None has been
measured yet.

- **plugdata direct vs a shipped pad in BD.** Every stage between them can
  change the sound:
  - the pad builder's choices. x3 has a 2.5 s loop (audible repetition), slow
    level divided out, and +6/−6 cent copies; raw has 5 ms fades to zero, a
    small dip at every wrap.
  - MP3 at 128 kbit/s;
  - the module's own chain: grains, ch2 two octaves up (+2400 cents) at −5 dB,
    chorus, vibrato, reverb (wet 0.45), EQ and limiter. These are all things a
    drone may or may not want.
- **Monitor (`?live=1`) vs the same take as a shipped pad.** Same module code,
  but:
  - the monitor's loop is a 0.25 s crossfade, with no dip;
  - its material is refreshed every 10 s, so the grains never meet the same
    loop for long;
  - no MP3;
  - it is raw only, never x3.
- **Desktop vs phone, or the speakers.** Same file, different playback.

**Next step:** find out which comparison it was, then A/B (switch between two
versions and compare) one difference at a time. For example, hear the same
take as `pd_N_raw` and live in the monitor, both at the same grain settings.
If the crossfade loop is the difference, the builder can use it too (a small
change to `make_sample_pads.py`).

## Commits

| commit | what |
|---|---|
| `aa9ddaa` | `make_sample_pads.py` one-take form; `drone_ship.py`; these notes; handover filed |
| `958f131` | first real take, 42026, shipped by the watcher |
| `8b665d5` | live monitor `?live=1` in `music_module.html`; canaries BLUE 2026-12-03a |
| (this commit) | session-end notes §8; CONTINUATION section |
