'use strict';
if (window === window.top) location.replace('/next/school/storybooks' + location.hash);
window.openLibrary = function (libraryData, loadImage) {
  const {books, reading: lines} = libraryData;

  const byId = id => document.getElementById(id);
  const library = byId('library');
  const prepare = byId('prepare');
  const screen = byId('screen');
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
    if (!covers.has(name)) covers.set(name, loadImage(name).then(blob => URL.createObjectURL(blob)));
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
  let reverse = false;

  function lastRead(id, reading = false) {
    try { return Number(localStorage.getItem((reading ? 'storybook:read:' : 'storybook:page:') + id)) || 0; }
    catch { return 0; }
  }
  function renderList() {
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
      cover('cover' + book.id).then(url => { tile.querySelector('img').src = url; }).catch(() => {});
      tile.querySelector('.meta span').textContent = book.id + '화';
      tile.querySelector('small').textContent = '그림 ' + book.pages.length + '장';
      tile.querySelector('b').textContent = book.title;
      const release = document.createElement('small');
      release.className = 'release';
      release.textContent = book.release + ' 공개';
      tile.append(release);
      return tile;
    }));
  }
  byId('order').onclick = () => {
    reverse = !reverse;
    byId('order').querySelector('span').textContent = reverse ? '최신화부터' : '1화부터';
    renderList();
  };
  byId('help').onclick = () => byId('guide').showModal();
  renderList();

  function releasePictures() {
    loading?.abort();
    for (const image of pictures) {
      if (image?.src.startsWith('blob:')) URL.revokeObjectURL(image.src);
    }
    pictures = [];
    ready = false;
    clearPicture();
  }

  // Retain this episode's encoded pictures in the tab, without a site-wide service worker.
  async function loadEpisode(book) {
    releasePictures();
    loading = new AbortController();
    const { signal } = loading;
    let current = 0;
    let loaded = 0;
    const total = book.pages.length;
    const progress = byId('progress');
    const status = byId('status');
    progress.max = total;
    progress.value = 0;
    status.textContent = '그림을 준비하고 있어요.';
    start.textContent = '그림 준비 중';
    start.disabled = true;
    resume.hidden = true;
    read.disabled = true;
    continueReading.hidden = true;
    read.hidden = lines?.[book.id]?.length !== total;
    async function worker() {
      while (current < total && !signal.aborted) {
        const index = current++;
        const [name, label] = book.pages[index];
        const blob = await loadImage(name);
        if (signal.aborted) return;
        const image = new Image();
        pictures[index] = image;
        image.alt = label;
        image.draggable = false;
        await new Promise((resolve, reject) => {
          image.onload = resolve;
          image.onerror = reject;
          image.src = URL.createObjectURL(blob);
        });
        if (signal.aborted) return;
        progress.value = ++loaded;
        status.textContent = '그림 준비 중 · ' + loaded + ' / ' + total;
      }
    }
    const timeout = setTimeout(() => {
      if (!signal.aborted) failed();
    }, 60000);
    function failed() {
      releasePictures();
      status.textContent = '그림을 모두 불러오지 못했어요. 연결을 확인해 주세요.';
      start.textContent = '다시 불러오기';
      start.disabled = false;
    }
    try {
      await Promise.all(Array.from({ length: 3 }, worker));
      if (signal.aborted) return;
      ready = true;
      status.textContent = '그림 ' + total + '장 준비 완료';
      start.disabled = false;
      start.textContent = '그림만 상영하기';
      read.disabled = false;
      const bookmark = lastRead(book.id, true);
      if (!read.hidden && bookmark > 0 && bookmark < total) {
        continueReading.hidden = false;
        continueReading.textContent = (bookmark + 1) + '장부터 이어 읽기';
      }
      const saved = lastRead(book.id);
      if (saved > 0 && saved < total - 1) {
        resume.hidden = false;
        resume.textContent = (saved + 1) + '번째 그림부터 이어 보기';
      }
    } catch {
      if (!signal.aborted) failed();
    } finally {
      clearTimeout(timeout);
    }
  }

  function goHome() {
    const oldId = selected?.id;
    if (prepare.open) prepare.close();
    if (!screen.hidden) stop();
    releasePictures();
    selected = null;
    document.title = title;
    parent.history.replaceState(parent.history.state, '', schoolRoute + preview);
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    if (oldId) byId('book-' + oldId)?.focus({ preventScroll: true });
  }

  function route() {
    const book = books.find(item => location.hash === '#ep-' + item.id);
    if (!book) return goHome();
    if (book === selected) return;
    goHomeWithoutChangingLink();
    selected = book;
    document.title = book.title + ' · ' + title;
    parent.history.replaceState(parent.history.state, '', schoolRoute + preview + location.hash);
    byId('cover').removeAttribute('src');
    cover('cover' + book.id).then(url => { if (selected === book) byId('cover').src = url; }).catch(() => {});
    byId('chapter').textContent = book.testament + ' · ' + book.book + ' · ' + book.id + '화';
    byId('name').textContent = book.title;
    byId('copy').hidden = true;
    prepare.showModal();
    loadEpisode(book);
  }
  function goHomeWithoutChangingLink() {
    if (prepare.open) prepare.close();
    if (!screen.hidden) stop();
    if (byId('guide').open) byId('guide').close();
  }
  window.addEventListener('hashchange', route);
  prepare.addEventListener('close', () => {
    if (!prepare.open && screen.hidden && selected) goHome();
  });
  byId('send').onclick = async () => {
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
  let fade;
  function clearPicture() {
    fade?.cancel();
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
      picture.replaceChildren(prior);
    }
    prior.setAttribute('aria-hidden', 'true');
    picture.append(image);
    const blend = image.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 680, easing: 'cubic-bezier(.42, 0, .33, 1)'
    });
    fade = blend;
    blend.onfinish = () => {
      if (blend !== fade) return;
      prior.remove();
      fade = null;
    };
  }
  function turn(index) {
    page = Math.max(0, Math.min(index, pictures.length - 1));
    paint(pictures[page]);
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
  function show(index, withScript = false) {
    if (!ready) return loadEpisode(selected);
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
  start.onclick = () => show(0);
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
