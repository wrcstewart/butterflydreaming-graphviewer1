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
//   returns { enabled, notify }
//
//   notify(waiting)  returns a promise of true (sent) or false (off, or it
//     failed). It never rejects: a mail that cannot be sent must not stop a
//     referral, which is safe in its file either way.
//     waiting  how many referrals are waiting, a whole number.
'use strict';

const SUBJECT = 'ButterflyDreaming: a response is waiting for your decision';

function bodyFor(waiting, pageUrl) {
  const n = Number.isInteger(waiting) && waiting > 0 ? waiting : 1;
  return [
    'A response has been set aside for you to decide.',
    '',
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
        from: mail.user, to: mail.to, subject: SUBJECT, text: bodyFor(waiting, pageUrl) });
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

module.exports = { createMailer, bodyFor, SUBJECT };
