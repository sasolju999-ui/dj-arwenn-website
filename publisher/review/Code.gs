const CHANNELS = ['facebook', 'story', 'reel', 'gallery'];
const DECISIONS = ['pending', 'approved', 'rejected', 'revise'];
const ID = /^[A-Za-z0-9_-]{10,150}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const SHA = /^[a-f0-9]{64}$/;
const FOLDER = 'application/vnd.google-apps.folder';
const FILES = 'id,name,mimeType,sha256Checksum,size,videoMediaMetadata(durationMillis),trashed,parents';

function access_() {
  const values = PropertiesService.getScriptProperties();
  const email = Session.getActiveUser().getEmail().toLowerCase();
  const users = (values.getProperty('REVIEW_USERS') || '').toLowerCase().split(',').map(value => value.trim());
  if (!email || Session.getEffectiveUser().getEmail().toLowerCase() !== email || !users.includes(email)) {
    throw new Error('Dostop je omejen na pooblaščene Google račune.');
  }
  return { email, values };
}

function propertyId_(ctx, name, optional) {
  const value = ctx.values.getProperty(name);
  if (!value && optional) return '';
  if (!ID.test(value || '')) throw new Error('Manjka nastavitev ' + name + '.');
  return value;
}

function doGet() {
  access_();
  return HtmlService.createHtmlOutputFromFile('Index').setTitle('DJ Arwenn · Pregled vsebin')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function children_(folder) {
  if (!ID.test(folder)) throw new Error('Neveljavna mapa.');
  const result = [];
  let pageToken;
  do {
    const page = Drive.Files.list({
      q: "'" + folder + "' in parents and trashed = false",
      fields: 'nextPageToken,files(' + FILES + ')',
      pageSize: 100,
      pageToken
    });
    result.push(...(page.files || []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return result;
}

function events_(ctx) {
  const index = new Map();
  for (const [kind, property] of [['original', 'REVIEW_INPUT_ROOT'], ['edited', 'REVIEW_EDITED_ROOT']]) {
    const root = propertyId_(ctx, property);
    for (const file of children_(root)) {
      if (file.mimeType !== FOLDER) continue;
      const version = kind === 'edited' && /_Promo$/i.test(file.name) ? 'promo' : kind;
      const day = kind === 'edited' ? file.name.replace(/_(HQ|Promo)$/i, '') : file.name;
      if (!DAY.test(day)) continue;
      if (!index.has(day)) index.set(day, { day, original: [], edited: [], promo: [] });
      index.get(day)[version].push(file.id);
    }
  }
  return index;
}

function ledger_(ctx) {
  const sheet = SpreadsheetApp.openById(propertyId_(ctx, 'REVIEW_SHEET')).getSheetByName('Odločitve');
  if (!sheet || sheet.getRange(1, 1, 1, 6).getDisplayValues()[0].join('|') !==
      'Revision|Reviewer|Event|Media|SHA256|Decision') throw new Error('Preglednica odločitev ni nastavljena.');
  return sheet;
}

function reviewKey_(id, sha) { return id + ':' + sha; }

function latest_(sheet, day) {
  const latest = new Map();
  if (sheet.getLastRow() < 2) return latest;
  for (const [revision, , event, id, sha, decision] of sheet.getRange(2, 1, sheet.getLastRow() - 1, 6).getValues()) {
    if (String(event) === day && SHA.test(sha) && typeof decision === 'string') {
      latest.set(reviewKey_(id, sha), { ...JSON.parse(decision), revision });
    }
  }
  return latest;
}

function archive_(ctx) {
  const file = propertyId_(ctx, 'REVIEW_ARCHIVE_CSV', true);
  if (!file) return [];
  const csv = Utilities.parseCsv(DriveApp.getFileById(file).getBlob().getDataAsString('UTF-8').replace(/^\uFEFF/, ''));
  const header = csv.shift();
  if (!header) return [];
  const columns = ['id', 'kind', 'yearmonth', 'sha256', 'duration_seconds', 'quality_flags'].map(name => header.indexOf(name));
  if (columns.includes(-1)) throw new Error('Arhivski popis ni veljaven.');
  return csv.flatMap(row => {
    const [id, kind, month, sha, duration, quality] = columns.map(i => row[i]);
    if (!/^\d{4}$/.test(id) || !SHA.test(sha) || !['image', 'video'].includes(kind)) return [];
    return [{ id: 'archive-' + id, name: '#' + id, kind, sha, duration: Number(duration) || null, month, quality, version: 'archive' }];
  });
}

function media_(ctx, event) {
  if (event === 'archive') return archive_(ctx);
  const scope = events_(ctx).get(event);
  if (!scope) throw new Error('Dogodek ni v izbranih mapah.');
  const entries = new Map();
  for (const version of ['original', 'edited', 'promo']) {
    for (const folder of scope[version]) {
      for (const file of children_(folder)) {
        const kind = file.mimeType?.startsWith('image/') ? 'image' : file.mimeType?.startsWith('video/') ? 'video' : '';
        if (!kind || !ID.test(file.id)) continue;
        entries.set(file.id, { id: file.id, name: file.name, kind, version,
          sha: SHA.test(file.sha256Checksum || '') ? file.sha256Checksum : '',
          duration: Number(file.videoMediaMetadata?.durationMillis) / 1000 || null });
      }
    }
  }
  return [...entries.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

function listEvents() {
  const ctx = access_();
  return { days: [...events_(ctx).keys()].sort().reverse(),
    archive: Boolean(propertyId_(ctx, 'REVIEW_ARCHIVE_CSV', true)) };
}

function loadEvent(event) {
  const ctx = access_();
  const latest = latest_(ledger_(ctx), event);
  const seen = new Map();
  return {
    items: media_(ctx, event).map(item => {
      const duplicateOf = item.sha ? seen.get(item.sha) : '';
      if (item.sha && !duplicateOf) seen.set(item.sha, item.name);
      return { ...item, duplicateOf, review: latest.get(reviewKey_(item.id, item.sha)) || null };
    }),
    catalogId: event === 'archive' ? propertyId_(ctx, 'REVIEW_ARCHIVE_CATALOG', true) : ''
  };
}

function saveDecision(event, id, sha, baseRevision, input) {
  const ctx = access_();
  if (!SHA.test(sha) || !input || !CHANNELS.every(channel => DECISIONS.includes(input[channel])) ||
      typeof input.notes !== 'string' || input.notes.length > 2000) throw new Error('Odločitev ni veljavna.');
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const item = media_(ctx, event).find(item => item.id === id && item.sha === sha);
    if (!item) {
      throw new Error('Medij se je spremenil. Osveži dogodek.');
    }
    if (item.version === 'promo' && (input.gallery === 'approved' || input.facebook === 'approved')) {
      throw new Error('Promocijski odsek uporabi za Story ali Reel.');
    }
    if (item.kind !== 'video' && input.reel === 'approved') throw new Error('Reel zahteva video.');
    if (item.version === 'promo' && (input.story === 'approved' || input.reel === 'approved') &&
        input.visualChecked !== true) throw new Error('Pred odobritvijo preveri celoten promocijski odsek.');
    const sheet = ledger_(ctx);
    const previous = latest_(sheet, event).get(reviewKey_(id, sha));
    if ((previous?.revision || '') !== baseRevision) throw new Error('Odločitev je bila medtem spremenjena. Osveži dogodek.');
    const revision = Utilities.getUuid();
    const review = Object.fromEntries(CHANNELS.map(channel => [channel, input[channel]]));
    review.notes = input.notes.trim();
    review.audioAllowed = item.version !== 'promo' && input.audioAllowed === true;
    review.visualChecked = item.version === 'promo' && input.visualChecked === true;
    const row = sheet.getRange(sheet.getLastRow() + 1, 1, 1, 6);
    row.setNumberFormat('@');
    row.setValues([[revision, ctx.email, event, id, sha, JSON.stringify(review)]]);
    SpreadsheetApp.flush();
    return { ...review, revision };
  } finally { lock.releaseLock(); }
}

function publisherExport(event, caption) {
  const ctx = access_();
  if (!DAY.test(event) || typeof caption !== 'string' || !caption.trim() || caption.length > 16192) {
    throw new Error('Izberi konkretni dogodek in vnesi besedilo.');
  }
  const latest = latest_(ledger_(ctx), event);
  const assets = [];
  const hashes = new Set();
  for (const item of media_(ctx, event)) {
    if (item.version === 'promo') continue;
    const review = latest.get(reviewKey_(item.id, item.sha));
    const targets = CHANNELS.filter(channel => review?.[channel] === 'approved');
    if (!targets.length) continue;
    if (hashes.has(item.sha)) throw new Error('Dve potrjeni datoteki imata enak SHA-256. Izberi eno različico.');
    if (item.kind === 'video' && !item.duration) throw new Error('Manjka dolžina videa ' + item.name + '.');
    hashes.add(item.sha);
    assets.push({ id: item.id, file: item.name, sha256: item.sha, duration: item.duration,
      audioAllowed: review.audioAllowed === true, approved: true, targets });
  }
  if (!assets.length) throw new Error('Dogodek še nima odobrenih medijev.');
  return JSON.stringify({ eventId: event, caption: caption.trim(), assets }, null, 2);
}
