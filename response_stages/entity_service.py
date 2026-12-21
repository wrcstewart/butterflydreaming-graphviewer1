#!/usr/bin/env python3
"""STAGE 2: THE SMALL ENTITY MODEL, as a small service on this machine.

2026-12-21, increment 4. A model that reads a sentence and marks the
stretches that are a person, a nickname, a place or an organisation. It only
LABELS SPANS: it writes no text and cannot be told what to do by what it reads.

It listens on 127.0.0.1 ONLY, so nothing outside this machine can reach it.
BD's server calls it (response_stages/entity_model.js).

IT NEVER PRINTS OR STORES THE TEXT IT IS GIVEN. Its log lines hold a model
name, a count and a time, nothing else.

IT DOES NOT GO ONLINE WHEN RUNNING: HF_HUB_OFFLINE is set below, so the model
files are read from this machine's disc and nothing is fetched or reported.
To download a model the first time, run with --download.

Run it with the environment the models were installed into:

    ~/BD_response_models/venv/bin/python response_stages/entity_service.py \
        [--models gliner,gliner2,opf] [--port 8765] [--download]

  --models    which of the three to load, comma separated. Default: gliner2.
              gliner   knowledgator/gliner-pii-base-v1.0   (Apache 2.0)
              gliner2  fastino/gliner2-privacy-filter-PII-multi (Apache 2.0)
              opf      openai/privacy-filter               (Apache 2.0)
  --port      the port on 127.0.0.1. Default 8765.
  --download  allow fetching model files that are not on disc yet.

Requests (JSON in, JSON out):

  GET  /health   -> { "ok": true, "models": ["gliner2", ...] }

  POST /spans    { "text": "...", "model": "gliner2", "threshold": 0.5 }
       text       the text to read, at most 4000 characters.
       model      one of the loaded models. Left out: the first one loaded.
       threshold  how sure the model must be, 0 to 1. Left out: 0.5.
                  (Not used by opf, which decides for itself.)
    -> { "model": "gliner2",
         "spans": [ { "start": 8, "end": 13, "label": "person", "score": 0.99 } ],
         "ms": 61 }
       start, end  character positions in `text` (end is one past the last).
       label       person | nickname | place | organisation | address |
                   contact | other
       score       how sure the model was, 0 to 1.
       ms          how long the model took, in thousandths of a second.

  Anything wrong gives a 4xx or 5xx with { "error": "<code>" }. The caller
  treats every failure as "stop" (the fail-closed rule).
"""
import argparse
import json
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MODEL_HOME = os.path.expanduser('~/BD_response_models/hf')
MAX_CHARS = 4000

# What each model is asked to look for, and the one label BD uses for it.
# The two GLiNER models take a list of labels in plain words.
GLINER_LABELS = {
    'person': 'person',
    'nickname': 'nickname',
    'location': 'place',
    'organization': 'organisation',
    'address': 'address',
}
# The OpenAI filter has a fixed set of its own.
OPF_LABELS = {
    'private_person': 'person',
    'private_address': 'address',
    'private_email': 'contact',
    'private_phone': 'contact',
    'private_url': 'contact',
    'private_date': 'other',
    'account_number': 'other',
    'secret': 'other',
}

LOADED = {}                 # name -> a function (text, threshold) -> spans
ORDER = []                  # the names, in the order they were loaded
LOCK = threading.Lock()     # one request in the model at a time


def load_gliner():
    from gliner import GLiNER
    model = GLiNER.from_pretrained('knowledgator/gliner-pii-base-v1.0')
    labels = list(GLINER_LABELS)

    def run(text, threshold):
        found = model.predict_entities(text, labels, threshold=threshold)
        return [{'start': int(f['start']), 'end': int(f['end']),
                 'label': GLINER_LABELS.get(f['label'], 'other'),
                 'score': round(float(f['score']), 3)} for f in found]
    return run


def load_gliner2():
    from gliner2 import GLiNER2
    model = GLiNER2.from_pretrained('fastino/gliner2-privacy-filter-PII-multi')
    labels = list(GLINER_LABELS)

    def run(text, threshold):
        out = model.extract_entities(text, labels, threshold=threshold,
                                     include_confidence=True, include_spans=True)
        spans = []
        for label, items in (out.get('entities') or {}).items():
            for f in items:
                spans.append({'start': int(f['start']), 'end': int(f['end']),
                              'label': GLINER_LABELS.get(label, 'other'),
                              'score': round(float(f.get('confidence', 0)), 3)})
        return spans
    return run


def load_opf():
    from transformers import pipeline
    pipe = pipeline('token-classification', model='openai/privacy-filter',
                    aggregation_strategy='simple')

    def run(text, threshold):
        spans = []
        for f in pipe(text):
            start, end = int(f['start']), int(f['end'])
            # The pieces it returns can begin with a space; trim it off.
            while start < end and text[start].isspace():
                start += 1
            if start < end:
                spans.append({'start': start, 'end': end,
                              'label': OPF_LABELS.get(f['entity_group'], 'other'),
                              'score': round(float(f['score']), 3)})
        return spans
    return run


LOADERS = {'gliner': load_gliner, 'gliner2': load_gliner2, 'opf': load_opf}


def merge(spans):
    """Join spans that touch or overlap into one, keeping the surest label.

    A model can mark one stretch twice (as person and as nickname), or mark a
    phone number as two pieces. The caller wants each stretch once.
    """
    out = []
    for s in sorted(spans, key=lambda s: (s['start'], -s['end'])):
        if out and s['start'] <= out[-1]['end']:
            last = out[-1]
            last['end'] = max(last['end'], s['end'])
            if s['score'] > last['score']:
                last['label'], last['score'] = s['label'], s['score']
        else:
            out.append(dict(s))
    return out


class Handler(BaseHTTPRequestHandler):
    server_version = 'BDEntity/1'

    def log_message(self, fmt, *args):      # the default log line is silenced:
        pass                                 # it must never grow a text field

    def reply(self, code, obj):
        body = json.dumps(obj).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == '/health':
            return self.reply(200, {'ok': True, 'models': ORDER})
        self.reply(404, {'error': 'not_found'})

    def do_POST(self):
        if self.path != '/spans':
            return self.reply(404, {'error': 'not_found'})
        try:
            length = int(self.headers.get('Content-Length') or 0)
            if length <= 0 or length > 64 * 1024:
                return self.reply(413, {'error': 'too_large'})
            req = json.loads(self.rfile.read(length).decode('utf-8'))
            text = req.get('text')
            if not isinstance(text, str) or not text or len(text) > MAX_CHARS:
                return self.reply(400, {'error': 'bad_text'})
            name = req.get('model') or ORDER[0]
            if name not in LOADED:
                return self.reply(400, {'error': 'model_not_loaded'})
            threshold = req.get('threshold', 0.5)
            if not isinstance(threshold, (int, float)) or not 0 < threshold < 1:
                return self.reply(400, {'error': 'bad_threshold'})
        except Exception:
            return self.reply(400, {'error': 'bad_request'})
        try:
            with LOCK:
                began = time.time()
                spans = merge(LOADED[name](text, float(threshold)))
                ms = int((time.time() - began) * 1000)
        except Exception as err:
            # The kind of error only: its message could repeat the text.
            print('[entity] %s failed (%s)' % (name, type(err).__name__), flush=True)
            return self.reply(500, {'error': 'model_failed'})
        self.reply(200, {'model': name, 'spans': spans, 'ms': ms})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--models', default='gliner2')
    ap.add_argument('--port', type=int, default=8765)
    ap.add_argument('--download', action='store_true')
    args = ap.parse_args()

    os.environ.setdefault('HF_HOME', MODEL_HOME)
    if not args.download:
        os.environ['HF_HUB_OFFLINE'] = '1'
        os.environ['TRANSFORMERS_OFFLINE'] = '1'
    os.environ.setdefault('TOKENIZERS_PARALLELISM', 'false')

    for name in [n.strip() for n in args.models.split(',') if n.strip()]:
        if name not in LOADERS:
            sys.exit('unknown model: ' + name)
        began = time.time()
        LOADED[name] = LOADERS[name]()
        LOADED[name]('A first sentence so that the next one is quick.', 0.5)
        ORDER.append(name)
        print('[entity] %s ready in %.1f s' % (name, time.time() - began), flush=True)

    server = ThreadingHTTPServer(('127.0.0.1', args.port), Handler)
    print('[entity] listening on 127.0.0.1:%d (%s)' % (args.port, ', '.join(ORDER)), flush=True)
    server.serve_forever()


if __name__ == '__main__':
    main()
