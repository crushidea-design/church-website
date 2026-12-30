'use strict';
if (window === window.top) location.replace('/next/school/storybooks' + location.hash);
window.openLibrary = function (libraryData, loadImage, makeScript) {
  const {books, reading: lines} = libraryData;

  const byId = id => document.getElementById(id);
  const library = byId('library');
  const prepare = byId('prepare');
  const screen = byId('screen');
  const watch = byId('watch');
  const movie = byId('movie');
  const film = byId('film');
  byId('send').hidden = !!libraryData.localPreview;
  const controls = byId('controls');
  const seek = byId('seek');
  const start = byId('start');
  const resume = byId('resume');
  const reading = byId('reading');
  const script = byId('script');
  const jump = byId('jump');
  const read = byId('read');
  const continueReading = byId('continue-reading');
  let readingMode = false;
  const schoolRoute = '/next/school/storybooks';
  const previewDate = new URLSearchParams(parent.location.search).get('date');
  const preview = /^\d{4}-\d{2}-\d{2}$/.test(previewDate) ? '?date=' + previewDate : '';
  if (preview) byId('return').href += '&date=' + previewDate;
  byId('opening').hidden = true;
  const covers = new Map();
  function cover(name) {
    if (!covers.has(name)) {
      covers.set(name, loadImage(name).then(blob => URL.createObjectURL(blob)).catch(error => {
        covers.delete(name);
        throw error;
      }));
    }
    return covers.get(name);
  }
  cover('header').then(url => document.documentElement.style.setProperty('--cover-art', 'url(' + url + ')')).catch(() => {});
  library.hidden = false;
  const title = document.title;
  const collection = byId('collection');
  const volumes = [...new Set(books.map(item => item.testament + ' · ' + item.book))];
  collection.add(new Option('전체', ''));
  for (const volume of volumes) collection.add(new Option(volume, volume));
  collection.hidden = volumes.length < 2;
  collection.onchange = renderList;
  let selected, page, loading, ready, wakeLock, hideTimer;
  let pictures = [];
  let retryIntent = null;
  let reverse = false;

  const mirrorButton = byId('mirror');
  let mirror = false;
  try { mirror = localStorage.getItem('story:mirror') === 'on'; } catch { /* optional */ }
  function mirrorLabel() {
    mirrorButton.setAttribute('aria-pressed',String(mirror));
    mirrorButton.textContent = 'TV 미러링 최적화 ' + (mirror ? '켬' : '끔');
  }
  mirrorButton.onclick = () => {
    mirror = !mirror;
    try { localStorage.setItem('story:mirror', mirror?'on':'off'); } catch { /* optional */ }
    mirrorLabel();
  };
  mirrorLabel();
  const motion = window.createStoryDepth((enabled, disabled) => {
    mirrorButton.disabled=!enabled;
    for (const id of ['motion','motion-now']) {
      const button=byId(id);
      button.disabled=disabled;
      button.setAttribute('aria-pressed',String(enabled));
      button.textContent=(id==='motion'?'그림 ':'')+'움직임 '+(enabled?'켬':'끔');
    }
  });
  const player = byId('youtube-player');
  const external = byId('youtube-open');
  function hasYouTube(book) {
    return typeof book?.youtubeId === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(book.youtubeId);
  }
  function hasVideo(book) {
    return hasYouTube(book) || (libraryData.localPreview && book?.id===1 && book.video === true);
  }
  function unloadVideo() {
    player.replaceChildren();
    external.removeAttribute('href');
    player.hidden = external.hidden = true;
    film.hidden = false;
    if (!film.hasAttribute('src')) return;
    film.pause();
    film.removeAttribute('src');
    film.replaceChildren();
    film.load();
  }
  function closeVideo() {
    unloadVideo();
    if (movie.open) movie.close();
  }
  movie.addEventListener('close', () => { if (!movie.open) unloadVideo(); });
  window.addEventListener('pagehide', closeVideo);
  film.onerror = () => {
    if (movie.open && film.hasAttribute('src')) byId('movie-error').hidden = false;
  };
  watch.onclick = () => {
    if (!hasVideo(selected) || !screen.hidden || !prepare.open) return;
    motion.stop();
    byId('movie-error').hidden = true;
    byId('movie-title').textContent = selected.id + '화 · ' + selected.title;
    if (hasYouTube(selected)) {
      const frame = document.createElement('iframe');
      frame.title = selected.title;
      frame.referrerPolicy = 'strict-origin-when-cross-origin';
      frame.allow = 'encrypted-media; picture-in-picture; web-share; fullscreen';
      frame.allowFullscreen = true;
      frame.src = 'https://www.youtube-nocookie.com/embed/' + selected.youtubeId + '?playsinline=1&rel=0&cc_lang_pref=ko';
      player.replaceChildren(frame);
      external.href = 'https://www.youtube.com/watch?v=' + selected.youtubeId;
      film.hidden = true;
      player.hidden = external.hidden = false;
      movie.showModal();
      return;
    }
    if (!libraryData.localPreview) return;
    const path = '/api/local-storybooks/videos/01';
    const track = document.createElement('track');
    track.kind = 'captions';
    track.srclang = 'ko';
    track.label = '한국어';
    track.src = path + '.vtt';
    film.replaceChildren(track);
    film.src = path + '.mp4';
    movie.showModal();
    // A single native player. Authorised MP4s already include their own camera moves.
    film.play().catch(() => { /* The native play control remains available. */ });
  };
  function canMove(book, item, index) {
    if (window.storyPlanes?.select(book.id,index,item)) return true;
    return book.id <= 10 && !!item?.cue && item.shot?.[6] > 0;
  }
  function animatePage() {
    const image=pictures[page];
    if (!screen.classList.contains('words-only')) motion.play(image,image?.camera && {...image.camera,mirror});
  }
  byId('motion').onclick=byId('motion-now').onclick=()=>{
    motion.set(!motion.enabled);
    if (!screen.hidden) animatePage();
  };
  function lastRead(id, reading = false) {
    try { return Number(localStorage.getItem((reading ? 'storybook:read:' : 'storybook:page:') + id)) || 0; }
    catch { return 0; }
  }
  // The image's loading=lazy attribute does not defer authenticated fetches.
  function loadCover(img) {
    cover(img.dataset.cover).then(url => { img.src = url; }).catch(() => {});
  }
  const visibleCovers = typeof IntersectionObserver === 'function' && new IntersectionObserver(entries => {
    for (const {isIntersecting, target} of entries) {
      if (!isIntersecting || !target.isConnected || prepare.open || !screen.hidden) continue;
      visibleCovers.unobserve(target);
      loadCover(target);
    }
  });
  function observeCovers() {
    for (const img of byId('books').querySelectorAll('img[data-cover]:not([src])')) {
      if (visibleCovers) visibleCovers.observe(img);
      else loadCover(img);
    }
  }
  function renderList() {
    if (visibleCovers) visibleCovers.disconnect();
    const list = books.filter(item => !collection.value ||
      item.testament + ' · ' + item.book === collection.value);
    if (reverse) list.reverse();
    byId('total').textContent = list.length;
    byId('books').replaceChildren(...list.map(book => {
      const tile = document.createElement('a');
      tile.href = '#ep-' + book.id;
      tile.className = 'tile';
      tile.id = 'book-' + book.id;
      tile.innerHTML = '<span class="cover"><img alt="" loading="lazy"></span>' +
        '<span class="meta"><span></span><small></small></span><b></b>';
      tile.querySelector('img').toggleAttribute('data-project-view', !!book.camera?.some(page => page.project));
      tile.querySelector('img').dataset.cover = 'cover' + book.id;
      tile.querySelector('.meta span').textContent = book.id + '화';
      tile.querySelector('small').textContent = '그림 ' + book.pages.length + '장';
      tile.querySelector('b').textContent = book.title;
      const release = document.createElement('small');
      release.className = 'release';
      release.textContent = book.release + ' 공개';
      tile.append(release);
      return tile;
    }));
    if (!location.hash) observeCovers();
  }
  byId('order').onclick = () => {
    reverse = !reverse;
    byId('order').querySelector('span').textContent = reverse ? '최신화부터' : '1화부터';
    renderList();
  };
  byId('help').onclick = () => byId('guide').showModal();
  renderList();

  function disposePicture(image) {
    if (image?.camera) URL.revokeObjectURL(image.camera.depth);
    if (image?.fileUrl) URL.revokeObjectURL(image.fileUrl);
  }

  function releasePictures() {
    motion.stop();
    loading?.abort();
    for (const image of pictures) disposePicture(image);
    pictures = [];
    ready = false;
    retryIntent = null;
    clearPicture();
  }

  // Decide once per decoded image, using the area behind the signature.
  function signatureTone(image) {
    const sample = document.createElement('canvas');
    sample.width = 32;
    sample.height = 10;
    const ctx = sample.getContext('2d');
    if (!ctx) return 'day';
    const w = image.naturalWidth, h = image.naturalHeight;
    const sw = w * .16, sh = sw * 132 / 376;
    ctx.drawImage(image, w * .9973 - sw * .82, h * .9955 - sh * .76,
      sw * .68, sh * .55, 0, 0, sample.width, sample.height);
    const pixels = ctx.getImageData(0, 0, sample.width, sample.height).data;
    let light = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      light += pixels[i] * .299 + pixels[i+1] * .587 + pixels[i+2] * .114;
    }
    return light / (pixels.length / 4) < 116 ? 'night' : 'day';
  }

  async function loadPicture(book, index, signal, onRetry) {
    const [name, label] = book.pages[index];
    const item = book.camera?.[index];
    async function decode(file, depth) {
      const image = new Image();
      if (item?.project) image.setAttribute('data-project-view','');
      image.alt = label;
      image.draggable = false;
      const layer = document.createElement('div');
      layer.className = 'painting';
      layer.append(image);
      let timer;
      try {
        image.fileUrl = URL.createObjectURL(file);
        image.src = image.fileUrl;
        await Promise.race([image.decode(), new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Decode timeout')), 15000);
        })]);
        if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
        const stamp = document.createElement('div');
        stamp.setAttribute('aria-hidden','true');
        stamp.className = 'picture-frame';
        try { stamp.classList.add(signatureTone(image)); } catch { /* keep the day stamp */ }
        layer.append(stamp);
        if (depth && canMove(book,item,index)) {
          image.camera={...item,review:window.storyPlanes?.select(book.id,index,item),
            fullFrame:true, depth:URL.createObjectURL(depth)};
        }
        // Keep encoded files without retaining a whole chapter of decoded 4K pictures.
        if (index > 1) image.removeAttribute('src');
        return image;
      } catch (error) {
        disposePicture(image);
        throw error;
      } finally {
        clearTimeout(timer);
      }
    }

    if (item && /^[a-f0-9]{24}$/.test(item.key)) {
      let packed;
      try {
        packed = await loadImage('motion-' + item.key, signal, onRetry);
      } catch (error) {
        // Only missing or undecodable HD art may use a different file.
        if (signal.aborted || error?.status !== 404) throw error;
      }
      if (packed?.size > 4 && !signal.aborted) {
        const size = new DataView(await packed.slice(0, 4).arrayBuffer()).getUint32(0);
        if (size > 12 && size + 4 < packed.size) {
          try {
            return await decode(packed.slice(4, 4 + size, 'image/webp'), packed.slice(4 + size, packed.size, 'image/jpeg'));
          } catch (error) {
            if (signal.aborted) throw error;
          }
        }
      }
    }
    if (signal.aborted) return;
    const original = await loadImage(name, signal, onRetry);
    if (!signal.aborted) return decode(original);
  }

  // Only fully decoded pictures enter the cache. It belongs to this open episode.
  async function loadEpisode(book) {
    loading?.abort();
    loading = new AbortController();
    const { signal } = loading;
    const total = book.pages.length;
    const progress = byId('progress');
    const status = byId('status');
    const retries = new Map();
    let current = 0;
    let loaded = pictures.filter(Boolean).length;
    let failure;
    progress.max = total;
    function report() {
      status.dataset.state = retries.size ? 'retry' : 'loading';
      progress.value = loaded;
      const retry = retries.values().next().value;
      status.textContent = (retry || '그림 준비 중') + ' · ' + loaded + ' / ' + total;
    }
    report();
    start.textContent = '그림 준비 중';
    start.disabled = read.disabled = watch.disabled = true;
    resume.hidden = continueReading.hidden = true;

    async function worker() {
      while (current < total && !signal.aborted && !failure) {
        const index = current++;
        if (pictures[index]) continue;
        try {
          const image = await loadPicture(book, index, signal, (reason, attempt) => {
            if (signal.aborted) return;
            retries.set(index, reason + ' ' + (index + 1) + '번째 그림 재시도 중 (' + attempt + '/2)');
            report();
          });
          if (signal.aborted) { disposePicture(image); return; }
          pictures[index] = image;
          retries.delete(index);
          loaded++;
          report();
        } catch (error) {
          if (signal.aborted) return;
          if ([401, 403, 429].includes(error?.status)) {
            loading.abort();
            if (error.status !== 429) releasePictures();
            failed(error, index);
            return;
          }
          failure ??= { error, index };
        }
      }
    }

    function failed(error, index) {
      const reason = error?.storybook ? error.message : '이 그림을 열지 못했어요. 계속되면 담당 교역자에게 알려 주세요.';
      const denied = error?.status === 401 || error?.status === 403;
      progress.value = pictures.filter(Boolean).length;
      status.dataset.state = 'error';
      status.textContent = denied ? reason :
        (index + 1) + '번째 그림 · ' + reason + '\n' + total + '장 중 ' + progress.value + '장 준비 완료';
      start.textContent = denied ? '다시 시도' : '남은 그림만 다시 불러오기';
      start.disabled = read.disabled = watch.disabled = false;
    }

    await Promise.all(Array.from({ length: 3 }, worker));
    if (signal.aborted) return;
    if (failure) return failed(failure.error, failure.index);
    ready = true;
    retryIntent = null;
    const animated = pictures.some(img => img.camera?.review || img.camera?.shot?.[6]);
    byId('mirror').hidden = byId('motion').hidden = byId('motion-now').hidden = !animated;
    status.dataset.state = 'ready';
    status.textContent = '그림 ' + total + '장 준비 완료';
    start.disabled = read.disabled = watch.disabled = false;
    start.textContent = '그림만 상영하기';
  }

  function goHome() {
    clearScript();
    const oldId = selected?.id;
    closeVideo();
    if (prepare.open) prepare.close();
    if (!screen.hidden) stop();
    releasePictures();
    selected = null;
    document.title = title;
    parent.history.replaceState(parent.history.state, '', schoolRoute + preview);
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    observeCovers();
    if (oldId) byId('book-' + oldId)?.focus({ preventScroll: true });
  }

  function route() {
    const book = books.find(item => location.hash === '#ep-' + item.id);
    if (!book) return goHome();
    if (book === selected) return;
    clearScript();
    goHomeWithoutChangingLink();
    if (visibleCovers) visibleCovers.disconnect();
    selected = book;
    document.title = book.title + ' · ' + title;
    parent.history.replaceState(parent.history.state, '', schoolRoute + preview + location.hash);
    byId('cover').removeAttribute('src');
    byId('cover').toggleAttribute('data-project-view',!!book.camera?.some(page => page.project));
    cover('cover' + book.id).then(url => { if (selected === book) byId('cover').src = url; }).catch(() => {});
    byId('chapter').textContent = book.testament + ' · ' + book.book + ' · ' + book.id + '화';
    byId('name').textContent = book.title;
    byId('copy').hidden = true;
    watch.hidden = !hasVideo(book);
    prepare.showModal();
    byId('progress').hidden = true;
    releasePictures();
    // Browsing a chapter or watching a video should not download the entire book.
    byId('status').dataset.state = 'idle';
    byId('status').textContent = '상영이나 대본 보기를 누르면 그림을 준비해요.';
    byId('mirror').hidden = byId('motion').hidden = byId('motion-now').hidden = !book.camera?.some((item,i) => canMove(book,item,i));
    start.disabled = read.disabled = watch.disabled = false;
    start.textContent = '그림만 상영하기';
    read.hidden = lines?.[book.id]?.length !== book.pages.length;
    byId('script-actions').hidden = read.hidden || typeof makeScript !== 'function';
    const saved = lastRead(book.id), bookmark = lastRead(book.id, true);
    resume.hidden = !(saved > 0 && saved < book.pages.length - 1);
    continueReading.hidden = read.hidden || !(bookmark > 0 && bookmark < book.pages.length);
    resume.textContent = (saved + 1) + '번째 그림부터 이어 보기';
    continueReading.textContent = (bookmark + 1) + '장부터 이어 읽기';
  }
  function goHomeWithoutChangingLink() {
    closeVideo();
    if (prepare.open) prepare.close();
    if (!screen.hidden) stop();
    if (byId('guide').open) byId('guide').close();
  }

  // Keep one object URL for repeat downloads and manual opening in mobile browsers.
  const downloadScript = byId('download-script');
  const openScript = byId('open-script');
  const scriptError = byId('script-error');
  let scriptRequest;
  function clearScript() {
    scriptRequest = null;
    if (openScript.hasAttribute('href')) URL.revokeObjectURL(openScript.href);
    openScript.removeAttribute('href');
    openScript.hidden = scriptError.hidden = true;
    downloadScript.disabled = false;
    downloadScript.querySelector('span').textContent = '대본 내려받기';
  }
  window.addEventListener('pagehide', clearScript);
  downloadScript.onclick = async () => {
    if (!selected || downloadScript.disabled || byId('script-actions').hidden) return;
    const request = scriptRequest = Symbol();
    const id = selected.id;
    scriptError.hidden = true;
    try {
      if (openScript.hidden) {
        downloadScript.disabled = true;
        downloadScript.querySelector('span').textContent = '대본 준비 중…';
        const file = await makeScript(id);
        if (request !== scriptRequest || !prepare.open || movie.open) return;
        openScript.href = URL.createObjectURL(file);
        openScript.hidden = false;
      }
      const link = document.createElement('a');
      link.href = openScript.href;
      link.download = '한우리_씨앗반_구연동화_' + id + '화_낭독대본.pdf';
      link.hidden = true;
      prepare.append(link);
      link.click();
      link.remove();
    } catch {
      if (request === scriptRequest) scriptError.hidden = false;
    } finally {
      if (request === scriptRequest) {
        downloadScript.disabled = false;
        downloadScript.querySelector('span').textContent = '대본 내려받기';
      }
    }
  };

  window.addEventListener('hashchange', route);
  prepare.addEventListener('close', () => {
    if (!prepare.open && screen.hidden && selected) goHome();
  });
  byId('send').onclick = async () => {
    if (libraryData.localPreview) return;
    const url = location.origin + schoolRoute + '#ep-' + selected.id;
    if (navigator.share) {
      try { await navigator.share({ title: document.title, url }); return; }
      catch (err) { if (err.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(url);
      byId('send').lastChild.textContent = '링크를 복사했어요';
      setTimeout(() => { byId('send').lastChild.textContent = '이 이야기 공유하기'; }, 1800);
    } catch {
      byId('copy').value = url;
      byId('copy').hidden = false;
      byId('copy').select();
    }
  };

  // Cross-dissolve over an opaque painting, never through a blank screen.
  const picture = byId('picture');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let fade, releaseFrame;
  function clearPicture() {
    fade?.cancel();
    releaseFrame?.();
    releaseFrame=null;
    fade = null;
    picture.replaceChildren();
  }
  function paint(image) {
    image.removeAttribute('aria-hidden');
    const prior = picture.lastElementChild;
    if (prior === image) return;
    if (!prior || reducedMotion.matches || !image.animate) {
      clearPicture();
      picture.append(image);
      return;
    }
    if (fade) {
      // A second tap takes effect immediately. No queued transitions after the reader stops.
      fade.cancel();
      releaseFrame?.();
      picture.replaceChildren(prior);
    }
    releaseFrame=motion.freeze(prior);
    prior.setAttribute('aria-hidden', 'true');
    picture.append(image);
    const blend = image.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 680, easing: 'cubic-bezier(.42, 0, .33, 1)'
    });
    fade = blend;
    blend.onfinish = () => {
      if (blend !== fade) return;
      prior.remove();
      releaseFrame?.();
      releaseFrame=null;
      fade = null;
    };
  }
  function turn(index) {
    page = Math.max(0, Math.min(index, pictures.length - 1));
    pictures.forEach((img,index)=>{
      if (Math.abs(index-page)<=1) {
        if (!img.hasAttribute('src')) img.src=img.fileUrl;
      } else if (!img.isConnected) img.removeAttribute('src');
    });
    const layer=pictures[page].parentElement;
    if (picture.lastElementChild!==layer) {
      paint(layer);
      animatePage();
    }
    seek.value = page + 1;
    byId('count').textContent = (page + 1) + ' / ' + pictures.length;
    if (readingMode) renderScript();
    try { localStorage.setItem((readingMode ? 'storybook:read:' : 'storybook:page:') + selected.id, String(page)); } catch { /* optional */ }
    if (!controls.hidden) menu(true);
  }
  function menu(show) {
    clearTimeout(hideTimer);
    controls.hidden = !show;
    byId('toggle').setAttribute('aria-expanded', String(show));
    if (show) hideTimer = setTimeout(() => menu(false), 5000);
    else if (controls.contains(document.activeElement)) byId('toggle').focus({ preventScroll: true });
  }
  async function keepAwake() {
    if (!navigator.wakeLock || screen.hidden || document.hidden || wakeLock) return;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (screen.hidden || wakeLock) { await lock.release(); return; }
      wakeLock = lock;
      lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
    } catch { /* Some devices disallow wake locks in low power mode. */ }
  }
  document.addEventListener('visibilitychange', keepAwake);
  function fullScreen() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else if (screen.requestFullscreen) screen.requestFullscreen().catch(() => {});
  }
  document.addEventListener('fullscreenchange', () => {
    byId('expand').textContent = document.fullscreenElement ? '축소' : '전체 화면';
  });
  // Reader controls never appear on the TV projection. Persist the two positions separately.
  const sizes = [17, 20, 23, 26, 30];
  let sizeIndex = 1;
  try {
    const preferred = sizes.indexOf(Number(localStorage.getItem('storybook:font')));
    if (preferred >= 0) sizeIndex = preferred;
  } catch { /* optional */ }
  function resizeText(step) {
    sizeIndex = Math.min(sizes.length - 1, Math.max(0, sizeIndex + step));
    script.style.fontSize = sizes[sizeIndex] + 'px';
    byId('smaller').disabled = sizeIndex === 0;
    byId('larger').disabled = sizeIndex === sizes.length - 1;
    if (step) {
      checkScroll();
      try { localStorage.setItem('storybook:font', sizes[sizeIndex]); } catch { /* optional */ }
    }
  }
  const moreLines = byId('more-lines');
  function checkScroll() {
    moreLines.hidden = script.scrollHeight - script.clientHeight - script.scrollTop <= 2;
  }
  script.addEventListener('scroll', checkScroll, { passive: true });
  if (window.ResizeObserver) new ResizeObserver(checkScroll).observe(script);
  moreLines.onclick = () => {
    const lineHeight = parseFloat(getComputedStyle(script).lineHeight);
    script.scrollBy({ top: Math.max(lineHeight, script.clientHeight - lineHeight * 1.35),
      behavior: reducedMotion.matches ? 'instant' : 'smooth' });
  };
  function renderScript() {
    const content = document.createDocumentFragment();
    function add(tag, text, style) {
      const block = document.createElement(tag);
      if (style) block.className = style;
      block.textContent = text;
      content.append(block);
      return block;
    }
    add('h2', selected.pages[page][1]).id = 'scene';
    for (const line of lines[selected.id][page]) {
      if (line.heading) add('h3', line.heading);
      if (line.cue) add('aside', line.cue, 'cue');
      add('p', line.text);
      if (line.reply) add('aside', line.reply, 'reply');
      if (line.answer) add('aside', '예시 답 · ' + line.answer, 'reply');
    }
    script.replaceChildren(content);
    script.scrollTop = 0;
    checkScroll();
    jump.value = page;
    byId('read-prev').disabled = page === 0;
    byId('read-next').firstElementChild.textContent = page === pictures.length - 1 ? '마침' : '다음';
  }
  function setReader(active) {
    readingMode = active;
    screen.classList.toggle('reader', active);
    byId('touch').hidden = active;
    reading.hidden = byId('reader-head').hidden = byId('reader-nav').hidden = !active;
    screen.classList.remove('words-only');
    byId('text-only').setAttribute('aria-pressed', 'false');
    byId('text-only').textContent = '대본만';
    if (!active) return;
    byId('reader-title').textContent = selected.id + '화 · ' + selected.title;
    jump.replaceChildren(...selected.pages.map((entry, i) =>
      new Option((i + 1) + ' / ' + pictures.length + '　' + entry[1], String(i))));
    resizeText(0);
  }
  byId('text-only').onclick = () => {
    const only = screen.classList.toggle('words-only');
    if (only) motion.stop(); else animatePage();
    byId('text-only').textContent = only ? '그림 보기' : '대본만';
    byId('text-only').setAttribute('aria-pressed', String(only));
  };
  byId('cues').onclick = () => {
    const hidden = script.classList.toggle('no-hints');
    checkScroll();
    byId('cues').setAttribute('aria-pressed', String(!hidden));
    byId('cues').textContent = hidden ? '읽기 도움 끔' : '읽기 도움 켬';
  };
  byId('smaller').onclick = () => resizeText(-1);
  byId('larger').onclick = () => resizeText(1);
  byId('leave').onclick = goHome;
  byId('read-next').onclick = () => {
    if (page < pictures.length - 1) turn(page + 1);
    else {
      try { localStorage.removeItem('storybook:read:' + selected.id); } catch { /* optional */ }
      goHome();
    }
  };
  byId('read-prev').onclick = () => turn(page - 1);
  jump.onchange = () => turn(Number(jump.value));
  read.onclick = () => show(0, true);
  continueReading.onclick = () => show(lastRead(selected.id, true), true);
  async function show(index, withScript = false) {
    if (!ready) {
      if (start.disabled) return;
      const book = selected;
      byId('progress').hidden = false;
      retryIntent = { index, withScript };
      await loadEpisode(book);
      if (!ready || selected !== book || movie.open || !prepare.open) return;
    }
    setReader(withScript);
    screen.hidden = false;
    prepare.close();
    library.hidden = true;
    document.body.classList.add('showing');
    byId('label').textContent = selected.id + '화 · ' + selected.title;
    seek.max = pictures.length;
    byId('expand').hidden = !document.fullscreenEnabled;
    menu(false);
    turn(index);
    if (!readingMode && document.fullscreenEnabled && !document.fullscreenElement) fullScreen();
    keepAwake();
  }
  function stop() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    wakeLock?.release().catch(() => {});
    wakeLock = null;
    menu(false);
    screen.hidden = true;
    library.hidden = false;
    document.body.classList.remove('showing');
  }
  start.onclick = () => show(retryIntent?.index ?? 0, retryIntent?.withScript ?? false);
  resume.onclick = () => show(lastRead(selected.id));
  byId('exit').onclick = goHome;
  byId('toggle').onclick = () => menu(controls.hidden);
  byId('hide').onclick = () => menu(false);
  byId('first').onclick = () => turn(0);
  byId('expand').onclick = fullScreen;
  byId('next').onclick = () => turn(page + 1);
  byId('prev').onclick = () => turn(page - 1);
  seek.oninput = () => turn(Number(seek.value) - 1);

  let origin;
  const touch = byId('touch');
  touch.addEventListener('touchstart', e => {
    origin = e.touches.length === 1 ? e.touches[0] : null;
  }, { passive: true });
  touch.addEventListener('touchend', e => {
    if (!origin) return;
    const dx = e.changedTouches[0].clientX - origin.clientX;
    const dy = e.changedTouches[0].clientY - origin.clientY;
    origin = null;
    if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy)) {
      e.preventDefault();
      turn(page + (dx < 0 ? 1 : -1));
    }
  }, { passive: false });
  window.addEventListener('keydown', event => {
    if (screen.hidden || event.altKey || event.ctrlKey || event.metaKey) return;
    if (readingMode) {
      if (event.key === 'Escape') goHome();
      else if (event.target === jump) return;
      else if (event.key === 'ArrowRight') turn(page + 1);
      else if (event.key === 'ArrowLeft') turn(page - 1);
      else return;
      event.preventDefault();
      return;
    }
    if (controls.contains(event.target) && event.key !== 'Escape') return;
    switch (event.key) {
      case 'ArrowRight': case 'PageDown': case ' ': turn(page + 1); break;
      case 'ArrowLeft': case 'PageUp': turn(page - 1); break;
      case 'Home': turn(0); break;
      case 'End': turn(pictures.length - 1); break;
      case 'Enter': menu(controls.hidden); break;
      case 'Escape': if (controls.hidden) goHome(); else menu(false); break;
      default: return;
    }
    event.preventDefault();
  });
  route();
};

// One GPU surface per player. The original picture remains in the DOM for print,
// context loss, reduced motion, unsupported hardware and late decodes.
window.createStoryDepth = function (changed) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let on = !reduce.matches;
  try { on = on && localStorage.getItem('story:motion') !== 'off'; } catch { /* optional */ }
  let gl, program, textures, frame, serial = 0, active, unsupported = false;
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none';
  let pending, timer, slide;
  function stop() {
    if (slide) {
      slide.animation.cancel();
      slide=null;
    }
    serial++;
    clearTimeout(timer);
    if (pending) pending.style.removeProperty('transform');
    pending = null;
    cancelAnimationFrame(frame);
    canvas.remove();
    active = null;
  }
  // Preserve the frame the reader actually saw, even when the next page is still decoding.
  function freeze(layer) {
    if (slide?.image.parentElement === layer) {
      const old=slide;
      slide=null;
      old.animation.pause();
      return () => old.animation.cancel();
    }
    if (pending && pending.parentElement === layer) {
      const old=pending;
      pending=null;
      return () => old.style.removeProperty('transform');
    }
    if (canvas.parentElement !== layer) return;
    const still=document.createElement('canvas');
    still.width=canvas.width;
    still.height=canvas.height;
    still.style.cssText=canvas.style.cssText;
    still.setAttribute('aria-hidden','true');
    const ctx=still.getContext('2d',{alpha:false});
    if (!ctx) return;
    ctx.drawImage(canvas,0,0);
    layer.append(still);
    return () => {still.remove();still.width=still.height=0;};
  }
  function fail() {
    stop();
    unsupported = true;
    on = false;
    changed(false, true);
  }
  canvas.addEventListener('webglcontextlost', fail);
  function init() {
    gl = canvas.getContext('webgl2', {alpha:false, antialias:false, depth:false, preserveDrawingBuffer:true});
    if (!gl || gl.getParameter(gl.MAX_TEXTURE_SIZE) < 3840) throw Error('No 4K texture');
    program = gl.createProgram();
    function add(type, source) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, '#version 300 es\n' + source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    add(gl.VERTEX_SHADER, `
      out vec2 uv;
      void main(){
        vec2 p=vec2(float((gl_VertexID<<1)&2), float(gl_VertexID&2));
        uv=vec2(p.x,1.-p.y); gl_Position=vec4(p*2.-1.,0.,1.);
      }`);
    add(gl.FRAGMENT_SHADER, `
      precision highp float;
      in vec2 uv;
      uniform sampler2D paper, depthMap;
      uniform vec4 cam;
      uniform float lod;
      uniform bool wide;
      uniform bool fit;
      out vec4 color;
      uniform int planeCount, scene;
      uniform vec3 views[7];
      uniform vec3 subject;
      vec4 matte(int i, vec2 p) {
        vec2 scale=vec2(672.,378.);
        vec2 q=clamp(p,.5/scale,1.-.5/scale);
        q.y=(q.y+float(i-1))/float(planeCount-1);
        return textureLod(depthMap,q,0.);
      }
      vec3 paperAt(vec2 p) { return textureLod(paper,p,lod).rgb; }
      vec3 composite() {
        vec2 center=(uv+subject.yz)/subject.x;
        float separation=smoothstep(1.,scene<300 ? 1.036 : 1.048,subject.x);
        if (separation==0.) return paperAt(center);
        float left=1.;
        vec3 result=vec3(0.);
        for (int i=6;i>=0;i--) {
          if (i>=planeCount) continue;
          vec3 v=views[i];
          if (scene==111 && i==1) v=mix(views[0],v,smoothstep(.321,.488,center.y));
          vec2 p=(uv+v.yz)/v.x;
          float a=i==0 ? 1. : matte(i,p).r;
          if (a<.0001) continue;
          vec3 paint=paperAt(p);
          if (i+1<planeCount) {
            vec4 cover=matte(i+1,p);
            if (cover.a>0.) {
              vec2 shift=(255.*cover.gb-128.)/vec2(672.,378.);
              paint=mix(paint,textureLod(paper,p+shift,max(1.,lod)).rgb,cover.a);
            }
          }
          result+=left*a*paint;
          left*=1.-a;
          if (left<.0001) break;
        }
        return mix(paperAt(center),result,separation);
      }
      void main(){
        if (planeCount>0) {
          color=vec4(composite(),1.);
          return;
        }
        if (wide && (uv.y < .06 || uv.y >= .94)) {
          color=vec4(vec3(20.,26.,22.)/255.,1.);
          return;
        }
        vec2 base=(uv+cam.xy)/cam.z;
        // One sample per ray. Average depth over broad areas so detail and
        // outlines do not split into multiple translucent copies as we move.
        float z=textureLod(depthMap,base,5.5).r;
        float edge=smoothstep(0.,.06,min(uv.x,1.-uv.x));
        vec2 coord=base+vec2(edge*cam.w*(.5-z)/cam.z,0.);
        if(fit) coord.x=.94-abs(.94-abs(coord.x));
        color=vec4(textureLod(paper,coord,lod).rgb,1.);
      }`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('GPU program');
    gl.useProgram(program);
    textures = ['paper','depthMap'].map((name,i) => {
      gl.uniform1i(gl.getUniformLocation(program,name),i);
      return gl.createTexture();
    });
  }
  function upload(i, image) {
    gl.activeTexture(gl.TEXTURE0+i);
    gl.bindTexture(gl.TEXTURE_2D,textures[i]);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  async function play(image, settings) {
    stop();
    const review=window.storyPlanes && settings?.review;
    if (!on || (!review && !settings?.shot?.[6]) || !settings.depth || !image) return;
    const token = serial;
    const [za,xa,ya,targetZoom,xb,yb,shotSeconds] = settings.shot;
    let zb=targetZoom, seconds=shotSeconds;
    let wait=settings.cue?.wait || 0;
    let returnSeconds=settings.cue && settings.project && zb>100
      ? Math.max(3.5,Math.min(6,(zb-100)/13)) : 0;
    let pause=.85;
    // The script cue gives both the delay in ms and its fraction of this page.
    // Fit the move inside that estimated reading time. Never delay a manual turn.
    const fraction=settings.cue?.window?.[0];
    if (settings.fit && zb===100 && wait>0 && fraction>0 && fraction<1) {
      seconds=Math.min(seconds,Math.max(3,(.8/fraction-1)*wait/1000));
    }
    if (returnSeconds && wait>0 && fraction>0 && fraction<1) {
      const span=wait/1000/fraction;
      const budget=span-Math.max(1.6,Math.min(3.5,.2*span));
      if (budget<wait/1000+seconds+pause+returnSeconds) {
        pause=.62;
        if (za===100) zb=Math.min(zb,160);
        const available=Math.max(0,budget-wait/1000-pause);
        seconds=Math.min(seconds,Math.max(2.3,seconds*.55,available*.55));
        returnSeconds=Math.min(returnSeconds,Math.max(2.65,available-seconds));
        wait=Math.max(0,Math.min(wait,Math.floor((budget-seconds-pause-returnSeconds)*1000)));
      }
    }
    const reserved = settings.project && !settings.fullFrame;
    const wide = reserved && settings.wide === true;
    const fit = reserved && settings.fit === true;
    function endpoint(zoom,x,y) {
      const m=zoom/100-1;
      if (wide) return [1+m,m*x/100,.88*m*y/100-.06];
      if (fit && zoom===100) return [1,-.03,0];
      const f=1+m+(reserved ? (1/.94-1)*Math.max(0,1-m/.21) : 0);
      return [f,Math.max(0,f*(reserved ? .94 : 1)-1)*x/100,m*y/100];
    }
    const start=endpoint(za,xa,ya), finish=endpoint(zb,xb,yb);
    const whole=endpoint(100,50,50);
    if (review) wait=review.wait;
    const duration=review ? review.frames.at(-1)[0]/24 : seconds+(returnSeconds ? pause+returnSeconds : 0);
    function pose(elapsed) {
      if (review) {
        const values=window.storyPlanes.pose(review,elapsed);
        const [zoom,x,y]=values.slice(3,6);
        return {zoom,x,y,values};
      }
      const t=Math.min(1,elapsed/seconds);
      if (token !== serial) return;
      const v = Math.min(1,Math.max(0,(t-.025)/.95));
      let u = v*v*v*(10+v*(-15+6*v));
      if (Math.abs(start[0]-finish[0])>.5)
        u = (start[0]*Math.pow(finish[0]/start[0],u)-start[0])/(finish[0]-start[0]);
      const f=Math.max(0,Math.min(1,(elapsed-seconds-pause)/(returnSeconds||1)));
      const ease=f*f*(3-2*f);
      const pull=finish[0]>whole[0]+.001
        ? (finish[0]*Math.pow(whole[0]/finish[0],ease)-finish[0])/(whole[0]-finish[0]) : ease;
      const mix = i => (start[i]*(1-u)+finish[i]*u)*(1-pull)+whole[i]*pull;
      const zoom=mix(0);
      return {x:mix(1), y:mix(2), zoom, u, pull};
    }
    // Mirror the same timed camera path with compositor transforms only.
    // No second 4K texture, depth-map decode, canvas copy or per-frame JS.
    if (settings.mirror && settings.fullFrame) {
      if (!image.animate) return;
      const steps=Math.ceil(duration*10);
      const keys=Array.from({length:steps+1},(_,i)=>{
        const {x,y,zoom}=pose(duration*i/steps);
        return {transform:`translate(${-100*x}%,${-100*y}%) scale(${zoom})`};
      });
      try {
        slide={image, animation:image.animate(keys,{duration:duration*1000,delay:wait,fill:'both'})};
      } catch { /* Keep the full painting visible on older devices. */ }
      return;
    }
    // Do not flash the answer (e.g. the globe) while the depth texture decodes.
    if (review || (settings.cue && settings.project && !wide)) {
      const initial=pose(0);
      pending = image;
      image.style.transform = `translate(${-100*initial.x}%,${-100*initial.y}%) scale(${initial.zoom})`;
    }
    const map = new Image();
    map.src = settings.depth;
    try { await Promise.all([image.decode(),map.decode()]); } catch { if (token===serial) stop(); return; }
    if (token !== serial || !image.isConnected) return;
    try {
      if (!gl) init();
      gl.uniform1i(gl.getUniformLocation(program,'fit'), fit ? 1 : 0);
      gl.uniform1i(gl.getUniformLocation(program,'wide'), wide ? 1 : 0);
      const dir = Math.abs(xb-xa)>20 ? Math.sign(xb-xa) : settings.sign;
      const cam = gl.getUniformLocation(program,'cam'), lod = gl.getUniformLocation(program,'lod');
      upload(0,image);
      let weights;
      if (review) {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D,textures[1]);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        try { weights=window.storyPlanes.upload(gl,map,review); }
        catch { stop(); return; }
      } else upload(1,map);
      const views=gl.getUniformLocation(program,'views[0]');
      const subject=gl.getUniformLocation(program,'subject');
      gl.uniform1i(gl.getUniformLocation(program,'planeCount'),weights?.length || 0);
      gl.uniform1i(gl.getUniformLocation(program,'scene'),review?.id || 0);
      if (gl.getError() !== gl.NO_ERROR) return fail();
      let began, last = -100;
      function draw(elapsed) {
        const {x,y,zoom,u,pull,values}=pose(elapsed);
        if (weights) {
          gl.uniform3fv(views,window.storyPlanes.transforms(weights,values));
          gl.uniform3f(subject,zoom,x,y);
        } else {
          const phase=za===100 ? u : zb===100 ? u-1 : u-.5;
          const shift=dir*phase*(1-pull)*Math.min(.045*(zoom-1),settings.deep ? .0035 : .002);
          gl.uniform4f(cam,x,y,zoom,shift);
        }
        gl.uniform1f(lod,Math.max(0,Math.log2(image.naturalWidth/(canvas.width*zoom))-.35));
        gl.drawArrays(gl.TRIANGLES,0,3);
      }
      function resize() {
        const box=image.parentElement.getBoundingClientRect();
        const pixels=Math.min(box.width,box.height*16/9)*devicePixelRatio;
        const width=review ? Math.max(960,Math.min(1920,Math.ceil(pixels/16)*16))
          : Math.max(1920,Math.min(3840,Math.ceil(pixels/16)*16));
        if (canvas.width!==width) {
          canvas.width=width;canvas.height=width*9/16;
          gl.viewport(0,0,width,canvas.height);
        }
        draw(last<0?0:last);
      }
      function tick(now) {
        if (token!==serial) return;
        if (began===undefined) began=now;
        const t=Math.min(duration,(now-began)/1000);
        if (t-last>=1/30 || t===duration) {draw(t);last=t;}
        if (t<duration) frame=requestAnimationFrame(tick);
      }
      active=resize;
      resize();
      image.after(canvas);
      if (pending) pending.style.removeProperty('transform');
      pending=null;
      if (wait) timer=setTimeout(()=>{ if (token===serial) frame=requestAnimationFrame(tick); },wait);
      else frame=requestAnimationFrame(tick);
    } catch { fail(); }
  }
  window.addEventListener('resize',()=>active?.());
  document.addEventListener('fullscreenchange',()=>active?.());
  function set(value,save=true) {
    on=Boolean(value && !unsupported && !reduce.matches);
    if (!on) stop();
    if (save) {try { localStorage.setItem('story:motion',on?'on':'off'); } catch { /* optional */ }}
    changed(on,unsupported||reduce.matches);
  }
  reduce.addEventListener?.('change',()=>set(false,false));
  changed(on,reduce.matches);
  return {play, stop, freeze, set, get enabled(){return on;}};
};
