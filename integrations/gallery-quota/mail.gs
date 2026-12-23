/** Private Apps Script. Run pollGalleryAlerts on an installed time-driven trigger. */
function pollGalleryAlerts() {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('GALLERY_MAIL_TOKEN');
  const recipient = props.getProperty('GALLERY_RECIPIENT');
  const origin = props.getProperty('GALLERY_QUOTA_ORIGIN');
  if (!token || token.length < 32 || !recipient ||
      !/^https:\/\/dj-arwenn-gallery-quota-preview\.[a-z0-9-]+\.workers\.dev$/.test(origin || '')) {
    throw new Error('Missing quota email configuration.');
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    const response = galleryFetch_(origin, token, '/mail-pending');
    if (!Array.isArray(response.notices) || response.notices.length > 10) throw new Error('Invalid quota response.');
    const ids = [];
    let unresolved = false;
    for (const notice of response.notices) {
      if (!notice || !/^[0-9a-f-]{36}$/.test(notice.id)) throw new Error('Invalid notice ID.');
      const key = 'gallery_notice_' + notice.id;
      const previous = props.getProperty(key);
      if (previous === 'sending') {
        unresolved = true;
        continue;
      }
      if (previous !== 'sent') {
        const message = galleryMessage_(notice);
        if (MailApp.getRemainingDailyQuota() < 1) break;
        // An interrupted send stays queued for review instead of risking duplicate mail.
        props.setProperty(key, 'sending');
        MailApp.sendEmail(recipient, message.subject, message.text);
        props.setProperty(key, 'sent');
      }
      ids.push(notice.id);
    }
    if (ids.length) {
      galleryFetch_(origin, token, '/mail-ack', { ids });
      ids.forEach(id => props.deleteProperty('gallery_notice_' + id));
    }
    if (unresolved) throw new Error('A prior email attempt requires review in the Apps Script execution log.');
  } finally { lock.releaseLock(); }
}

function galleryFetch_(origin, token, path, body) {
  const request = { headers: { Authorization: 'Bearer ' + token }, followRedirects:false, muteHttpExceptions:true };
  if (body) Object.assign(request, { method:'post', contentType:'application/json', payload:JSON.stringify(body) });
  const result = UrlFetchApp.fetch(origin + path, request);
  if (result.getResponseCode() !== 200) throw new Error('Quota Worker request failed: HTTP ' + result.getResponseCode());
  const data = JSON.parse(result.getContentText());
  if (body && data.ok !== true) throw new Error('Quota Worker did not acknowledge delivered alerts.');
  return data;
}

function galleryMessage_(notice) {
  if (notice.test === true) return {
    subject:'DJ Arwenn | Preizkus dostave opozoril',
    text:'Testno sporočilo. Preizkus ne spreminja porabe ali stanja galerije.\nID: ' + notice.id
  };
  const labels = {
    70:'Poraba je dosegla opozorilni prag.',
    85:'Nova nalaganja prek nadzorovanega uvoza so ustavljena.',
    95:'Predvajanje prek galerije je začasno izklopljeno.'
  };
  if (![70, 85, 95].includes(notice.threshold) || !Number.isFinite(notice.percent) ||
      notice.percent < notice.threshold) throw new Error('Invalid quota notice.');
  return {
    subject:'DJ Arwenn | Cloudinary Free ' + notice.threshold + ' %',
    text:'Zabeležena poraba: ' + notice.percent.toFixed(2) + ' %.\n' + labels[notice.threshold] + '\nID: ' + notice.id
  };
}
