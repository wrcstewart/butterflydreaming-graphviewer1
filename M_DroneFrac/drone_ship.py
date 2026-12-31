#!/usr/bin/env python3
"""drone_ship.py — the drone workbench's watcher: plugdata take -> BD pad.

(2026-12-03.) The design is in ../Drone-workbench-handover.md §6.2. The notes are
in ../DroneWorkbench_Notes.md.

THE LOOP
  1. William plays the lush-pad patch (PATCH below) in the plugdata standalone and presses RECORD.
     The patch writes drone-take-NNNNN.wav next to itself. When the take ends it
     writes drone-take-NNNNN.done, which is the signal that the take is complete.
  2. This script watches that folder (default ~/DroneWorkbench), polling every 2 s.
     When a .done appears, it waits until the WAV's size has been stable for 2 s,
     because writesf~ closes the file on a background thread.
  3. CHECK: stereo, 44.1 kHz, length, clipping, silence, attacks, swell. Reasons
     and figures are given below at check_take().
  4. ARCHIVE: the take moves to takes/, or to takes/rejected/, with a JSON
     sidecar holding the measurements and the outcome.
  5. SHIP (passing takes only):
     - copy the WAV into sources/ as the master (gitignored, like every master);
     - make_sample_pads.py --wav builds pd_NNNNN (x3) and pd_NNNNN_raw;
     - make_manifest.py regenerates manifest.json (never edit it by hand: it
       carries the content-hash versions that defeat caches);
     - add the rows to SOURCES.md;
     - check the manifest, as served, lists the new ids;
     - commit by name and push.

USAGE
  python3 drone_ship.py                      watch ~/DroneWorkbench until Ctrl-C
  python3 drone_ship.py --once take.wav      process one WAV (no .done needed)
  python3 drone_ship.py --dry-run ...        check and build into a scratch folder;
                                             nothing in BD, git or the take folder
                                             is touched
  --variant x3|raw|both (default both)   --no-push   --note "text"   --ask

Run it from anywhere; paths are resolved from this file's location.
"""
import argparse, glob, json, math, os, re, shutil, subprocess, sys, tempfile, time
import urllib.request
from datetime import datetime

HERE    = os.path.dirname(os.path.abspath(__file__))       # M_DroneFrac/
REPO    = os.path.dirname(HERE)
SOURCES = os.path.join(HERE, 'sources')
sys.path.insert(0, HERE)
import make_sample_pads as msp                                # read_any, build_take

WATCH_DEFAULT = os.path.expanduser('~/DroneWorkbench')
MANIFEST_URL  = 'http://localhost:8080/bd_M_DroneFrac/sources/manifest.json'

# ── thresholds (each one's reason is at check_take) ───────────────────────
MIN_SECONDS     = 45.0
PEAK_MAX_DB     = -0.5
SILENT_RMS_DB   = -60.0
TRANSIENT_RATIO = 3.0     # a 50 ms window this many times the median level
TRANSIENT_MAX   = 3       # ...more than this many such windows is a reject
SWELL_MAX_DB    = 6.0     # max-min of 5 s block levels, ends trimmed


def say(msg):
    print('[ship %s] %s' % (datetime.now().strftime('%H:%M:%S'), msg), flush=True)


def probe(path):
    out = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'a:0',
                          '-show_entries', 'stream=sample_rate,channels:format=duration',
                          '-of', 'json', path], capture_output=True, text=True, check=True).stdout
    j = json.loads(out)
    st = j['streams'][0]
    return int(st['sample_rate']), int(st['channels']), float(j['format']['duration'])


def conform(path, workdir):
    """Return a 44.1 kHz stereo version of `path`, converting only if needed.
    writesf~ records at the ENGINE's rate, so plugdata set to 48 kHz gives a 48 kHz
    take; a mono take is spread to both channels rather than rejected."""
    sr, ch, _ = probe(path)
    if sr == 44100 and ch == 2:
        return path, []
    notes = []
    if sr != 44100: notes.append('resampled %d -> 44100 Hz' % sr)
    if ch != 2:     notes.append('%d channel(s) -> stereo' % ch)
    out = os.path.join(workdir, os.path.basename(path))
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', path, '-ar', '44100',
                    '-ac', '2', '-c:a', 'pcm_s24le', out], check=True)
    return out, notes


def check_take(path):
    """Measure a take and decide. Returns (ok, reasons, figures).

    - LENGTH >= 45 s. The raw variant needs a 36 s window, plus a 1 s margin at
      each end, and some choice of where to put it.
    - PEAK < -0.5 dBFS. Above that the take has clipped, or is about to, and a
      flattened clip is in every grain read from that point.
    - RMS > -60 dB. A silent take is what DSP-off produces. writesf~ records zeros
      without complaint.
    - ATTACKS: count the 50 ms windows above 3x the median level. Every shipped
      pad scored 0. A few are tolerated, for a stray key or knob, but a note
      struck during the take is heard in every grain read from that point.
    - SWELL: the spread of 5 s block levels, with the first and last 2 s trimmed.
      This is NOT the handover's "1 s spread under 3 dB": take 7692 spread 7 dB
      at 1 s and made a good pad, because the builder divides slow level out. A
      5 s block ignores that texture and still catches a fade-in or a decay
      across the take, which no window choice can hide.
    """
    chans, sr = msp.read_any(path)
    n = len(chans[0])
    mono = [(chans[0][i] + chans[1][i]) * 0.5 for i in range(n)]
    peak = max(max(abs(x) for x in c) for c in chans)
    del chans
    db = lambda v: 20 * math.log10(v + 1e-12)
    rms = math.sqrt(sum(x * x for x in mono) / n)

    def blocks(sec, lo=0, hi=None):
        w = int(sec * sr); hi = n if hi is None else hi
        return [math.sqrt(sum(x * x for x in mono[a:a + w]) / w)
                for a in range(lo, hi - w + 1, w)]
    e50 = blocks(0.05)
    med = sorted(e50)[len(e50) // 2] or 1e-12
    transients = sum(1 for v in e50 if v > TRANSIENT_RATIO * med)
    trim = int(2 * sr)
    b5 = [db(v) for v in blocks(5.0, trim, n - trim)]
    swell = (max(b5) - min(b5)) if len(b5) >= 2 else 0.0
    b1 = [db(v) for v in blocks(1.0)]

    fig = dict(seconds=round(n / sr, 2), peak_db=round(db(peak), 1), rms_db=round(db(rms), 1),
               transients=transients, windows_50ms=len(e50), swell_5s_db=round(swell, 1),
               spread_1s_db=round(max(b1) - min(b1), 1))
    reasons = []
    if fig['seconds'] < MIN_SECONDS:
        reasons.append('too short: %.1f s (needs %.0f s)' % (fig['seconds'], MIN_SECONDS))
    if fig['rms_db'] < SILENT_RMS_DB:
        reasons.append('silent: RMS %.1f dB (is DSP on?)' % fig['rms_db'])
    if fig['peak_db'] >= PEAK_MAX_DB:
        reasons.append('clipped: peak %.1f dBFS (needs below %.1f; turn K1 down)' % (fig['peak_db'], PEAK_MAX_DB))
    if transients > TRANSIENT_MAX:
        reasons.append('attacks: %d of %d windows jump above %gx the median (a note struck mid-take?)'
                       % (transients, len(e50), TRANSIENT_RATIO))
    if swell > SWELL_MAX_DB:
        reasons.append('swell or decay: 5 s levels span %.1f dB (max %.0f)' % (swell, SWELL_MAX_DB))
    return not reasons, reasons, fig


def take_number(path):
    m = re.search(r'drone-take-(\d+)', os.path.basename(path))
    return m.group(1) if m else re.sub(r'[^0-9a-z]+', '_', os.path.splitext(os.path.basename(path))[0].lower())


def free_name(base):
    """pd_NNNNN, or pd_NNNNN_b, _c... if that id is already shipped (take numbers
    come from a clock mod 90000, so they can recur across sessions)."""
    taken = {os.path.splitext(f)[0].lower() for f in os.listdir(SOURCES)}
    for suf in [''] + ['_' + c for c in 'bcdefghijk']:
        if base + suf not in taken and base + suf + '_raw' not in taken:
            return base + suf
    raise SystemExit('no free name for ' + base)


# The patch the takes are played on. It goes into each shipped take's provenance
# line and commit message, so change it when the patch changes. v8 until
# 2026-12-18; v9 (v8 plus a NOTE PLAYED readout) since. Takes already shipped
# keep the name they were shipped under.
PATCH = 'lush-pad-v9'


def add_sources_rows(results, take, note):
    p = os.path.join(SOURCES, 'SOURCES.md')
    s = open(p).read()
    lines = s.split('\n')
    last = max(i for i, l in enumerate(lines[:60]) if l.startswith('| `'))   # end of the main table
    rows = ['| `%s.mp3` | **CC0** | %s workbench take %s (%s) — see below | **yes** |'
            % (r['out'], PATCH, take, r['variant']) for r in results]
    lines[last + 1:last + 1] = rows
    s = '\n'.join(lines)
    head = '## Workbench takes — the lush-pad patch in the plugdata standalone'
    if head not in s:
        anchor = '## Loop length is a musical choice, not a technical one'
        s = s.replace(anchor, head + '''

Made by the author, playing the lush-pad patch (vanilla Pure Data, written with
Claude; the table at the top names the version each take was played on) on the MPK mini IV in the plugdata standalone. Each take was shipped
automatically by `../drone_ship.py`. **CC0**: the patch is all oscillators,
filters and reverb, computed, with no sound files loaded, so there is nothing
upstream. Masters are gitignored. Their settings are in `../pads_auto.json`, and
the raw takes are archived in `~/DroneWorkbench/takes/` with JSON sidecars.

| pad | take | date | window | RMS / peak | note |
|---|---|---|---|---|---|

''' + anchor, 1)
    lines = s.split('\n')
    hi = lines.index(head)
    # the table under the heading: append after its last row
    j = hi
    while not lines[j].startswith('|---'): j += 1
    while j + 1 < len(lines) and lines[j + 1].startswith('|'): j += 1
    today = datetime.now().strftime('%Y-%m-%d')
    new = ['| `%s` | %s | %s | %.2f s at %.2f s | %.1f / %.1f dB | %s |'
           % (r['out'], take, today, r['win'][1], r['win'][0], r['measured']['rms'],
              r['measured']['peak'], note.replace('|', '/')) for r in results]
    lines[j + 1:j + 1] = new
    open(p, 'w').write('\n'.join(lines))


def served_ids():
    try:
        with urllib.request.urlopen(MANIFEST_URL, timeout=5) as r:
            return {e['id'] for e in json.load(r)['samples']}
    except Exception as e:
        say('could not read the served manifest (%s) — is the BD server up?' % e)
        return None


def git(*args):
    return subprocess.run(['git', '-C', REPO] + list(args), capture_output=True, text=True)


def process(wav, done, args):
    take = take_number(wav)
    say('take %s: %s' % (take, wav))
    work = tempfile.mkdtemp(prefix='drone_ship_')
    path, conv = conform(wav, work)
    for c in conv: say('  ' + c)
    ok, reasons, fig = check_take(path)
    say('  %.1f s  RMS %.1f dB  peak %.1f dBFS  attacks %d/%d  5 s swell %.1f dB  (1 s spread %.1f dB)'
        % (fig['seconds'], fig['rms_db'], fig['peak_db'], fig['transients'], fig['windows_50ms'],
           fig['swell_5s_db'], fig['spread_1s_db']))
    note = args.note
    if ok and args.ask and sys.stdin.isatty():
        note = input('  note for take %s (notes played, knobs; Return to skip): ' % take).strip()
    side = dict(take=take, file=os.path.basename(wav), when=datetime.now().isoformat(timespec='seconds'),
                figures=fig, conversions=conv, note=note, ok=ok, reasons=reasons)

    if not ok:
        for r in reasons: say('  REJECTED — ' + r)
        if not args.dry_run:
            archive(wav, done, side, rejected=True)
        return False

    name = free_name('pd_' + take)
    variants = ['x3', 'raw'] if args.variant == 'both' else [args.variant]
    if args.dry_run:
        out = os.path.join(work, 'out'); os.makedirs(out)
        res = msp.build_take(path, name, variants, outdir=out, record=False, note=note)
        say('  DRY RUN — built %s into %s; nothing shipped' % (', '.join(r['out'] for r in res), out))
        return True

    master = os.path.join(SOURCES, 'drone-take-%s.wav' % take if take.isdigit() else take + '.wav')
    shutil.copy2(path, master)
    manifest = os.path.join(SOURCES, 'manifest.json')
    shutil.copy2(manifest, os.path.join(work, 'manifest.json.bak'))
    res = msp.build_take(master, name, variants, note=note)
    subprocess.run([sys.executable, os.path.join(HERE, 'make_manifest.py')], check=True,
                   stdout=subprocess.DEVNULL)
    ids = {e['id'] for e in json.load(open(manifest))['samples']}      # validates the JSON too
    missing = [r['out'] for r in res if r['out'] not in ids]
    if missing:
        shutil.copy2(os.path.join(work, 'manifest.json.bak'), manifest)
        raise SystemExit('manifest lacks %s — restored the backup, stopping' % missing)
    add_sources_rows(res, take, note)
    side.update(shipped=[r['out'] for r in res], settings=[{k: v for k, v in r.items() if k != 'mp3'} for r in res])
    archive(wav, done, side, rejected=False)

    served = served_ids()
    if served is not None:
        gone = [r['out'] for r in res if r['out'] not in served]
        say('  served manifest lists them: %s' % ('yes' if not gone else 'NO, missing ' + ', '.join(gone)))

    files = ['M_DroneFrac/sources/%s.mp3' % r['out'] for r in res] + [
        'M_DroneFrac/sources/manifest.json', 'M_DroneFrac/sources/SOURCES.md', 'M_DroneFrac/pads_auto.json']
    a = git('add', *files)
    c = git('commit', '-q', '-m', 'DroneFrac: workbench take %s shipped as %s (%s, plugdata, CC0). '
            'RMS %s dB. Shipped by drone_ship.py; data only, canaries unchanged\n\n'
            'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>'
            % (take, ', '.join(r['out'] for r in res), PATCH, '/'.join(str(r['measured']['rms']) for r in res)))
    if a.returncode or c.returncode:
        say('  git commit FAILED: ' + (a.stderr + c.stderr).strip())
    elif args.no_push:
        say('  committed (not pushed: --no-push)')
    else:
        p = git('push', '-q')
        say('  committed and pushed' if p.returncode == 0 else '  push FAILED: ' + p.stderr.strip())
    say('  READY — reload the drone module and pick: %s' % ', '.join(r['out'].replace('_', ' ') for r in res))
    return True


def archive(wav, done, side, rejected):
    dest = os.path.join(os.path.dirname(os.path.abspath(wav)), 'takes', 'rejected' if rejected else '')
    os.makedirs(dest, exist_ok=True)
    for f in (wav, done):
        if f and os.path.exists(f):
            shutil.move(f, os.path.join(dest, os.path.basename(f)))
    stem = os.path.splitext(os.path.basename(wav))[0]
    json.dump(side, open(os.path.join(dest, stem + '.json'), 'w'), indent=2)
    say('  archived to ' + dest)


def wait_stable(path, secs=2.0, timeout=60):
    last, since, t0 = -1, time.time(), time.time()
    while time.time() - t0 < timeout:
        size = os.path.getsize(path) if os.path.exists(path) else -1
        if size != last:
            last, since = size, time.time()
        elif size > 0 and time.time() - since >= secs:
            return True
        time.sleep(0.5)
    return False


def watch(folder, args):
    say('watching %s for drone-take-*.done (Ctrl-C to stop)%s'
        % (folder, ' — DRY RUN' if args.dry_run else ''))
    seen = set()
    while True:
        for done in sorted(glob.glob(os.path.join(folder, 'drone-take-*.done'))):
            if done in seen: continue
            seen.add(done)
            wav = done[:-5] + '.wav'
            if not wait_stable(wav):
                say('%s: no stable WAV beside the .done marker — skipped' % os.path.basename(done))
                continue
            try:
                process(wav, done, args)
            except SystemExit as e:
                say('  STOPPED on this take: %s' % e)
            except Exception as e:
                say('  ERROR on this take: %r' % e)
        time.sleep(2)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--watch', default=WATCH_DEFAULT, help='folder the patch records into')
    ap.add_argument('--once', help='process this one WAV and exit')
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--variant', choices=['x3', 'raw', 'both'], default='both')
    ap.add_argument('--no-push', action='store_true')
    ap.add_argument('--note', default='')
    ap.add_argument('--ask', action='store_true', help='prompt for a note on each passing take')
    args = ap.parse_args()
    if args.once:
        done = os.path.splitext(args.once)[0] + '.done'
        sys.exit(0 if process(args.once, done if os.path.exists(done) else None, args) else 1)
    try:
        watch(os.path.expanduser(args.watch), args)
    except KeyboardInterrupt:
        say('stopped')


if __name__ == '__main__':
    main()
