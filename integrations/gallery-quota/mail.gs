/** Isolated Google Apps Script web app. Put GALLERY_MAIL_TOKEN and GALLERY_RECIPIENT in Script Properties. */
function doPost(event) {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('GALLERY_MAIL_TOKEN');
  const recipient = props.getProperty('GALLERY_RECIPIENT');
  const raw = event && event.postData && event.postData.contents;
  if (!raw || raw.length > 1024 || !token || token.length < 32 || !recipient) return reply_(false);
  let body;
  try { body = JSON.parse(raw); } catch (_) { return reply_(false); }
  if (!body || typeof body.token !== 'string' || body.token.length !== token.length) return reply_(false);
  let diff = 0;
  for (let i = 0; i < token.length; i++) diff |= token.charCodeAt(i) ^ body.token.charCodeAt(i);
  if (diff || !/^[0-9a-f-]{36}$/.test(body.id)) return reply_(false);
  const test = body.test === true;
  if (!test && (![70, 85, 95].includes(body.threshold) ||
      !Number.isFinite(body.percent) || body.percent < body.threshold)) return reply_(false);

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return reply_(false);
  try {
    const key = 'gallery_notice_' + body.id;
    if (props.getProperty(key)) return reply_(true, body.id);
    // Persist the claim before sending. An interrupted or ambiguous send can lose
    // this notice, but cannot produce a duplicate on a later Worker retry.
    if (MailApp.getRemainingDailyQuota() < 1) return reply_(false);
    props.setProperty(key, String(Date.now()));
    const messages = {
      70: 'Poraba je dosegla opozorilni prag.',
      85: 'Nova nalaganja prek nadzorovanega uvoza so ustavljena.',
      95: 'Predvajanje prek galerije je začasno izklopljeno.'
    };
    if (test) {
      MailApp.sendEmail(recipient, 'DJ Arwenn | Preizkus dostave opozoril',
        'Testno sporočilo. Konto porabe in stanje galerije se pri tem preizkusu ne spremenita.\nID: ' + body.id);
    } else {
      MailApp.sendEmail(recipient, 'DJ Arwenn | Cloudinary Free ' + body.threshold + ' %',
        'Zabeležena poraba: ' + body.percent.toFixed(2) + ' %.\n' + messages[body.threshold]);
    }
    return reply_(true, body.id);
  } catch (_) {
    return reply_(false);
  } finally {
    lock.releaseLock();
  }
}

function reply_(ok, id) {
  return ContentService.createTextOutput(JSON.stringify({ ok: ok, id: id }))
    .setMimeType(ContentService.MimeType.JSON);
}
