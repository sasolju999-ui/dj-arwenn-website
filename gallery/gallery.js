/* DJ ARWENN / Gallery v1: per-item approved media, independent of hosting provider. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const photosOnly = $('galerija').dataset.galleryMode === 'photos';
  const websitePhotos = arwennApprovedPhotos.map(photo => ({
    ...photo, id: 'foto-' + String(photo.n).padStart(2, '0'), type: 'image', collection: 'website'
  }));
  const state = { items: [], shown: 0, pageSize: 24, filtered: [], assetBase: null, current: -1, trigger: null };
  const dialog = $('media-dialog');
  const player = $('media-player');
  const typeFilter = $('type-filter');
  const previous = $('previous-media');
  const next = $('next-media');
  const describe = item => (typeof item.alt === 'string' && item.alt.trim()) || (item.type === 'video'
    ? 'Video z nastopa DJ Arwenn' : item.name || 'Fotografija z nastopa DJ Arwenn');
  function duration(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return '';
    const total = Math.round(seconds);
    return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
  }
  function displayDate(item) {
    if (typeof item.date === 'string') return item.date.replaceAll('-', '');
    if (item.month) return String(item.month) + '00';
    return item.year ? String(item.year) + '0000' : '';
  }
  function orderItems(items) {
    const seen = new Set();
    const availableIds = new Set(items.map(item => item.id));
    return items.filter(item => {
      if (seen.has(item.id) || (item.duplicateOf && item.duplicateOf !== item.id && availableIds.has(item.duplicateOf))) return false;
      seen.add(item.id);
      return true;
    }).sort((a, b) => Number(a.cat === 'portreti') - Number(b.cat === 'portreti') ||
      displayDate(b).localeCompare(displayDate(a)) ||
      Number(b.collection === 'event') - Number(a.collection === 'event') ||
      (a.collection === 'website' && b.collection === 'website' ? a.n - b.n : b.id.localeCompare(a.id)));
  }

  function mediaBase(value) {
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' && !url.username && !url.password &&
          !url.search && !url.hash && url.pathname.endsWith('/')) return url;
    } catch { /* No external media origin configured. */ }
    return null;
  }

  function cloudinaryVideo(item) {
    if (item.approved !== true || item.type !== 'video') return null;
    const source = item.cloudinary;
    if (!source || typeof source.cloud !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,62}$/.test(source.cloud) ||
        !Number.isSafeInteger(source.version) || source.version <= 0 ||
        typeof item.id !== 'string' || !/^\d{4}$/.test(item.id)) return null;
    if (source.delivery === 'authenticated') return '/api/gallery/video/' + item.id;
    return 'https://res.cloudinary.com/' + source.cloud + '/video/upload/v' +
      source.version + '/dj-arwenn/media/' + item.id + '.mp4';
  }

  function getPath(item, kind) {
    if (item.collection === 'website') return kind === 'poster' ? item.thumb : item.image;
    if (item.approved !== true || (photosOnly && item.type !== 'image')) return null;
    if (kind === 'media') {
      const originalVideo = cloudinaryVideo(item);
      if (originalVideo) return originalVideo;
    }
    const value = kind === 'poster' ? item.posterPath : item.mediaPath;
    const key = kind === 'poster' ? 'posters/' + item.id + '.webp'
      : 'media/' + item.id + (item.type === 'video' ? '.mp4' : '.webp');
    if (value !== 'gallery/' + key) return null;
    if (kind === 'poster' && cloudinaryVideo(item)) return value;
    if (photosOnly) return item.hosted === false ? value : null;
    if (item.hosted === true) return state.assetBase ? new URL(key, state.assetBase).href : null;
    if (kind === 'poster' || item.type === 'image') return value;
    return null;
  }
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
  function youtubeId(item) {
    return item.approved === true && item.type === 'video' &&
      typeof item.youtubeId === 'string' && /^[A-Za-z0-9_-]{11}$/.test(item.youtubeId)
      ? item.youtubeId : null;
  }

  function showYouTube(player, id, title) {
    const button = document.createElement('button');
    button.className = 'external-player-button';
    button.type = 'button';
    button.textContent = 'Naloži predvajalnik YouTube';
    button.addEventListener('click', () => {
      const iframe = document.createElement('iframe');
      iframe.src = 'https://www.youtube-nocookie.com/embed/' + id;
      iframe.title = title + ' – YouTube';
      iframe.referrerPolicy = 'strict-origin-when-cross-origin';
      iframe.allow = 'encrypted-media; picture-in-picture; fullscreen';
      iframe.allowFullscreen = true;
      player.replaceChildren(iframe);
      $('close-dialog').focus();
    }, { once: true });
    player.append(button);
  }

  function card(item, index) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'media-card';
    button.setAttribute('aria-label', (item.type === 'video' ? 'Odpri video – ' : 'Povečaj fotografijo – ') + describe(item));
    const poster = document.createElement('div'); poster.className = 'poster';
    const imgPath = getPath(item, 'poster');
    if (imgPath) {
      const img = document.createElement('img'); img.src = imgPath; img.alt = describe(item);
      img.loading = 'lazy'; img.decoding = 'async';
      img.onerror = () => { img.remove(); const icon = document.createElement('span'); icon.className = 'fallback'; icon.textContent = item.type === 'video' ? '♫' : '▧'; poster.prepend(icon); };
      poster.append(img);
    } else {
      const icon = document.createElement('span'); icon.className = 'fallback'; icon.textContent = item.type === 'video' ? '♫' : '▧'; poster.append(icon);
    }
    if (item.type === 'video') {
      const play = document.createElement('span');
      play.className = 'play';
      play.textContent = '▶';
      play.setAttribute('aria-hidden', 'true');
      poster.append(play);
      const time = duration(item.duration);
      if (time) {
        const badge = document.createElement('span');
        badge.className = 'duration';
        badge.textContent = time;
        poster.append(badge);
        button.setAttribute('aria-label', button.getAttribute('aria-label') + ' · ' + time);
      }
    }
    button.append(poster);
    button.addEventListener('click', () => {
      state.trigger = button;
      openItem(index);
    });
    return button;
  }
  function updateYears() {
    const filter=$('year-filter');
    const selected=filter.value;
    const years=[...new Set(state.items.map(item => item.year).filter(Number.isInteger))].sort((a,b)=>b-a);
    const values=[['all','Vsa leta'],...years.map(year=>[String(year),String(year)]),['unknown','Brez datuma']];
    filter.replaceChildren(...values.map(([value,text])=>new Option(text,value)));
    filter.value=values.some(([value])=>value===selected)?selected:'all';
  }
  function applyFilters() {
    const type = photosOnly ? 'image' : (typeFilter?.value || 'all'), year = $('year-filter').value;
    const collection = $('collection-filter').value;
    state.filtered = state.items.filter(item => (collection === 'all' || collection === item.collection) &&
      (type === 'all' || type === item.type) &&
      (year === 'all' || (year === 'unknown' ? !item.year : String(item.year) === year)));
    if (dialog.open) dialog.close();
    state.shown=0; $('gallery-grid').replaceChildren(); addMore();
  }
  function addMore() {
    const subset = state.filtered.slice(state.shown, state.shown + state.pageSize);
    const fragment = document.createDocumentFragment();
    subset.forEach((item, index) => fragment.appendChild(card(item, state.shown + index)));
    $('gallery-grid').append(fragment); state.shown += subset.length;
    $('load-more').hidden = state.shown >= state.filtered.length;
    const typeLabel = state.filtered.some(item => item.type === 'video')
      ? (typeFilter?.value === 'video' ? ' videov' : ' utrinkov') : ' fotografij';
    $('result-count').textContent = 'Prikazanih ' + state.shown + ' od ' + state.filtered.length + typeLabel;
    if (!state.filtered.length) { const p=document.createElement('p');p.textContent='Ni najdenih zapisov.';$('gallery-grid').append(p); }
  }
  async function openItem(index) {
    const item = state.filtered[index];
    if (!item) return;
    state.current = index;
    player.replaceChildren();
    $('dialog-title').textContent = describe(item);
    $('dialog-position').textContent = (index + 1) + ' / ' + state.filtered.length;
    previous.disabled = index === 0;
    next.disabled = index + 1 === state.filtered.length;
    if (!dialog.open) dialog.showModal();
    else if (document.activeElement?.disabled) $('close-dialog').focus();
    const asset = getPath(item, 'media');
    const social = socialLink(item);
    const youtube = youtubeId(item);
    const assetHost = asset ? new URL(asset, document.baseURI).hostname : '';
    if (item.type === 'video' && assetHost === 'res.cloudinary.com') {
      const waiting = document.createElement('p');
      waiting.textContent = 'Preverjam razpoložljivost videa …';
      waiting.setAttribute('role', 'status');
      player.append(waiting);
      let allowed = false;
      try {
        const response = await fetch('/api/gallery/video-status', {
          cache: 'no-store', signal: AbortSignal.timeout(5000)
        });
        allowed = response.ok && (await response.json()).playbackAllowed === true;
      } catch { /* Playback is paused if the quota service cannot confirm availability. */ }
      if (!dialog.open || waiting.parentNode !== player) return;
      waiting.remove();
      if (!allowed) {
        showMediaError(player, 'Predvajanje videov je začasno izklopljeno.');
        return;
      }
    }
    if (!asset && youtube) {
      showYouTube(player, youtube, describe(item));
    } else if (!asset && social) {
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
      video.addEventListener('error', () => {
        if (video.parentNode === player) showMediaError(player, 'Videoposnetka trenutno ni mogoče predvajati.');
      }, { once:true });
      player.append(video);
    } else {
      const img=document.createElement('img');img.alt=describe(item);
      img.addEventListener('error', () => {
        if (img.parentNode === player) showMediaError(player, 'Fotografije trenutno ni mogoče naložiti.');
      }, { once:true });
      img.src=asset;player.append(img);
    }
  }
  function showMediaError(player, message) {
    const note = document.createElement('p');
    note.setAttribute('role', 'status');
    note.textContent = message;
    player.replaceChildren(note);
  }
  $('collection-filter').addEventListener('change',applyFilters);
  typeFilter?.addEventListener('change',applyFilters);
  $('year-filter').addEventListener('change',applyFilters);
  $('load-more').addEventListener('click',addMore);
  $('close-dialog').addEventListener('click', () => dialog.close());
  previous.addEventListener('click', () => openItem(state.current - 1));
  next.addEventListener('click', () => openItem(state.current + 1));
  dialog.addEventListener('keydown', event => {
    if (player.contains(event.target) && player.querySelector('video, iframe')) return;
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (!step || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    openItem(state.current + step);
  });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) {
      const bounds = dialog.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
    }
  });
  dialog.addEventListener('close', () => {
    player.replaceChildren();
    state.current = -1;
    if (state.trigger?.isConnected) state.trigger.focus();
    state.trigger = null;
  });
  state.items = orderItems(websitePhotos);
  applyFilters();
  fetch('gallery/data/manifest.json').then(response => {if(!response.ok)throw Error('HTTP '+response.status);return response.json();})
    .then(manifest => {
      if (!manifest || !Array.isArray(manifest.items)) throw Error('Neveljaven katalog');
      state.assetBase = mediaBase(manifest.mediaBaseUrl);
      const available = manifest.items
        .filter(item => item?.approved === true && typeof item.id === 'string' &&
          /^\d{4}$/.test(item.id) && (photosOnly ? item.type === 'image' : ['video', 'image'].includes(item.type)))
        .filter(item => getPath(item, 'media') || socialLink(item) || youtubeId(item))
        .map(item => ({ ...item, collection: item.source === 'event' ? 'event' : 'archive' }));
      state.items = orderItems([...available, ...websitePhotos]);
      if (typeFilter) typeFilter.parentElement.hidden = !available.some(item => item.type === 'video');
      updateYears();
      $('gallery-notice').textContent = '';
      $('gallery-notice').hidden = true;
      applyFilters();
    }).catch(() => {
      $('gallery-notice').textContent = 'Dodatnih utrinkov trenutno ni mogoče naložiti.';
    });
})();
