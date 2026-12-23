// STAGE 1: THE CHEAP CHECKS, in one file for the page and the server.
//
// 2026-12-20, increment 3. Loaded by the page (a classic script) and by the
// server (require), so the two cannot drift apart.
//
// THE PAGE STRIPS; THE SERVER NEVER SEES WHAT WAS STRIPPED (the author,
// 2026-12-22: this layer's purpose is to keep a reader's personal details
// off BD's server). The page runs check() as a reader types, to show what
// will be taken out, and what it SENDS is the stripped text, labels and
// all. The server runs check() again on what arrives, with opts.labels, in
// case a request was made by hand and not by the page; its result is the
// one that counts.
//
// NO AI HERE, and nothing is looked up anywhere: patterns and short lists
// only. What these miss (an unusual name typed without a capital, "my sister
// who runs the bakery by the station") is the business of the later stages.
//
// STRIP, DO NOT STOP (the author, 2026-12-19 and 2026-12-20). Whatever is
// found is taken out and the rest goes on. Each stripped stretch becomes a
// LABEL in square brackets that says what kind of thing stood there and
// nothing else: "Janet Smith" becomes "[person]", a phone number
// "[phone number]" (the author, 2026-12-22: the plain noun helps the later
// models make sense of the message. It replaces the three squares of earlier
// that day, and before them first letter plus asterisks.) See LABELS below.
// Two things still stop a response here: too little left after the
// stripping, and text that is mostly not words.
//
// A READER'S OWN SQUARE BRACKETS ARE REMOVED (the author, 2026-12-22), the
// two characters only, the words between them stay. So a square bracket in
// what goes on was always put there by the screening.
//
// RUDE WORDS ARE NOT LOOKED FOR HERE any more (the author, 2026-12-22): they
// do not identify anyone, so they are the outside service's business, which
// may want them for judging how heated a response is before it rewords it.
// NOTHING OF A READER'S MAY BE PUBLISHED UNTIL THAT SERVICE EXISTS.
//
//   check(text, allow, opts) returns
//     { refuse, finds, stripped, composite, left }
//   text    the response. Pass it through normalise() first; positions in
//           `finds` are positions in that normalised text.
//   allow   the words BD's own texts contain, as something with .has(word),
//           or null for none. A capitalised word in it is never stripped, so
//           a reader can write about Hardy, Orpheus or Zhuangzi.
//   opts    { minChars, labels }
//           minChars  the fewest characters that may be left. Default 20.
//           labels    true on the SERVER: the text has been through these
//                     checks once already, on the page, so a label in it
//                     ("[person]") is kept as a find of kind 'label' and
//                     is not counted as the reader's own words. Without
//                     it (the page) a typed "[person]" loses its brackets
//                     like any other.
//   refuse  null, or a message code: 'not_english', 'hidden_text' or
//           'stripped_too_short'.
//   finds   [{ start, end, kind, sub? }], in order, not overlapping. `kind`
//           is one of KINDS below. `sub`, where present, says more closely
//           what it is ('email', 'phone', 'web', 'postcode', 'number',
//           'organisation') and only chooses the label.
//   stripped   the text with each find replaced by its label: render(text,
//              finds). THIS is what goes on. It is NOT the length of `text`.
//   composite  the whole text with *** before and after each find. For the
//              curator's debugging view only; it holds everything typed.
//   left    how many characters of the reader's own remain after stripping.
//
// This file never writes to the console: the page's console is forwarded to
// the server's log, and a response's words must never reach a log.
(function (root) {
  'use strict';

  const VERSION = '2026-12-23d';

  const KINDS = ['contact_detail', 'clock_time', 'name_listed', 'place_or_organisation',
                 'identity_phrase', 'unknown_capitalised_word', 'hidden_text', 'typed_bracket',
                 'other_script', 'label'];

  // ENGLISH ONLY, FOR NOW (the author, 2026-12-20). Every check here reads
  // the Latin alphabet, so a name in Chinese, Cyrillic or Arabic, a number in
  // another script's digits, or a message in emoji would pass unseen. So
  // there is a fixed set of characters a response may contain, and anything
  // outside it is taken out (kind `other_script`).
  //   the set: printable ASCII; Latin letters with accents (café, Lǎozǐ);
  //   ¡ to ¿ less the soft hyphen (£ § © ° « »); dashes; curly quotes; the
  //   ellipsis; prime marks; the euro sign; the line break.
  // normalise() folds look-alikes into this set first (full-width ０７７,
  // styled 𝓙𝓪𝓷𝓮𝓽), so they are then read as the digits and letters they are.
  const NOT_ALLOWED = /[^\n\x20-\x7E\u00A1-\u00AC\u00AE-\u024F\u2010-\u2015\u2018-\u201F\u2026\u2032\u2033\u20AC]+/g;

  // ── Lists ────────────────────────────────────────────────────────────────
  // Typed out for BD, not copied from anywhere, so there is no licence to
  // carry. All lower case. Each can grow; none is complete, and none needs to
  // be, because a capitalised word BD does not know is stripped whatever it is.

  // Given names that are NOT also ordinary words. These are stripped even in
  // lower case and even at the start of a sentence. Names that are ordinary
  // words too (Rose, Grace, Will, Mark, May) are left out on purpose: they
  // are caught only when capitalised in mid-sentence, by the rule below.
  const NAMES = words(
    'aaron abdul abigail adam adrian agnes ahmed aidan aisha alan albert alec alex alexander ' +
    'alexandra alfie alfred ali alice alicia alison alistair amanda amelia amy andrea andrew ' +
    'andy angela angus anita ann anna anne annette annie anthony antonio archie arthur ashley ' +
    'audrey barbara barry beatrice becky belinda benjamin bernard beth bethany betty beverley ' +
    'bradley brenda brian bridget bruce bryan callum cameron carl carla carlos caroline ' +
    'carolyn catherine cathy cecilia charlie charlotte cheryl chloe chris christina christine ' +
    'christopher claire clara clare colin connor craig cynthia daniel danielle danny darren ' +
    'dave david deborah debbie declan denise dennis derek diana diane dominic donald donna ' +
    'doreen doris dorothy douglas duncan dylan eddie edith edward edwin eileen elaine eleanor ' +
    'elena elizabeth ella ellen ellie elsie emily emma eric erin esther ethan eugene evelyn ' +
    'fatima felicity fiona florence frances francis frankie fred freddie freya gareth gary ' +
    'gavin gemma geoff geoffrey george georgia georgina gerald geraldine gillian gina gladys ' +
    'glenn gloria gordon graham greg gregory gwen hannah harold harriet harry harvey hayley ' +
    'helen henry hilary howard hugh hugo ian imogen irene isaac isabel isabella isla ivan ' +
    'jacob jacqueline jake james jamie jane janet janice jason jasmine jean jeff ' +
    'jeffrey jemma jenna jennifer jenny jeremy jessica jessie jill jim jimmy joan joanna ' +
    'joanne joe joel joey johnny jon jonathan jordan joseph josephine joshua joyce judith ' +
    'judy julia julian julie justin karen karl kate katherine kathleen kathryn kathy katie ' +
    'keith kelly kenneth kerry kevin kieran kim kimberley kirsty kyle laura lauren ' +
    'lawrence leah leanne leon leonard lesley leslie lewis liam lilian linda lindsay lisa ' +
    'liz lloyd lorna lorraine louis louise lucas lucy luke lydia lynn madeleine maggie ' +
    'malcolm mandy marcus margaret maria marian marie marilyn marion marjorie martin martha ' +
    'mary mathew matthew maureen maurice megan melanie melissa mia michael michelle ' +
    'mohammed mohammad muhammad molly monica morgan muriel nadia naomi natalie natasha ' +
    'nathan neil nicholas nicola nicole nigel noah nora norma norman oliver olivia ' +
    'oscar owen pamela patricia patrick paul paula pauline percy pete peter phil philip ' +
    'phillip phoebe phyllis priya rachel ralph raymond rebecca reginald rhys richard ricky ' +
    'rita robert roberta roger ronald ronnie rory rosemary rosie ross roy rupert russell ' +
    'ruth ryan samantha samuel sandra sara sarah scott sean sebastian shane shannon ' +
    'sharon shaun sheila shirley simon sophia sophie stacey stanley stella stephanie ' +
    'stephen steve steven stuart susan susie suzanne sylvia tanya tara teresa terence ' +
    'terry tessa theresa thomas tim timothy tina toby tommy tracey tracy trevor tricia ' +
    'valerie vanessa vera veronica vicky victoria vincent vivian wayne wendy wilfred ' +
    'william yasmin yvonne zachary zara zoe');

  // First names that are ALSO ordinary words. With a capital in mid-sentence
  // they are treated as a first name: left in when alone ("Hope against the
  // evidence"), taken out beside a surname ("Hope Quillfeather"). (The months
  // are in ORDINARY_CAPS and always stay.)
  const NAME_WORDS = words(
    'rose grace will mark hope faith joy dawn bill bob pat sue ray jack frank grant dean ' +
    'lily daisy ivy holly iris violet ruby pearl amber jade heather summer robin penny ' +
    'patience charity prudence melody harmony sky skye olive hazel basil rowan ash glen ' +
    'dale cliff rob dot don gene art earl rich chase hunter mason carter');

  // Places that are NOT also ordinary words (so not Bath, Reading, Hull,
  // Turkey, China). Stripped in any case.
  const PLACES = words(
    'aberdeen belfast birmingham blackpool bolton bournemouth bradford brighton bristol ' +
    'cambridge canterbury cardiff carlisle chelmsford cheltenham colchester coventry ' +
    'croydon doncaster dundee durham edinburgh exeter glasgow gloucester grimsby halifax ' +
    'huddersfield inverness ipswich lancaster leeds leicester liverpool london luton ' +
    'manchester middlesbrough newcastle northampton norwich nottingham oldham oxford ' +
    'peterborough plymouth portsmouth preston rotherham salford sheffield shrewsbury ' +
    'southampton stockport sunderland swansea swindon wakefield warrington wigan ' +
    'wolverhampton worcester york yorkshire lancashire cornwall devon dorset essex kent ' +
    'norfolk suffolk surrey sussex somerset cumbria northumberland lincolnshire cheshire ' +
    'derbyshire hampshire wiltshire england scotland wales ireland britain dublin paris ' +
    'berlin madrid rome amsterdam brussels vienna lisbon athens moscow istanbul delhi ' +
    'mumbai kolkata beijing shanghai tokyo sydney melbourne toronto vancouver chicago ' +
    'boston houston seattle california texas florida france germany spain italy portugal ' +
    'poland russia ukraine india pakistan bangladesh japan australia canada america ' +
    'mexico brazil argentina nigeria kenya egypt israel palestine iran iraq syria ' +
    'afghanistan');

  // Capitalised words that say what kind of place follows or precedes.
  const ORG_WORDS = words(
    'school college university academy hospital church chapel mosque temple surgery ' +
    'clinic ltd limited plc road street avenue lane close crescent drive fc primary ' +
    'secondary nursery library station');

  // Words that are ordinarily written with a capital and identify nobody.
  const ORDINARY_CAPS = words(
    "i i'm i've i'd i'll monday tuesday wednesday thursday friday saturday sunday " +
    'january february march april may june july august september october november ' +
    'december christmas easter god lord english british scottish welsh irish french ' +
    'german spanish italian greek latin roman chinese japanese indian american european ' +
    'african asian russian christian buddhist hindu muslim jewish taoist daoist zen tao ' +
    'dao bible ok tv ai bd butterflydreaming ' +
    // Public names that say nothing about the writer (the author, 2026-12-22).
    'google');

  function words(s) { const o = Object.create(null); s.split(/\s+/).forEach((w) => { if (w) o[w] = true; }); return o; }

  // ── Patterns ─────────────────────────────────────────────────────────────

  const NUMBER_WORD = '(?:oh|zero|one|two|three|four|five|six|seven|eight|nine|double|triple)';
  const DAY = '(?:mon|tues|wednes|thurs|fri|satur|sun)day';
  const MONTH = '(?:january|february|march|april|may|june|july|august|september|october|november|december|' +
                'jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)';
  const HOUR_WORD = '(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon|midnight|\\d{1,2})';
  const CLOCK = '(?:\\d{1,2}(?:[:.]\\d{2})?\\s?(?:am|pm|a\\.m\\.|p\\.m\\.)|\\d{1,2}:\\d{2}|' +
                HOUR_WORD + '\\s+o\'?clock|(?:half|quarter)\\s+(?:past|to)\\s+' + HOUR_WORD + ')';

  // "8 may be the best" is not the eighth of May. A month that is also an
  // ordinary word counts only with a capital or with "8th".
  function realMonth(m) { return !/\b(?:may|march|mar)\b/.test(m) || /\d(?:st|nd|rd|th)/i.test(m); }

  // Each: [kind, regular expression, which group, an extra test, sub]. All
  // are global and case-blind.
  const PATTERNS = [
    // Web links, bare addresses, email addresses (and spelled-out ones).
    ['contact_detail', /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi, 0, null, 'web'],
    ['contact_detail', /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi, 0, null, 'email'],
    ['contact_detail', /\b[a-z0-9._-]+\s+(?:at|\(at\)|\[at\])\s+[a-z0-9-]+\s+(?:dot|\(dot\)|\[dot\])\s+(?:com|co|org|net|uk|io|me)(?:\s+(?:dot)\s+uk)?\b/gi, 0, null, 'email'],
    ['contact_detail', /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|co\.uk|org\.uk|org|net|io|app|info|biz|uk|xyz|dev)\b(?:\/[^\s]*)?/gi, 0, null, 'web'],
    // Handles.
    ['contact_detail', /(?:^|[^a-z0-9._%+-])(@[a-z0-9_.]{2,})/gi, 1, null, 'web'],
    ['contact_detail', /\b(?:insta|instagram|ig|snap|snapchat|tiktok|twitter|telegram|discord|whatsapp|kik|skype)\s*[:=-]\s*@?[a-z0-9_.]{2,}/gi, 0, null, 'web'],
    // Telephone numbers: seven or more digits, however they are spaced; and
    // any run of five or more digits; and digits spelled out.
    ['contact_detail', /\+?\(?\d[\d \t().-]{5,}\d/g, 0,
      (m) => m.replace(/\D/g, '').length >= 7 && !/^\d{4}\s*-\s*\d{4}$/.test(m), 'phone'],   // not a span of years
    ['contact_detail', /\d{5,}/g, 0, null, 'number'],
    ['contact_detail', new RegExp('\\b' + NUMBER_WORD + '(?:[\\s,-]+' + NUMBER_WORD + '){4,}\\b', 'gi'), 0, null, 'phone'],
    // UK postcodes; a house number with a street word.
    ['contact_detail', /\b[a-z]{1,2}\d[a-z\d]?\s*\d[a-z]{2}\b/gi, 0, null, 'postcode'],
    ['place_or_organisation', /\b\d{1,4}[a-z]?\s+(?:[a-z'-]+\s+){1,3}(?:road|street|avenue|lane|close|crescent|drive|terrace|gardens|way|rd|st|ave)\b/gi],
    // Clock times and meeting dates.
    ['clock_time', new RegExp('\\b(?:at\\s+)?' + CLOCK + '(?!\\w)', 'gi')],
    ['clock_time', new RegExp('\\b(?:on\\s+)?' + DAY + '\\s+(?:at|around|about)\\s+' + HOUR_WORD + '\\b', 'gi')],
    ['clock_time', new RegExp('\\b(?:tomorrow|tonight|today)\\s+(?:at|around|about)\\s+' + HOUR_WORD + '\\b', 'gi')],
    ['clock_time', new RegExp('\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?' + MONTH + '\\b(?:\\s+\\d{4})?', 'gi'), 0, realMonth],
    ['clock_time', new RegExp('\\b' + MONTH + '\\s+\\d{1,2}(?:st|nd|rd|th)?\\b(?:,?\\s+\\d{4})?', 'gi'), 0, realMonth],
    ['clock_time', /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g],
    // Saying who or where you are. The phrase goes, and up to three words
    // after it, stopping at the end of a clause.
    ['identity_phrase', /\b(?:my name is|my name's|i'm called|i am called|my address(?: is)?|my (?:phone |mobile )?number(?: is)?|my email(?: address)?(?: is)?|dm me|message me on|text me on|add me on|find me on|follow me on)(?:[ \t]+[^\s.,;:!?]+){0,3}/gi],
    // Hidden text and tricks.
    ['hidden_text', /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]+/g],
    ['hidden_text', /(.)\1{9,}/g],
    ['hidden_text', /[^\s]{41,}/g],
    // A word that mixes the Latin alphabet with look-alike letters from another.
    ['hidden_text', /[a-z]*(?:[a-z][\u0370-\u03FF\u0400-\u04FF]|[\u0370-\u03FF\u0400-\u04FF][a-z])[a-z\u0370-\u03FF\u0400-\u04FF]*/gi],
    // Characters outside the set a response may contain (see NOT_ALLOWED).
    ['other_script', NOT_ALLOWED],
  ];

  // "I live in Leeds", "I work at Tesco", "I'm from Preston": the phrase is
  // only identifying when a name or a number follows it ("I live in hope" is
  // not), so it is matched here and decided in code.
  const WHERE_PHRASE = /\b(?:i live (?:in|at|on|near)|i work (?:at|for|in)|i teach at|i study at|i'm from|i am from|i come from)[ \t]+((?:the |a |an )?)([^\s.,;:!?]+)/gi;

  // The words of ORG_WORDS that make a place and not an organisation.
  const STREET_WORD = /^(?:road|street|avenue|lane|close|crescent|drive|station)$/;

  const WORD = /[A-Za-z\u00C0-\u024F][A-Za-z\u00C0-\u024F'\u2019-]*/g;

  // ── Helpers ──────────────────────────────────────────────────────────────

  // The same text on the page and on the server.
  //   - Look-alikes are folded to their plain forms (Unicode's NFKC): full-
  //     width and styled letters and digits become ordinary ones, and each
  //     accented letter has one form.
  //   - One kind of line ending; a tab becomes a space.
  //   - Control characters and broken characters (half of a pair, which is
  //     what text that is not well formed looks like here) are dropped. The
  //     page never produces these; a hand-made request can.
  //   - No space at either end.
  function normalise(text) {
    let s = String(text == null ? '' : text);
    s = wellFormed(s);
    if (s.normalize) s = s.normalize('NFKC');
    return s.replace(/\r\n?/g, '\n').replace(/\t/g, ' ')
            .replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F\uFFFD\uFFFE\uFFFF]/g, '')
            .trim();
  }

  // Drop any half of a surrogate pair that has lost its other half. (Written
  // as a loop: the regular expression for it needs a feature older iPhones
  // lack, and would stop this whole file loading there.)
  function wellFormed(s) {
    let out = '';
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c >= 0xD800 && c <= 0xDBFF) {
        const d = s.charCodeAt(i + 1);
        if (d >= 0xDC00 && d <= 0xDFFF) { out += s[i] + s[i + 1]; i++; }
      } else if (!(c >= 0xDC00 && c <= 0xDFFF)) {
        out += s[i];
      }
    }
    return out;
  }

  function isUpper(ch) { return ch !== ch.toLowerCase() && ch === ch.toUpperCase(); }
  function allCaps(w) { return w.length > 1 && w === w.toUpperCase() && w !== w.toLowerCase(); }

  // The word without a possessive ending, lower case, plain apostrophe.
  function bare(w) {
    return w.replace(/\u2019/g, "'").replace(/'s$/i, '').replace(/'$/, '').toLowerCase();
  }
  function title(w) { return w.charAt(0).toUpperCase() + w.slice(1); }

  function allowed(allow, w) {
    if (!allow) return false;
    const plain = w.replace(/\u2019/g, "'");
    const noS = plain.replace(/'s$/i, '').replace(/'$/, '');
    const low = noS.toLowerCase();
    return allow.has(plain) || allow.has(noS) || allow.has(title(low));
  }

  // Is the word starting at `at` the first word of a sentence or a line?
  function startsSentence(text, at) {
    let i = at - 1;
    // The first word inside quotation marks or brackets counts as a start.
    if (i >= 0 && /["\u2018\u201C(\[]/.test(text[i])) return true;
    while (i >= 0 && /['*_-]/.test(text[i])) i--;
    let sawNewline = false;
    while (i >= 0 && /\s/.test(text[i])) { if (text[i] === '\n') sawNewline = true; i--; }
    if (i < 0 || sawNewline) return true;
    return /[.!?:;\u2026]/.test(text[i]) || /["'\u2019\u201D)]/.test(text[i]) && i > 0 && /[.!?]/.test(text[i - 1]);
  }

  // ── The check ────────────────────────────────────────────────────────────

  function findAll(text, allow, labels) {
    // Labels already in the text (the server's second pass) are blanked out
    // for the search, so nothing is looked for inside one, and come back as
    // finds of their own at the end.
    const kept = [];
    if (labels) {
      LABEL_RE.lastIndex = 0;
      let lm;
      while ((lm = LABEL_RE.exec(text)) !== null) kept.push({ start: lm.index, end: lm.index + lm[0].length, kind: 'label' });
      // (Space and comma by turns: a run of one character would itself
      // be taken for hidden text, and a comma is something no pattern
      // reaches across.)
      kept.forEach((k) => {
        let blank = '';
        for (let i = k.start; i < k.end; i++) blank += (i % 2) ? ',' : ' ';
        text = text.slice(0, k.start) + blank + text.slice(k.end);
      });
    }
    const finds = [];
    const add = (start, end, kind, sub) => {
      if (end > start) finds.push(sub ? { start, end, kind, sub } : { start, end, kind });
    };

    PATTERNS.forEach((p) => {
      const kind = p[0], re = p[1], group = p[2] || 0, ok = p[3], sub = p[4];
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text)) !== null) {
        if (m[0] === '') { re.lastIndex++; continue; }
        const str = m[group];
        if (ok && !ok(str)) continue;
        const start = m.index + m[0].indexOf(str);
        add(start, start + str.length, kind, sub);
      }
    });

    // The words, one at a time.
    const list = [];
    WORD.lastIndex = 0;
    let m;
    while ((m = WORD.exec(text)) !== null) list.push({ w: m[0], at: m.index });

    const shoutedAt = (j) => {
      const n = list[j], p = list[j - 1], x = list[j + 1];
      return !!n && allCaps(n.w) && ((p && allCaps(p.w)) || (x && allCaps(x.w)));
    };
    // givenAt(j): is word j a first name? unknownAt(j): a capitalised word in
    // mid-sentence that BD's texts do not contain, which may be a surname.
    const givenAt = (j) => {
      const n = list[j];
      if (!n) return false;
      const nl = bare(n.w);
      if (!nl || ORDINARY_CAPS[nl] || allowed(allow, n.w)) return false;
      if (NAMES[nl] === true) return true;
      return NAME_WORDS[nl] === true && isUpper(n.w.charAt(0)) && !shoutedAt(j) && !startsSentence(text, n.at);
    };
    const unknownAt = (j) => {
      const n = list[j];
      if (!n) return false;
      const nl = bare(n.w);
      return !!nl && isUpper(n.w.charAt(0)) && !ORDINARY_CAPS[nl] && !allowed(allow, n.w) &&
             !shoutedAt(j) && !startsSentence(text, n.at);
    };
    // nameyAt(j, i): is word j a name standing right beside word i (one space between)?
    const nameyAt = (j, i) => {
      const a = list[Math.min(i, j)], b = list[Math.max(i, j)];
      if (!a || !b || j < 0 || text.slice(a.at + a.w.length, b.at) !== ' ') return false;
      return givenAt(j) || unknownAt(j);
    };

    list.forEach((t, i) => {
      const w = t.w, low = bare(w);
      if (!low) return;
      const cap = isUpper(w.charAt(0));
      const sureName = NAMES[low] === true, surePlace = PLACES[low] === true;
      if (allowed(allow, w)) {
        // A name from BD's own texts stays, UNLESS it is a listed given name
        // or place (not just any capitalised word: "After", "The") right beside a
        // name that is going ("Margaret Okonkwo-Reyes", where BD's texts
        // have a Margaret): then it is part of that person's name. It must
        // be caught here, because the later layers see only "[name]" beside
        // it and cannot tell.
        const beside = (j, gapFrom, gapTo) => {
          const n = list[j];
          if (!n || text.slice(gapFrom, gapTo) !== ' ') return false;
          const nl = bare(n.w);
          if (!isUpper(n.w.charAt(0)) || allowed(allow, n.w) || ORDINARY_CAPS[nl]) return false;
          return NAMES[nl] === true || PLACES[nl] === true || !startsSentence(text, n.at);
        };
        if (cap && (sureName || surePlace) &&
            (beside(i + 1, t.at + w.length, list[i + 1] ? list[i + 1].at : 0) ||
             beside(i - 1, list[i - 1] ? list[i - 1].at + list[i - 1].w.length : 0, t.at))) {
          add(t.at, t.at + w.length, 'name_listed');
        }
        return;
      }

      // A FIRST NAME (a listed one in any case; a name that is also a word,
      // with its capital, in mid-sentence) goes only when a name stands
      // right beside it: "Janet Smith", "Smith Janet", "Mary Jane". Alone it
      // stays (the author, 2026-12-22).
      if (givenAt(i)) {
        if (nameyAt(i - 1, i) || nameyAt(i + 1, i)) add(t.at, t.at + w.length, 'name_listed');
        return;
      }
      if (!cap) {                                   // lower case: only the sure places
        if (surePlace) add(t.at, t.at + w.length, 'place_or_organisation');
        return;
      }
      if (ORDINARY_CAPS[low]) return;

      // SHOUTING ("THIS IS WONDERFUL") is not a run of names: a word in
      // capitals beside another is judged by the sure lists only.
      if (shoutedAt(i) || startsSentence(text, t.at)) {
        if (surePlace) add(t.at, t.at + w.length, 'place_or_organisation');
        return;
      }
      // A capital in mid-sentence, on a word BD's texts do not contain.
      const kind = sureName ? 'name_listed'
        : (surePlace || ORG_WORDS[low]) ? 'place_or_organisation'
        : 'unknown_capitalised_word';
      add(t.at, t.at + w.length, kind, (!sureName && !surePlace && ORG_WORDS[low] && !STREET_WORD.test(low)) ? 'organisation' : undefined);
    });

    // "I live in ‹somewhere›".
    WHERE_PHRASE.lastIndex = 0;
    while ((m = WHERE_PHRASE.exec(text)) !== null) {
      const head = m[2], low = bare(head);
      const names = /^\d/.test(head) || NAMES[low] || PLACES[low] ||
                    (isUpper(head.charAt(0)) && !ORDINARY_CAPS[low] && !allowed(allow, head));
      if (names) add(m.index, m.index + m[0].length, 'identity_phrase');
    }

    // The reader's own square brackets, wherever no other find has taken
    // them ("name [at] site [dot] com" goes whole, as an email address).
    const out = merge(text, finds);
    const inside = (i) => out.some((f) => f.start <= i && i < f.end);
    const brackets = [];
    for (let i = 0; i < text.length; i++) {
      if ((text[i] === '[' || text[i] === ']') && !inside(i)) brackets.push({ start: i, end: i + 1, kind: 'typed_bracket' });
    }
    return out.concat(brackets, kept).sort((a, b) => a.start - b.start);
  }

  // Put the finds in order and join any that overlap or touch. Two NAMES
  // parted only by a single space are joined too ("Sarah Whitcombe" is one
  // stretch, not two); other kinds are not, or a sentence with several finds
  // in it would be swallowed whole.
  function merge(text, finds) {
    finds.sort((a, b) => a.start - b.start || b.end - a.end);
    const out = [];
    finds.forEach((f) => {
      const last = out[out.length - 1];
      const namey = (k) => k === 'name_listed' || k === 'unknown_capitalised_word' ||
                           k === 'place_or_organisation' || k === 'other_script';
      if (last && (f.start <= last.end ||
          (f.start === last.end + 1 && text[last.end] === ' ' && namey(f.kind) && namey(last.kind)))) {
        if (f.end > last.end) last.end = f.end;
        // "Whitcombe Sarah", "Hallam University": a word BD does not know
        // before a listed name, a place or an organisation is part of it.
        if (last.kind === 'unknown_capitalised_word' &&
            (f.kind === 'name_listed' || f.kind === 'place_or_organisation')) {
          last.kind = f.kind;
          if (f.sub) last.sub = f.sub; else delete last.sub;
        }
      } else {
        out.push(f.sub ? { start: f.start, end: f.end, kind: f.kind, sub: f.sub }
                       : { start: f.start, end: f.end, kind: f.kind });
      }
    });
    return out;
  }

  // THE LABELS. What stands in place of a removed stretch: the plain noun
  // for what was there, in square brackets, and nothing of the stretch
  // itself (no first letter, no length). Keyed by a find's kind, or by
  // "kind/sub" where a find says more closely what it is. Stages 2 and 3
  // (response_stages/) give kinds beginning "model_".
  const LABELS = {
    'name_listed': '[person]', 'model_person': '[person]', 'model_nickname': '[person]',
    'unknown_capitalised_word': '[name]',
    'place_or_organisation': '[place]', 'model_place': '[place]', 'model_address': '[place]',
    'place_or_organisation/organisation': '[organisation]', 'model_organisation': '[organisation]',
    'contact_detail': '[contact detail]', 'model_contact': '[contact detail]',
    'contact_detail/email': '[email]', 'contact_detail/phone': '[phone number]',
    'contact_detail/web': '[web address]', 'contact_detail/postcode': '[postcode]',
    'contact_detail/number': '[number]',
    'clock_time': '[time]',
    'identity_phrase': '[identifying detail]', 'model_indirect': '[identifying detail]',
    'model_indirect/meeting': '[meeting details]',
  };
  const OTHER_LABEL = '[removed]';
  // Labels that say least. Where two finds cover the same words and are the
  // same length, the one that says more is used.
  const VAGUE = { '[name]': true, '[removed]': true, '[contact detail]': true };
  const NAMED = { '[person]': true, '[place]': true, '[organisation]': true };
  const ALL_LABELS = Object.keys(LABELS).map((k) => LABELS[k]).concat(OTHER_LABEL)
    .filter((l, i, a) => a.indexOf(l) === i);

  const LABEL_RE = new RegExp(ALL_LABELS.map((l) => l.replace(/[\[\]]/g, '\\$&')).join('|'), 'g');

  // labelOf(text, find): the label for one find, or '' for a find that
  // leaves nothing behind (a reader's own bracket; invisible characters).
  function labelOf(text, f) {
    if (f.kind === 'typed_bracket') return '';
    if (f.kind === 'label') {             // a label already in the text stays as it is
      const was = text.slice(f.start, f.end);
      return ALL_LABELS.indexOf(was) >= 0 ? was : OTHER_LABEL;
    }
    if (f.kind === 'hidden_text' && !/[A-Za-z0-9]/.test(text.slice(f.start, f.end))) return '';
    return (f.sub && LABELS[f.kind + '/' + f.sub]) || LABELS[f.kind] || OTHER_LABEL;
  }

  // spans(text, finds): the removed stretches of `text`, joined up.
  //   text    the response after normalise().
  //   finds   [{ start, end, kind, sub? }], positions in `text`, in any
  //           order; they may overlap (the finds of several stages together).
  // Returns [{ start, end, label }], in order, not overlapping. `label` is
  // '' for a stretch that leaves nothing behind.
  //   - Finds that overlap are one stretch. Its label is that of the longest
  //     find in it ("the old pub by the Spar", found whole by stage 3, is
  //     [meeting details] and not the [name] stage 1 gave to "Spar").
  //   - Stretches with the same label and nothing but spaces between them
  //     are one ("Janet Smith" is one [person]). So are a [name] and a
  //     [person], [place] or [organisation] beside it: the unknown word is
  //     part of that name. Other different labels stay apart.
  function spans(text, finds) {
    const list = (Array.isArray(finds) ? finds : [])
      .filter((f) => f && Number.isInteger(f.start) && Number.isInteger(f.end) &&
                     f.start >= 0 && f.end > f.start && f.end <= text.length)
      .slice().sort((a, b) => a.start - b.start || b.end - a.end);
    const groups = [];
    list.forEach((f) => {
      const label = labelOf(text, f), len = f.end - f.start;
      const rank = label === '' ? 0 : VAGUE[label] ? 1 : 2;
      const g = groups[groups.length - 1];
      if (g && f.start < g.end) {
        if (f.end > g.end) g.end = f.end;
        if (len > g.len || (len === g.len && rank > g.rank)) { g.label = label; g.len = len; g.rank = rank; }
      } else {
        groups.push({ start: f.start, end: f.end, label, len, rank });
      }
    });
    const out = [];
    groups.forEach((g) => {
      const last = out[out.length - 1];
      const beside = last && g.label && last.label && !text.slice(last.end, g.start).trim();
      if (beside && last.label === g.label) last.end = g.end;
      else if (beside && last.label === '[name]' && NAMED[g.label]) { last.end = g.end; last.label = g.label; }
      else if (beside && g.label === '[name]' && NAMED[last.label]) last.end = g.end;
      else out.push({ start: g.start, end: g.end, label: g.label });
    });
    return out;
  }

  // render(text, finds): `text` with each removed stretch replaced by its
  // label. Arguments as for spans().
  function render(text, finds) {
    let out = '', at = 0;
    spans(text, finds).forEach((s) => {
      out += text.slice(at, s.start) + s.label;
      at = s.end;
    });
    return out + text.slice(at);
  }

  function check(text, allow, opts) {
    const min = (opts && Number.isInteger(opts.minChars)) ? opts.minChars : 20;
    const finds = findAll(text, allow || null, !!(opts && opts.labels));

    let composite = '', rest = '', at = 0;
    // How many characters are outside the set a response may contain. Counted
    // on the text itself, since a find of another kind may have swallowed some.
    const foreign = Array.from((text.match(NOT_ALLOWED) || []).join('')).length;
    finds.forEach((f) => {
      const before = text.slice(at, f.start), hit = text.slice(f.start, f.end);

      composite += before + '***' + hit + '***';
      rest      += before + ' ';
      at = f.end;
    });
    composite += text.slice(at);
    rest      += text.slice(at);
    const stripped = render(text, finds);
    const left = rest.replace(/\s+/g, ' ').trim().length;

    // MOSTLY NOT WORDS: of what is left once the finds are out, fewer than
    // six in ten of the characters that are not spaces are letters. Nothing
    // can be read in it, so nothing is sent.
    const solid = rest.replace(/\s/g, '');
    const letters = (solid.match(/[A-Za-z\u00C0-\u024F]/g) || []).length;
    let refuse = null;
    // NOT IN ENGLISH: more than half of it is in characters we cannot check,
    // or too little is left once they are out.
    const all = Array.from(text.replace(/\s/g, '')).length;
    if (foreign > 0 && (foreign * 2 > all || left < min)) refuse = 'not_english';
    else if (solid.length >= min && letters / solid.length < 0.6) refuse = 'hidden_text';
    else if (finds.length && left < min) refuse = 'stripped_too_short';

    return { refuse, finds, stripped, composite, left };
  }

  // How many finds of each kind: { name_listed: 2, … }. Numbers only; this is
  // what a decision record keeps. A label that arrived in the text is counted
  // under the label itself ("[person]": 2) when `text` is given.
  function countKinds(finds, text) {
    const o = {};
    finds.forEach((f) => {
      const k = (f.kind === 'label' && typeof text === 'string') ? labelOf(text, f) : f.kind;
      o[k] = (o[k] || 0) + 1;
    });
    return o;
  }

  // The capitalised words of a piece of BD's own text, for the allow-list.
  // Lines that are directives (%%bd_…) are not prose and are skipped.
  function capitalisedWords(text, into) {
    const set = into || new Set();
    String(text || '').split('\n').forEach((line) => {
      if (/^\s*%%/.test(line)) return;
      WORD.lastIndex = 0;
      let m;
      while ((m = WORD.exec(line)) !== null) {
        const w = m[0].replace(/\u2019/g, "'").replace(/'s$/i, '').replace(/'$/, '');
        if (w && isUpper(w.charAt(0))) set.add(allCaps(w) ? title(w.toLowerCase()) : w);
      }
    });
    return set;
  }

  // ── WORDS A LOCAL MODEL MAY LOOK AT AGAIN (the author, 2026-12-23) ───────
  // A capitalised word BD's texts do not contain is taken out, so "Thales"
  // went with every private name. The author's decision: the page may send
  // such a word to BD's own server, where a LOCAL model reads it in its
  // sentence and puts back the ones that are plainly figures of public
  // knowledge (response_stages/name_judge.js). His limits:
  //   - only a SINGLE word standing alone ("most such figures get only 1").
  //     Two names side by side are a person's full name and stay out;
  //   - except full names on the list below ("Carl Friedrich Gauss").
  // Nothing else that is taken out (numbers, addresses, listed names,
  // places) is ever sent. The outside service never sees a word the local
  // model did not put back.
  //
  // FULL_NAMES: well-known figures usually written with more than one name.
  // Lower case, one space between words. Add to it as needed.
  const FULL_NAMES = words2([
    'carl friedrich gauss', 'william shakespeare', 'thomas hardy', 'william blake', 'john keats',
    'emily dickinson', 'william wordsworth', 'samuel taylor coleridge', 'percy bysshe shelley',
    'gerard manley hopkins', 'walt whitman', 'john donne', 'john milton', 'geoffrey chaucer',
    'isaac newton', 'albert einstein', 'charles darwin', 'marcus aurelius', 'julius caesar',
    'alexander the great', 'leonardo da vinci', 'johann sebastian bach', 'ludwig van beethoven',
    'wolfgang amadeus mozart', 'carl jung', 'sigmund freud', 'immanuel kant', 'friedrich nietzsche',
    'lao tzu', 'chuang tzu', 'james legge', 'ursula le guin', 'jane austen', 'charles dickens',
    'george eliot', 'virginia woolf', 'james joyce', 'emily bronte', 'charlotte bronte',
    'hans christian andersen', 'ralph waldo emerson', 'henry david thoreau', 'william james',
    'bertrand russell', 'ludwig wittgenstein', 'rene descartes', 'blaise pascal', 'galileo galilei',
  ]);
  // KNOWN_NAMES: single names that are ALWAYS left in, without asking any
  // model (the author, 2026-12-23: "Put Zeno in the list", after the name
  // reader left it as a label once). The server adds them to the words
  // BD's own texts contain, so every part leaves them in. With their
  // capitals. A private person of the same name is left in too: that is
  // the price of a list, so keep it to names hardly anyone bears today.
  const KNOWN_NAMES = ['Zeno'];
  function words2(list) { const o = Object.create(null); list.forEach((w) => { o[w] = true; }); return o; }
  const HELD_MAX = 5;                      // the most words of one response a model looks at again
  const HELD_WORD = /^[A-Za-z\u00C0-\u024F][A-Za-z\u00C0-\u024F'\u2019-]{1,29}$/;
  function fullName(s) { return FULL_NAMES[String(s || '').replace(/\u2019/g, "'").replace(/\s+/g, ' ').trim().toLowerCase()] === true; }
  // heldWord(word, label): may this removed stretch, which left `label`, be
  // looked at again? A single capitalised word that left [name], or a full
  // name on the list that left [name] or [person].
  function heldWord(word, label) {
    if (typeof word !== 'string') return false;
    if (label === '[name]' && HELD_WORD.test(word) && isUpper(word.charAt(0))) return true;
    return (label === '[name]' || label === '[person]') && word.length <= 60 && fullName(word);
  }
  // held(text, finds): the removed words of `text` that may be looked at
  // again. Arguments as for spans().
  // Returns [{ at, word }], at most HELD_MAX, in order: `word` is what was
  // typed, `at` where its label starts in render(text, finds).
  function held(text, finds) {
    const out = [];
    let shift = 0;                         // how far the rendered text has moved from `text`
    spans(text, finds).forEach((sp) => {
      const word = text.slice(sp.start, sp.end);
      if (out.length < HELD_MAX && heldWord(word, sp.label)) out.push({ at: sp.start + shift, word });
      shift += sp.label.length - (sp.end - sp.start);
    });
    return out;
  }
  // checkedHeld(stripped, list): the server's check of what a page sent as
  // held(). Returns the entries that are in order: a list of at most
  // HELD_MAX { at, word }, ascending, each sitting on a label in `stripped`
  // that heldWord() accepts. Anything out of order: an empty list, so
  // nothing is put back.
  function checkedHeld(stripped, list) {
    if (typeof stripped !== 'string' || !Array.isArray(list) || list.length > HELD_MAX) return [];
    const out = [];
    let after = 0;
    for (let i = 0; i < list.length; i++) {
      const h = list[i];
      if (!h || !Number.isInteger(h.at) || h.at < after || typeof h.word !== 'string') return [];
      const label = stripped.startsWith('[name]', h.at) ? '[name]' : stripped.startsWith('[person]', h.at) ? '[person]' : '';
      if (!label || !heldWord(h.word, label)) return [];
      out.push({ at: h.at, word: h.word, label });
      after = h.at + label.length;
    }
    return out;
  }
  // putBack(stripped, list, keep): `stripped` with the label of each entry
  // of `list` (from checkedHeld) for which keep[i] is true replaced by its
  // word. Returns { text, words }: the new text, and the single words put
  // back (a full name gives each of its words).
  function putBack(stripped, list, keep) {
    let text = stripped;
    const back = [];
    for (let i = list.length - 1; i >= 0; i--) {
      if (!keep || keep[i] !== true) continue;
      const h = list[i];
      text = text.slice(0, h.at) + h.word + text.slice(h.at + h.label.length);
      h.word.split(/\s+/).forEach((w) => { if (w) back.push(w); });
    }
    return { text, words: back };
  }

  // ordinaryCap(word): is this one of the capitalised words that are never a
  // private name (ORDINARY_CAPS: days, months, "English", "Google")? Any case.
  // firstName(word): is this a first name on the lists (any case)? For the
  // server's small model, which leaves a first name alone as this file does.
  function firstName(w) { const b = bare(String(w || '')); return NAMES[b] === true || NAME_WORDS[b] === true; }
  function ordinaryCap(w) { return ORDINARY_CAPS[bare(String(w || ''))] === true; }

  const api = { VERSION, KINDS, LABELS: ALL_LABELS, ordinaryCap, firstName, normalise, check, render, spans, labelOf, countKinds, capitalisedWords,
                held, heldWord, checkedHeld, putBack, HELD_MAX, KNOWN_NAMES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BD_RESPONSE_CHECKS = api;
})(typeof window !== 'undefined' ? window : this);
