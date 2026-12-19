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
    // The limits the box shows. The server holds its own copy of these in its
    // settings when sending is built; these two are only what the page says.
    MIN_CHARS: 20,
    MAX_CHARS: 5000,     // the author, 2026-12-19: 600 was too short

    // The brief's wording, less one sentence: "Keep it short." was taken out
    // on 2026-12-19 with the author's agreement, when the limit went from 600
    // characters to 5,000.
    GUIDANCE:
      'A response is your comment on the text in front of you: what it stirs, ' +
      'questions or brings to mind. Respond to the text, not to another person. ' +
      'Leave out names, places and anything that could identify you or anyone ' +
      'else.',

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

      'Screening and rewriting use an outside AI service. Before it sees a ' +
      'response, checks on our own server look for anything that could ' +
      'identify you or another person, and a response that contains it is not ' +
      'sent on. Nothing about you or your device is sent.',

      'You are free to keep or share your own words elsewhere. If you do, ' +
      'others may connect them with you.',
    ],

    LABELS: {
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
    },

    // Fixed messages, by code.
    MESSAGES: {
      too_short:        'A response needs at least 20 characters.',
      too_long:         'A response can be up to 5,000 characters. This one is longer.',
      not_open:         'Sending is not open yet. Your draft is saved on this device.',
      could_not_send:   'This could not be sent. Your draft is saved on this device. Please try again later.',
    },

    // The wording for a code, or the generic one when the code is unknown.
    message: function (code) {
      return Object.prototype.hasOwnProperty.call(M.MESSAGES, code)
        ? M.MESSAGES[code] : M.MESSAGES.could_not_send;
    },
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = M;
  else root.BD_RESPONSE_MESSAGES = M;
})(typeof window !== 'undefined' ? window : this);
