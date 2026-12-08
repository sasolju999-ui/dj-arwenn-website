/* DJ ARWENN / Gallery v1: per-item approved media, independent of hosting provider. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const state = { items: [], shown: 0, pageSize: 24, filtered: [], assetBase: '' };
  const safeAsset = (value) => typeof value === 'string' && /^https:\/\/[a-z0-9.-]+\//i.test(value);
  const label = item => item.type === 'video' ? 'Video' : 'Fotografija';
  const duration = s => Number.isFinite(s) && s > 0 ? Math.floor(s/60) + ':' + String(s%60).padStart(2,'0') : '';
  // Explicit approval and exact local paths are required for pilot assets.
  const getPath = (item, kind) => {
    if (item.approved !== true) return null;
    const value = kind === 'poster' ? item.posterPath : item.mediaPath;
    const expected = 'gallery/' + (kind === 'poster' ? 'posters/' + item.id + '.webp' : 'media/' + item.id + (item.type === 'video' ? '.mp4' : '.webp'));
    if (value === expected && (kind === 'poster' || item.type === 'image')) return value;
    if (safeAsset(state.assetBase) && item.hosted === true) {
      return state.assetBase + (kind === 'poster' ? 'posters/' + item.id + '.webp' : 'media/' + item.id + (item.type === 'video' ? '.mp4' : '.webp'));
    }
    return null;
  };
  const socialLink = item => {
    if (item.approved !== true || item.type !== 'video' || typeof item.socialUrl !== 'string') return null;
    try {
      const url = new URL(item.socialUrl);
      if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
      const host = url.hostname.toLowerCase();
      const instagram = ['instagram.com','www.instagram.com'].includes(host) && /^\/(reel|p)\/[A-Za-z0-9_-]+\/?$/.test(url.pathname);
      const facebook = ['facebook.com','www.facebook.com'].includes(host) && /^\/(reel\/[0-9]+|[A-Za-z0-9._-]+\/videos\/[0-9]+)\/?$/.test(url.pathname);
      return instagram || facebook ? url.origin + url.pathname : null;
    } catch { return null; }
  };
  function card(item) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'media-card';
    button.setAttribute('aria-label', label(item) + ' številka ' + item.id + ', odpri');
    const poster = document.createElement('div'); poster.className = 'poster';
    const imgPath = getPath(item, 'poster');
    if (imgPath) {
      const img = document.createElement('img'); img.src = imgPath; img.alt = '';
      img.loading = 'lazy'; img.decoding = 'async';
      img.onerror = () => { img.remove(); const icon = document.createElement('span'); icon.className = 'fallback'; icon.textContent = item.type === 'video' ? '♫' : '▧'; poster.prepend(icon); };
      poster.append(img);
    } else {
      const icon = document.createElement('span'); icon.className = 'fallback'; icon.textContent = item.type === 'video' ? '♫' : '▧'; poster.append(icon);
    }
    if (item.type === 'video' && (getPath(item,'media') || socialLink(item))) { const play = document.createElement('span'); play.className='play'; play.textContent='▶'; play.setAttribute('aria-hidden','true'); poster.append(play); }
    const info = document.createElement('div'); info.className='info';
    const title = document.createElement('strong'); title.textContent = label(item) + ' #' + item.id;
    const sub = document.createElement('small'); sub.textContent = (item.year || 'Brez datuma') + (item.duration ? ' · ' + duration(item.duration) : '') + (item.duplicateOf ? ' · dvojnik #' + item.duplicateOf : '');
    info.append(title,sub); button.append(poster,info);
    button.addEventListener('click',()=>openItem(item));
    return button;
  }
  function applyFilters() {
    const type = $('type-filter').value, year = $('year-filter').value;
    const query = $('query-filter').value.trim().toLowerCase().replace('#','');
    state.filtered = state.items.filter(item => (type === 'all' || type === item.type) &&
      (year === 'all' || (year === 'unknown' ? !item.year : String(item.year) === year)) &&
      (!query || item.id.includes(query)));
    state.shown=0; $('gallery-grid').replaceChildren(); addMore();
  }
  function addMore() {
    const subset = state.filtered.slice(state.shown, state.shown + state.pageSize);
    const fragment = document.createDocumentFragment();
    subset.forEach(item => fragment.appendChild(card(item)));
    $('gallery-grid').append(fragment); state.shown += subset.length;
    $('load-more').hidden = state.shown >= state.filtered.length;
    $('result-count').textContent = 'Prikazanih ' + state.shown + ' od ' + state.filtered.length + ' zapisov';
    if (!state.filtered.length) { const p=document.createElement('p');p.textContent='Ni najdenih zapisov.';$('gallery-grid').append(p); }
  }
  function openItem(item) {
    const dlg = $('media-dialog'), player=$('media-player');
    player.replaceChildren(); $('dialog-title').textContent = label(item) + ' #' + item.id;
    const asset = getPath(item,'media');
    const social = socialLink(item);
    if (!asset && social) {
      const link = document.createElement('a');
      link.href = social; link.target = '_blank'; link.rel = 'noopener noreferrer';
      link.textContent = 'Odpri javni posnetek na družbenem omrežju ↗';
      link.style.cssText = 'color:#fff;padding:24px;text-decoration:underline';
      player.append(link);
    } else if (!asset) {
      const p=document.createElement('p');
      p.textContent='Ta arhivski zapis še nima odobrene spletne različice.';
      p.style.padding='28px';player.append(p);
    } else if (item.type === 'video') {
      const video=document.createElement('video');video.src=asset;video.controls=true;video.preload='none';video.playsInline=true;
      const poster=getPath(item,'poster');if(poster)video.poster=poster;
      player.append(video);
    } else {
      const img=document.createElement('img');img.src=asset;img.alt='Fotografija z nastopa';player.append(img);
    }
    $('dialog-note').textContent = (item.year || 'Datum ni znan') + ' · ' + (item.source === 'reels' ? 'Reels' : item.source === 'posts' ? 'Objava' : 'Story') + (item.duration ? ' · ' + duration(item.duration) : '');
    dlg.showModal();
  }
  function closeDialog() {
    const dlg=$('media-dialog');dlg.close();$('media-player').replaceChildren();
  }
  $('type-filter').addEventListener('change',applyFilters);
  $('year-filter').addEventListener('change',applyFilters);
  $('query-filter').addEventListener('input',applyFilters);
  $('load-more').addEventListener('click',addMore);
  $('close-dialog').addEventListener('click',closeDialog);
  $('media-dialog').addEventListener('click',event=>{if(event.target===$('media-dialog'))closeDialog();});
  $('media-dialog').addEventListener('close',()=>{$('media-player').replaceChildren();});
  fetch('gallery/data/manifest.json',{cache:'no-store'}).then(response => {if(!response.ok)throw Error('HTTP '+response.status);return response.json();})
    .then(manifest => {
      if (!manifest || !Array.isArray(manifest.items)) throw Error('Neveljaven katalog');
      state.items = manifest.items.filter(item => item && /^\d{4}$/.test(String(item.id)) && ['video','image'].includes(item.type));
      state.assetBase = safeAsset(manifest.mediaBaseUrl) ? manifest.mediaBaseUrl : '';
      const available = state.items.filter(item => getPath(item,'media') || socialLink(item)).length;
      $('gallery-notice').textContent = 'Razvojna različica: ' + available + ' od ' + state.items.length + ' zapisov ima odobren spletni vir. Ostali ostajajo v katalogu.';
      applyFilters();
    }).catch(error => {
      $('result-count').textContent = 'Kataloga trenutno ni mogoče naložiti.';
      $('gallery-grid').textContent = 'Napaka pri nalaganju: ' + error.message;
    });
})();
