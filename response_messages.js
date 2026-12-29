// EVERY WORD THE RESPONSE SYSTEM SHOWS A READER, in one file.
//
// Loaded by the page (a classic script, before viewer.js) and by the server
// (require), so a change of wording is made once. It will be read by a
// solicitor: keep it plain, and never write anything here that claims BD
// complies with, or is exempt from, any law.
//
// NONE OF THIS IS EVER VARIED FOR A PARTICULAR READER. The server sends a
// message CODE and nothing else; the page looks the wording up here. A code
// the page does not know is shown as `could_not_send`.
//
// 2026-12-19, increment 1: the guidance, the labels of the response box, and
// the messages the box can show before any sending exists.
(function (root) {
  'use strict';

  const M = {
    // The length limits, for the page and the server alike (the server reads
    // this file too), so they are written once.
    MIN_CHARS: 20,
    MAX_CHARS: 5000,     // the author, 2026-12-19: 600 was too short

    // The brief's wording, less one sentence: "Keep it short." was taken out
    // on 2026-12-19 with the author's agreement, when the limit went from 600
    // characters to 5,000. The last sentence was added on 2026-12-20, with
    // his agreement: the checks read English only.
    GUIDANCE:
      'A response is your comment on the text in front of you: what it stirs, ' +
      'questions or brings to mind. Respond to the text, not to another person. ' +
      'Leave out names, places and anything that could identify you or anyone ' +
      'else. At present we can only accept responses in English.',

    // Added at the author's request (2026-12-19): the window itself should
    // say that responses are checked for safety and become public domain. The
    // full notice, shown when Send is pressed, says both at length; this is
    // the short form, drawn from that notice's own words.
    // 2026-12-19, later: the author asked that it also say where the words
    // must come from. "Or already in the public domain" is there because a
    // passage brought in from another node is not the sender's own work.
    GUIDANCE_TERMS:
      'Every response is reviewed for safety before anything is published. ' +
      'What you send must be your own work, or already in the public domain. ' +
      'By sending, you release it into the public domain (CC0).',

    // THE NOTICE BEFORE SENDING. The brief's four paragraphs, with one
    // sentence added on 2026-12-19 at the author's request and approved by
    // him in the short form above: "What you send must be your own work, or
    // already in the public domain." Still to be read by a solicitor.
    NOTICE_HEADING: 'Before you send',
    NOTICE: [
      'Your response is a comment on this text. ButterflyDreaming will review ' +
      'it for safety and, if it is published, will reshape it into a new node ' +
      'under our own responsibility. A published node may later be removed. ' +
      'What you send must be your own work, or already in the public domain. ' +
      'By sending, you release your response into the public domain (CC0).',

      'We don\'t publish responses word for word. Reshaping them protects your ' +
      'anonymity, since writing style can identify a person, and prevents ' +
      'hidden messages being passed through the graph. Music and image ' +
      'settings are choices among variations we have designed.',

      // 2026-12-21: "a response that contains it is not sent on" was the
      // brief's wording from before the author chose stripping; it now says
      // what happens. "our own server looks for" and not "checks ... look
      // for": the author read "checks" as a verb ("it sees, it checks").
      // "looks for", not "finds": the checks cannot catch everything.
      // 2026-12-22, REWRITTEN at the author's request, to say what now
      // happens: the stripping is done first on the reader's own device and
      // then by BD's own AI, and only then may a cloud AI see the text. His
      // words: "we do our best to strip out any accidental id info before
      // transmitting to local ai and then possibly onto cloud AI. Cloud AI
      // works with heavily anonymised information." The paragraph does NOT
      // say that a first name on its own is left in (the author, 2026-12-22:
      // saying so would invite a reader who wants to be identified to run a
      // first name and surname together as one word).
      'Please don\'t include anything that identifies you or another person. ' +
      'We do our best to remove identifying details left in by accident: ' +
      'first on your own device, before your response is sent, and then on ' +
      'our own server, using our own AI. Your response may then go to a ' +
      'cloud AI service for review and rewriting. The cloud AI works only ' +
      'with this heavily anonymised text, and nothing about you or your ' +
      'device is sent to it. ' +
      'ButterflyDreaming keeps a private copy of your response, with ' +
      'identifying details removed, to improve how responses are reviewed.',

      'You are free to keep or share your own words elsewhere. If you do, ' +
      'others may connect them with you.',
    ],

    // WHAT HAPPENS AFTER SEND, AND HOW LONG (the author, 2026-12-29: "the
    // publishing process may take up to a minute typically while 5 (layers)
    // of checks and editing are performed"). Shown at the end of the notice
    // and again when the response has been received.
    SEND_TIMING:
      'After you send, your response goes through five layers of checking ' +
      'and editing. This typically takes up to a minute. If it is published, ' +
      'it appears under this text.',
    // A MEDIA RESPONSE. `kept`: the picture as the reader has set it goes
    // with the words (they are in Create). `words_only`: on a picture node
    // in Browse. `was_kept`: after sending.
    MEDIA: {
      kept:       'The picture or sound as you have set it now will be saved with your words.',
      words_only: 'Only your words will be sent. To save your own version of the picture or sound, choose Create, adjust it, and respond from there.',
      was_kept:   'Your settings went with it.',
      collage:    'Only your words will be sent. A collage cannot save its settings yet.',
    },

    LABELS: {
      // The curator only. His send is published like any reader's (the
      // author, 2026-12-29: "it just does it but sends me an email"); this
      // tick sends it to the response trial page to study, publishing nothing.
      to_trial:       'Send to the response trial page instead (nothing is published from here)',
      open_button:    'Respond',
      heading:        'Your response to:',
      placeholder:    'Write your response here',
      send:           'Send',
      close:          'Close',
      // The author's wording (2026-12-19): a plain statement of agreement at
      // the END of the notice, in place of a countdown, which "sounds a bit
      // like a space blast off".
      notice_confirm: 'I am happy with the conditions above. Send my response',
      // Shown only if a pause is set (timing.notice_pause_seconds above 0).
      // No numbers in it, for the same reason.
      notice_wait:    'Please take a moment to read the notice.',
      notice_back:    'Go back to my response',
      drafts_heading: 'Your drafts on this device',
      drafts_none:    'No drafts on this device.',
      draft_open:     'Open',
      draft_delete:   'Delete',
      draft_saved:    'Draft saved on this device.',
      draft_empty:    'Nothing leaves this device until you press Send.',
      draft_unsaved:  'This window cannot save drafts. Copy your words if you want to keep them.',
      // The tools above the box.
      bring:          'Bring in from card',
      bring_title:    'Put the words you have selected in a card into your response, or the whole card if nothing is selected',
      bring_done:     'Brought in. Draft saved on this device.',
      bring_nothing:  'There is nothing in the card to bring in.',
      mic_allow:      '🎤 Allow microphone',
      mic_ready:      '🎤 Hold to speak',
      mic_recording:  '🎤 Listening… release to finish',
      mic_processing: '🎤 Turning speech into words…',
      mic_error:      '🎤 Microphone not available. Press to try again',
      // Increment 3.
      send_wait:      'Send will be ready when you have had a little longer with the text.',
      sending:        'Sending…',
      sends_left:     'Sends left this visit:',
      // The curator's debugging view: shown only with the curation code.
      debug_heading:   'Curator view (only with the curation code)',
      debug_result:    'The server\'s result:',
      debug_stripped:  'As it is sent on:',
      debug_composite: 'With each stripped part marked:',
      // Increment 8: what became of the response (a code from the server).
      debug_outcome:   'What became of it:',
      debug_published: 'Published as a test node. Reload the page to see it on the graph:',
      // The curator's send, handed to the response trial page (2026-12-23).
      trial_taken:      'Curator: passed to the response trial page, where it is being tried. Nothing was sent to the server from here. Your words stay in this box.',
      trial_busy:       'Curator: the response trial page is still working on the last one. Nothing was sent. Try again when it has finished.',
      trial_no_code:    'Curator: the response trial page has no curation code entered. Nothing was sent.',
      trial_not_a_text: 'Curator: the response trial page does not offer this node. Nothing was sent.',
      // No trial page answered (2026-12-26): the words wait in this browser for it.
      trial_open:       'Curator: the response trial page is not open in this browser, or is not following BD. Nothing was sent to the server. Your words are waiting for it and will be tried when it opens:',
      trial_open_link:  'Open the response trial page',
      trial_settings:   'The settings now showing in the module went with it.',
      trial_old:        'Curator: the response trial page took your words but NOT the settings, because it is an old copy of the page. Reload the response trial page, then press Send here again.',
    },

    // WHAT THE CHECKS FOUND (increment 3, 2026-12-20). Shown under the box as
    // the reader types. Found parts are TAKEN OUT, not refused (the author,
    // 2026-12-19): each becomes a label in square brackets that says what
    // kind of thing it was, such as [person] (2026-12-22).
    FINDS_HEADING: 'Before this is sent, these will be taken out. A label such as [person] is put in their place:',
    FINDS: {
      contact_detail:           'a phone number, an email address, a web link or a handle',
      clock_time:               'a time or a date',
      name_listed:              'a person\'s name',
      place_or_organisation:    'the name of a place, a school, a workplace or an organisation',
      identity_phrase:          'words that tell us who or where you are',
      unknown_capitalised_word: 'a word we don\'t recognise, which may be a name',
      hidden_text:              'characters or patterns we can\'t accept',
      typed_bracket:            'square brackets (the words inside them stay)',
      label:                    'a label put in by these checks',
      other_script:             'characters from other alphabets, or symbols, which we can\'t check yet',
    },
    FINDS_NOTE: 'Names that appear in ButterflyDreaming\'s own texts are left in.',
    PREVIEW_HEADING: 'Your response as it will be sent:',

    // Shown when a response has been received: two paragraphs. The last
    // sentence of the first is the author's (2026-12-20), in place of "You
    // won't hear from us about this one.
    RECEIVED: [
      'Thank you. We have received your response. We read every response, and ' +
      'we publish only some, reshaped in our own words. For legal reasons we ' +
      'cannot reply to you about your response, other than by publishing it ' +
      'after editing.',

      'If anything here has troubled you, support is available: in the UK, ' +
      'Samaritans on 116 123; elsewhere, Befrienders Worldwide.',
    ],

    // Fixed messages, by code.
    MESSAGES: {
      too_short:        'A response needs at least 20 characters.',
      too_long:         'A response can be up to 5,000 characters. This one is longer.',
      not_open:         'Sending is not open yet. Your draft is saved on this device.',
      setting_not_permitted: 'The settings you have made could not be accepted. Change them, or respond from Browse to send your words alone. Your draft is saved on this device.',
      could_not_send:   'This could not be sent. Your draft is saved on this device. Please try again later.',
      // Increment 3.
      received:           'Thank you. We have received your response.',
      too_soon:           'Please take a little longer with the text. Send will be ready shortly.',
      stripped_too_short: 'Once those parts are taken out, fewer than 20 characters are left. Please add to your response.',
      not_english:        'At present we can only accept responses in English. Your draft is saved on this device.',
      hidden_text:        'This contains characters or patterns we can\'t accept. Please retype it in plain words.',
      limit_session:      'You have used all your sends for this visit.',
      limit_network:      'The limit for today has been reached from this network. Please come back tomorrow.',
      limit_system:       'Sending is paused for everyone at the moment. Your draft is saved on this device. Please try again later.',
      limit_node:         'There are enough responses waiting on this text for now. Your draft is saved on this device.',
      duplicate:          'We already have this response.',
    },

    // THE LINE ABOVE A PUBLISHED RESPONSE (increment 8). {date} is the day it
    // was published, {address} is COMPLAINT_ADDRESS, {node} is the node's own
    // address. The node's one-sentence note is shown between the two.
    HEADER: {
      published: 'Published by ButterflyDreaming on {date}.',
      // Under a seed text, which has no publishing date stored (2026-12-24).
      published_undated: 'Published by ButterflyDreaming.',
      // 2026-12-24 (the author): "report", not "tell us about", which
      // readers could take for the way to respond to a text.
      tell:      'To report this node, write to {address} and quote {node}.',
    },
    // Where a reader writes to about a published node. The author agreed on
    // 2026-12-20 to its being shown here.
    COMPLAINT_ADDRESS: 'wrcstewart@yahoo.co.uk',

    // The wording for a code, or the generic one when the code is unknown.
    message: function (code) {
      return Object.prototype.hasOwnProperty.call(M.MESSAGES, code)
        ? M.MESSAGES[code] : M.MESSAGES.could_not_send;
    },
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = M;
  else root.BD_RESPONSE_MESSAGES = M;
})(typeof window !== 'undefined' ? window : this);
