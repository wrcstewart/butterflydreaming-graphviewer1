// EMAIL TO THE CURATOR: "a response is waiting for your decision".
//
// 2026-12-21, increment 7. The author asked to be told by email of every
// referral, "probably all to start with", at the same address he already
// uses, "otherwise I might miss it".
//
// SINCE 2026-12-29 THE EMAILS MAY CARRY THE RESPONSE (the author: "i need to
// be able to see the actual message - can it be put into the email?"). What
// is given to this file is ONLY text that server model 1 has finished
// stripping (both removers); if that could not be done the caller gives no
// text and the email says so. The paragraph below is the rule as it stood
// from 2026-12-21 until then.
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
const SUBJECT_PUBLISHED = "ButterflyDreaming: a reader's response has been published";
const SUBJECT_FEEDBACK = 'ButterflyDreaming: anonymous feedback about the site';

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
//     text     optional: the response with identifying details removed.
function bodyFor(waiting, pageUrl, when, text) {
  const n = Number.isInteger(waiting) && waiting > 0 ? waiting : 1;
  return [
    'A response has been set aside for you to decide.',
    '',
    sentLine(when),
    'Waiting now: ' + n,
    '',
    'To read and decide: ' + pageUrl,
    '',
  ].concat(quoted('The response, with identifying details removed:', text)).join('\n');
}

// quoted(heading, text): the lines that show a response in an email, or the
// line that says it is left out. `text` must already be stripped by server
// model 1 (the caller's duty); anything else is given as null.
function quoted(heading, text) {
  if (typeof text !== 'string' || !text.trim()) {
    return ['The response is not shown: its identifying details could not be removed, so it stays on the server.', ''];
  }
  return [heading, '', text.trim().slice(0, 6000), ''];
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

  async function notify(waiting, text) {
    if (!on) return false;
    try {
      await getTransport().sendMail({
        from: mail.user, to: mail.to, subject: SUBJECT, text: bodyFor(waiting, pageUrl, o.now ? o.now() : new Date(), text) });
      return true;
    } catch (err) {
      // The code only: a provider's error text can repeat the address.
      console.warn('[responses] the referral email could not be sent (' +
                   (err && (err.code || err.name) || 'error') + ')');
      return false;
    }
  }

  // published(info): "a reader's response has been published" (the author,
  // 2026-12-29: "an email notification that something has been added and
  // what and where - maybe a link to the BD node - i can then manually
  // delete it"). Published at once, with no final screen: this email is how
  // he comes to look at each one.
  //   info.text    what was published (public already).
  //   info.sent    what the reader sent, stripped by server model 1, or null.
  //   info.name    the new node's name (BD's own, with the time).
  //   info.url     the new node's address.
  //   info.under   the name of the node it answers.
  //   info.uuid    the new node's uuid, for the command that removes it.
  //   info.variation  true if it carries module settings.
  // Returns a promise of true or false, and never rejects.
  async function published(info) {
    if (!on) return false;
    const i = info || {};
    const line = (v) => String(v || '').replace(/[\r\n]+/g, ' ').slice(0, 200);
    try {
      await getTransport().sendMail({
        from: mail.user, to: mail.to, subject: SUBJECT_PUBLISHED,
        text: [
          "A reader's response has been published.",
          '',
          sentLine(o.now ? o.now() : new Date()),
          'What: ' + line(i.name) + (i.variation ? ' (with module settings)' : ''),
          'Where: under "' + line(i.under) + '"',
          '',
          'To read it: ' + line(i.url),
          '',
          'To remove it, in Terminal, in the project folder:',
          '  node bd_tool.js unpublish ' + line(i.uuid),
          '',
          'What was published:',
          '',
          String(i.text || '').trim().slice(0, 6000),
          '',
        ].concat(quoted('What the reader sent, with identifying details removed:', i.sent)).join('\n') });
      return true;
    } catch (err) {
      console.warn('[responses] the published email could not be sent (' + (err && (err.code || err.name) || 'error') + ')');
      return false;
    }
  }

  // notPublished(info): "a response was NOT published" (the author,
  // 2026-12-29: "sends me an email to let me know what happened"). For a
  // response the chain declined, or is holding to try again.
  //   info.text    the response, stripped by server model 1, or null.
  //   info.what    'declined' or 'held'.
  //   info.reason  the reason code from the decision record.
  //   info.under   the name of the node it answered.
  async function notPublished(info) {
    if (!on) return false;
    const i = info || {};
    const line = (v) => String(v || '').replace(/[\r\n]+/g, ' ').slice(0, 200);
    const held = i.what === 'held';
    try {
      await getTransport().sendMail({
        from: mail.user, to: mail.to,
        subject: held ? 'ButterflyDreaming: a response is being held' : 'ButterflyDreaming: a response was not published',
        text: [
          held ? 'A response could not be read by every check, so it is held and will be tried again every few minutes.'
               : 'A response was sent and was not published.',
          '',
          sentLine(o.now ? o.now() : new Date()),
          'Where: under "' + line(i.under) + '"',
          'Why: ' + line(i.reason),
          '',
          held ? 'You will get another email when it is published, declined or referred to you.' : 'Nothing was added to the graph.',
          '',
        ].concat(quoted('The response, with identifying details removed:', i.text)).join('\n') });
      return true;
    } catch (err) {
      console.warn('[responses] the not-published email could not be sent (' + (err && (err.code || err.name) || 'error') + ')');
      return false;
    }
  }

  // feedback(info): "a reader sent anonymous feedback about the site"
  // (2027-01-01). Feedback is a private note to the author: nothing is
  // published and nothing rewords it.
  //   info.ease   'easy', 'some', 'lost' or null: the answer tapped to
  //               "Finding your way around?".
  //   info.text   what they wrote, stripped by server model 1, or null.
  async function feedback(info) {
    if (!on) return false;
    const i = info || {};
    const way = { easy: 'easy', some: 'some trouble', lost: 'lost' }[i.ease] || 'not answered';
    try {
      await getTransport().sendMail({
        from: mail.user, to: mail.to, subject: SUBJECT_FEEDBACK,
        text: [
          'A reader sent anonymous feedback about the site.',
          '',
          sentLine(o.now ? o.now() : new Date()),
          'Finding their way around: ' + way,
          '',
        ].concat((typeof i.text === 'string' && i.text.trim())
          ? quoted('What they wrote, with identifying details removed:', i.text)
          : ['What they wrote is not shown and was not kept: its identifying details could not be removed.', '']).join('\n') });
      return true;
    } catch (err) {
      console.warn('[feedback] the feedback email could not be sent (' + (err && (err.code || err.name) || 'error') + ')');
      return false;
    }
  }

  return { enabled: on, notify, published, notPublished, feedback };
}

module.exports = { createMailer, bodyFor, sentLine, SUBJECT, SUBJECT_PUBLISHED };
