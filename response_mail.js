// EMAIL TO THE CURATOR: "a response is waiting for your decision".
//
// 2026-12-21, increment 7. The author asked to be told by email of every
// referral, "probably all to start with", at the same address he already
// uses, "otherwise I might miss it".
//
// THE EMAIL CARRIES NO RESPONSE TEXT (decided with him). It says that one is
// waiting, how many are waiting, and gives the address of the referral page.
// A reader's words in a mailbox would be kept there indefinitely, in a place
// BD does not control. So `notify` is given a NUMBER and nothing else, and
// there is no way to hand it words.
//
// The account's details come from the private settings file (the `mail`
// group in response_settings.js). The password is never logged, and neither
// is an address.
//
//   createMailer(mail, opts)
//     mail   the frozen `mail` settings: { enabled, host, port, user, pass, to }.
//     opts.transport  a ready transport with sendMail(message), for tests.
//     opts.pageUrl    the referral page's address, for the message.
//     opts.now        a function returning a Date, for tests (default: now).
//   returns { enabled, notify }
//
//   notify(waiting)  returns a promise of true (sent) or false (off, or it
//     failed). It never rejects: a mail that cannot be sent must not stop a
//     referral, which is safe in its file either way.
//     waiting  how many referrals are waiting, a whole number.
'use strict';

const SUBJECT = 'ButterflyDreaming: a response is waiting for your decision';

// sentLine(when): the "Sent:" line of the message, e.g.
// "Sent: 21 December 2026, 14:58 (UK time)". Added 2026-12-21 at the author's
// request ("belt and braces"): a mail app shows when the message ARRIVED on
// that device, which on a phone that fetches every 15 minutes is not when BD
// sent it.
//   when  a Date; anything else means now.
function sentLine(when) {
  const d = when instanceof Date && !isNaN(when) ? when : new Date();
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', day: 'numeric', month: 'long', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false });
  const p = {};
  for (const part of f.formatToParts(d)) p[part.type] = part.value;
  return 'Sent: ' + p.day + ' ' + p.month + ' ' + p.year + ', ' +
         p.hour + ':' + p.minute + ' (UK time)';
}

//   bodyFor(waiting, pageUrl, when)
//     waiting  how many referrals are waiting (less than 1 is shown as 1).
//     pageUrl  the referral page's address.
//     when     a Date for the "Sent:" line; left out means now.
function bodyFor(waiting, pageUrl, when) {
  const n = Number.isInteger(waiting) && waiting > 0 ? waiting : 1;
  return [
    'A response has been set aside for you to decide.',
    '',
    sentLine(when),
    'Waiting now: ' + n,
    '',
    'To read and decide: ' + pageUrl,
    '',
    'This message holds no part of any response.',
    '',
  ].join('\n');
}

function createMailer(mail, opts) {
  const o = opts || {};
  // The viewer is served at butterflydreaming.NET (and graph.virtualfictions.uk).
  // butterflydreaming.org is the landing page and has no /referrals: a link
  // there gives "not found" (checked 2026-12-21).
  const pageUrl = o.pageUrl || 'https://butterflydreaming.net/referrals';
  const on = !!(mail && mail.enabled && mail.host && mail.user && mail.pass && mail.to);
  let transport = o.transport || null;

  function getTransport() {
    if (transport) return transport;
    const nodemailer = require('nodemailer');
    transport = nodemailer.createTransport({
      host: mail.host, port: mail.port, secure: mail.port === 465,
      auth: { user: mail.user, pass: mail.pass },
    });
    return transport;
  }

  async function notify(waiting) {
    if (!on) return false;
    try {
      await getTransport().sendMail({
        from: mail.user, to: mail.to, subject: SUBJECT, text: bodyFor(waiting, pageUrl, o.now ? o.now() : new Date()) });
      return true;
    } catch (err) {
      // The code only: a provider's error text can repeat the address.
      console.warn('[responses] the referral email could not be sent (' +
                   (err && (err.code || err.name) || 'error') + ')');
      return false;
    }
  }

  return { enabled: on, notify };
}

module.exports = { createMailer, bodyFor, sentLine, SUBJECT };
