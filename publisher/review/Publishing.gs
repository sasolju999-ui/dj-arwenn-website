const PLACEMENTS = ['facebook-profile', 'facebook-page-share', 'facebook-story', 'instagram-story',
  'facebook-reel', 'instagram-reel', 'instagram-highlight'];

function postLink_(placement, value) {
  if (typeof value !== 'string' || value.length > 600) return false;
  const facebook = /^https:\/\/(?:www\.|m\.)?facebook\.com\/[^\s]+$/i;
  const instagram = /^https:\/\/(?:www\.)?instagram\.com\/[^\s]+$/i;
  return placement.startsWith('instagram-') ? instagram.test(value) : facebook.test(value);
}

function publicationSheet_(ctx) {
  const sheet = SpreadsheetApp.openById(propertyId_(ctx, 'REVIEW_SHEET')).getSheetByName('Objave');
  if (!sheet || sheet.getRange(1, 1, 1, 3).getDisplayValues()[0].join('|') !== 'Time|Key|Publication') {
    throw new Error('Preglednica objav ni nastavljena.');
  }
  return sheet;
}

function publicationHistory_(sheet) {
  if (sheet.getLastRow() <= 1) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, 3).getValues()
    .filter(([, key, json]) => key && json)
    .map(([, key, json]) => [key, JSON.parse(json)]);
}

function postKey_(event, placement, slot) {
  const group = ['facebook-profile', 'facebook-page-share'].includes(placement);
  if (!DAY.test(event) || !PLACEMENTS.includes(placement) ||
      (group ? slot !== '1' : !/^[1-9]\d{0,2}$/.test(slot))) throw new Error('Neveljavna objava.');
  return [event, placement, slot].join('/');
}

function listPublications(event) {
  const ctx = access_();
  if (!DAY.test(event)) throw new Error('Izberi dogodek.');
  return [...new Map(publicationHistory_(publicationSheet_(ctx))).values()].filter(record => record.event === event);
}

function recordPublication(event, placement, slot, input) {
  const ctx = access_();
  const key = postKey_(event, placement, slot);
  if (!events_(ctx).has(event)) throw new Error('Dogodek ni v izbranih mapah.');
  const network = placement.split('-')[0];
  const metricool = typeof input?.metricoolId === 'string' && /^\d{1,20}$/.test(input.metricoolId) ? input.metricoolId : '';
  const type = placement.split('-')[1];
  let evidence;
  if (input?.source === 'metricool' && metricool && /^.*-(story|reel)$/.test(placement)) {
    evidence = metricoolEvidence_(ctx, metricool, network, type);
  } else if (input?.source === 'manual' && ['scheduled', 'published'].includes(input.status)) {
    const dateTime = String(input.dateTime || '');
    const permalink = String(input.permalink || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(dateTime) || !Number.isFinite(Date.parse(dateTime)) ||
        (input.status === 'published' && !postLink_(placement, permalink))) {
      throw new Error('Vnesi datum, uro in pri objavi povezavo do dejanske objave.');
    }
    evidence = { status: input.status, dateTime, permalink: input.status === 'published' ? permalink : '', source: 'manual' };
  } else {
    throw new Error('Izberi način preverjanja in izpolni zahtevana polja.');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = publicationSheet_(ctx);
    const history = publicationHistory_(sheet);
    const rows = new Map(history);
    const existing = rows.get(key);
    if (existing?.status === 'published') {
      if (evidence.status === 'published' && evidence.permalink === existing.permalink &&
          (!metricool || metricool === existing.metricoolId)) return existing;
      throw new Error('Ta objava že ima zabeleženo dejansko povezavo.');
    }
    const previousId = existing?.metricoolId || '';
    if (previousId && previousId !== metricool) {
      const manualRecovery = !metricool && evidence.status === 'published';
      const channelRetry = metricool && evidence.singleChannel && evidence.status !== 'draft';
      if (existing.status !== 'error' || (!manualRecovery && !channelRetry) ||
          metricoolEvidence_(ctx, previousId, network, type).status !== 'error') {
        throw new Error('Najprej preveri dejansko stanje prvotne objave na tem kanalu.');
      }
    }
    for (const [otherKey, record] of history) {
      if (otherKey === key) {
        if (metricool && metricool !== previousId && record.metricoolId === metricool) {
          throw new Error('Ta Metricool ID je bil že uporabljen za prejšnji poskus.');
        }
        continue;
      }
      if ((metricool && record.metricoolId === metricool && record.placement.startsWith(network + '-')) ||
          (evidence.permalink && record.permalink === evidence.permalink)) throw new Error('Objava je že v evidenci.');
    }
    if (placement === 'facebook-page-share' && rows.get(postKey_(event, 'facebook-profile', '1'))?.status !== 'published') {
      throw new Error('Najprej zabeleži dejansko objavo na osebnem Facebook profilu.');
    }
    if (placement === 'instagram-highlight' && rows.get(postKey_(event, 'instagram-story', slot))?.status !== 'published') {
      throw new Error('Najprej zabeleži pripadajoči objavljeni Instagram Story.');
    }
    const { singleChannel, ...verified } = evidence;
    const record = { event, placement, slot, ...verified, metricoolId:metricool || previousId, reviewer:ctx.email };
    if (existing && JSON.stringify(existing) === JSON.stringify(record)) return existing;
    const row = sheet.getRange(sheet.getLastRow() + 1, 1, 1, 3);
    row.setNumberFormat('@');
    row.setValues([[new Date().toISOString(), key, JSON.stringify(record)]]);
    SpreadsheetApp.flush();
    return record;
  } finally { lock.releaseLock(); }
}

function metricoolEvidence_(ctx, id, network, type) {
  const token = ctx.values.getProperty('METRICOOL_API_TOKEN');
  const user = ctx.values.getProperty('METRICOOL_USER_ID');
  const brand = ctx.values.getProperty('METRICOOL_BRAND_ID');
  if (!token || !/^\d+$/.test(user || '') || !/^\d+$/.test(brand || '')) throw new Error('Manjka nastavitev Metricool API.');
  const response = UrlFetchApp.fetch('https://app.metricool.com/api/v2/scheduler/posts/' + id +
    '?userId=' + user + '&blogId=' + brand, {
      headers: { 'X-Mc-Auth': token }, followRedirects:false, muteHttpExceptions:true
    });
  if (response.getResponseCode() !== 200) throw new Error('Metricool vnos ni dosegljiv.');
  const post = JSON.parse(response.getContentText()).data;
  const provider = post?.providers?.find(entry => entry.network === network);
  const networkData = network === 'facebook' ? post?.facebookData : post?.instagramData;
  if (!provider || networkData?.type !== type.toUpperCase()) throw new Error('Metricool ID ne ustreza izbranemu kanalu in formatu.');
  const verifiedUrl = postLink_(network + '-' + type, provider.publicUrl) ? provider.publicUrl : '';
  const providerStatus = String(provider.status || '');
  const states = {
    PENDING:'scheduled', PUBLISHING:'publishing', ERROR:'error',
    AWAITING_CONFIRMATION:'unverified', PUBLISHED: verifiedUrl ? 'published' : 'unverified'
  };
  return {
    source:'metricool', dateTime:post.publicationDate?.dateTime || '', timezone:post.publicationDate?.timezone || '',
    status:post.draft === true ? 'draft' : states[providerStatus] || 'unverified',
    permalink:post.draft !== true && providerStatus === 'PUBLISHED' ? verifiedUrl : '',
    providerStatus, singleChannel: post.providers.length === 1
  };
}
