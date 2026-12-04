/*
 * Vasavi Magazine reader
 * PDF.js renders the original PDF pages; this file owns page state and the
 * CSS 3D page-turn animation. It deliberately does not use a flipbook plugin.
 */
(() => {
  'use strict';

  const byId = (id) => document.getElementById(id);
  const el = {
    intro: byId('intro'), reader: byId('reader'), open: byId('openNow'),
    loading: byId('loading'), loadingMessage: byId('loadingMessage'), error: byId('error'),
    viewport: byId('bookViewport'), turn: byId('turnSheet'),
    leftPaper: byId('leftPaper'), rightPaper: byId('rightPaper'), singlePaper: byId('singlePaper'),
    leftCanvas: byId('leftCanvas'), rightCanvas: byId('rightCanvas'), singleCanvas: byId('singleCanvas'),
    frontCanvas: byId('turnFrontCanvas'), backCanvas: byId('turnBackCanvas'),
    current: byId('pageCurrent'), total: byId('pageTotal'), prev: byId('prevBtn'), next: byId('nextBtn'),
    home: byId('homeBtn'), fullscreen: byId('fullscreenBtn')
  };

  const CONFIG = window.MAGAZINE_CONFIG || {};
  const pdfUrl = CONFIG.pdfUrl || './magzine.pdf.pdf';
  const pdfWorkerUrl = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  const TURN_MS = 820;
  const MAX_RENDER_CACHE = 8;
  const SINGLE_QUERY = '(max-width: 700px), (orientation: portrait) and (max-width: 900px)';

  let pdfDocument = null;
  let spreads = [];
  let spreadIndex = 0;
  let singlePage = 1;
  let mode = 'spread';
  let isAnimating = false;
  let isOpening = false;
  let hasOpenedOnce = false;
  let renderCache = new Map();
  let renderTasks = new Map();
  let pointerStart = null;
  let resizeTimer = null;

  function setError(message) {
    el.loading.classList.add('hidden');
    el.error.textContent = message;
    el.error.classList.remove('hidden');
  }

  function makePetals() {
    const layer = byId('petals');
    if (!layer || layer.childElementCount) return;
    for (let i = 0; i < 26; i += 1) {
      const petal = document.createElement('span');
      petal.className = 'petal';
      petal.style.left = `${Math.random() * 100}%`;
      petal.style.animationDelay = `${Math.random() * 0.9}s`;
      petal.style.animationDuration = `${2 + Math.random() * 1.5}s`;
      layer.appendChild(petal);
    }
  }

  function startOpening() {
    if (isOpening) return;
    isOpening = true;
    el.open.disabled = true;
    el.intro.classList.add('cutting');
    makePetals();
    window.setTimeout(() => el.intro.classList.add('opening'), 1200);
    window.setTimeout(async () => {
      el.intro.classList.add('hidden');
      el.reader.classList.remove('hidden');
      isOpening = false;
      if (!hasOpenedOnce) await loadMagazine();
      else await refreshVisiblePages();
    }, 2250);
  }

  function buildSpreads(pageCount) {
    const result = [{ left: null, right: 1 }];
    for (let page = 2; page <= pageCount; page += 2) {
      result.push({ left: page, right: page + 1 <= pageCount ? page + 1 : null });
    }
    return result;
  }

  function getMode() {
    return window.matchMedia(SINGLE_QUERY).matches ? 'single' : 'spread';
  }

  function modeChanged() {
    const nextMode = getMode();
    if (!pdfDocument || nextMode === mode || isAnimating) return;

    if (nextMode === 'single') {
      const currentSpread = spreads[spreadIndex] || spreads[0];
      singlePage = currentSpread.left || currentSpread.right || 1;
    } else {
      spreadIndex = singlePage <= 1 ? 0 : Math.ceil((singlePage - 1) / 2);
      spreadIndex = Math.max(0, Math.min(spreadIndex, spreads.length - 1));
    }
    mode = nextMode;
    el.viewport.classList.toggle('is-single', mode === 'single');
    el.viewport.classList.toggle('is-spread', mode === 'spread');
    el.turn.className = 'turn-sheet';
    el.turn.style.transform = '';
    refreshVisiblePages().catch(error => setError(error.message || 'Unable to resize the magazine pages.'));
  }

  function pageBoxSize(canvas) {
    const box = canvas.parentElement.getBoundingClientRect();
    return { width: Math.max(1, box.width), height: Math.max(1, box.height) };
  }

  async function getRenderedPage(pageNumber, targetWidth, targetHeight) {
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.6);
    const wantedWidth = Math.ceil(targetWidth * pixelRatio);
    const wantedHeight = Math.ceil(targetHeight * pixelRatio);
    const cached = renderCache.get(pageNumber);
    if (cached && cached.width >= wantedWidth * 0.94 && cached.height >= wantedHeight * 0.94) {
      renderCache.delete(pageNumber);
      renderCache.set(pageNumber, cached);
      return cached;
    }

    const taskKey = `${pageNumber}:${wantedWidth}x${wantedHeight}`;
    if (renderTasks.has(taskKey)) return renderTasks.get(taskKey);

    const task = (async () => {
      const page = await pdfDocument.getPage(pageNumber);
      const baseViewport = page.getViewport({ scale: 1 });
      const fitScale = Math.min(wantedWidth / baseViewport.width, wantedHeight / baseViewport.height);
      const viewport = page.getViewport({ scale: fitScale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const context = canvas.getContext('2d', { alpha: false });
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({
        canvasContext: context,
        viewport,
        background: 'rgb(255,255,255)'
      }).promise;
      page.cleanup();

      const entry = { canvas, width: canvas.width, height: canvas.height };
      renderCache.delete(pageNumber);
      renderCache.set(pageNumber, entry);
      while (renderCache.size > MAX_RENDER_CACHE) {
        const oldestPage = renderCache.keys().next().value;
        renderCache.delete(oldestPage);
      }
      return entry;
    })().finally(() => renderTasks.delete(taskKey));

    renderTasks.set(taskKey, task);
    return task;
  }

  async function paintPage(canvas, pageNumber) {
    const paper = canvas.parentElement;
    if (!pageNumber) {
      paper.classList.add('paper-empty');
      canvas.width = 1;
      canvas.height = 1;
      return;
    }

    paper.classList.remove('paper-empty');
    const size = pageBoxSize(canvas);
    const rendered = await getRenderedPage(pageNumber, size.width, size.height);
    canvas.width = rendered.width;
    canvas.height = rendered.height;
    const context = canvas.getContext('2d', { alpha: false });
    context.drawImage(rendered.canvas, 0, 0);
    canvas.dataset.page = String(pageNumber);
  }

  async function paintSpread(spread, leftCanvas = el.leftCanvas, rightCanvas = el.rightCanvas) {
    await Promise.all([
      paintPage(leftCanvas, spread.left),
      paintPage(rightCanvas, spread.right)
    ]);
  }

  async function paintSingle(pageNumber, canvas = el.singleCanvas) {
    await paintPage(canvas, pageNumber);
  }

  function updateControls() {
    if (!pdfDocument) return;
    const lastPage = pdfDocument.numPages;
    if (mode === 'single') {
      el.current.textContent = String(singlePage);
      el.prev.disabled = singlePage <= 1 || isAnimating;
      el.next.disabled = singlePage >= lastPage || isAnimating;
    } else {
      const spread = spreads[spreadIndex];
      if (spreadIndex === 0) el.current.textContent = '1';
      else if (spread.left && spread.right) el.current.textContent = `${spread.left}–${spread.right}`;
      else el.current.textContent = String(spread.left || spread.right || 1);
      el.prev.disabled = spreadIndex <= 0 || isAnimating;
      el.next.disabled = spreadIndex >= spreads.length - 1 || isAnimating;
    }
    el.total.textContent = String(lastPage);
  }

  async function refreshVisiblePages() {
    if (!pdfDocument) return;
    updateControls();
    if (mode === 'single') {
      el.singlePaper.classList.remove('paper-empty');
      await paintSingle(singlePage);
      warmPages([singlePage - 1, singlePage + 1]);
    } else {
      await paintSpread(spreads[spreadIndex]);
      const next = spreads[spreadIndex + 1];
      const previous = spreads[spreadIndex - 1];
      warmPages([next?.left, next?.right, previous?.left, previous?.right]);
    }
    updateControls();
  }

  function warmPages(pageNumbers) {
    const valid = [...new Set(pageNumbers.filter(number => Number.isInteger(number) && number >= 1 && number <= pdfDocument.numPages))];
    const idle = window.requestIdleCallback || ((callback) => window.setTimeout(callback, 120));
    idle(() => {
      valid.forEach(async number => {
        try {
          const canvas = mode === 'single' ? el.singleCanvas : el.rightCanvas;
          const size = pageBoxSize(canvas);
          await getRenderedPage(number, size.width, size.height);
        } catch (_) { /* A later page request will show the real rendering error. */ }
      });
    });
  }

  async function playTurnAnimation(degrees) {
    // Keep the finished animation applied until the destination page has
    // been painted underneath the turning sheet.
    el.turn.classList.add('is-animating');

    if (typeof el.turn.animate !== 'function') {
      const finished = waitForTurn();
      el.turn.classList.add('is-turning');
      await finished;
      return null;
    }

    const animation = el.turn.animate(
      [
        { transform: 'rotateY(0deg)' },
        { transform: `rotateY(${degrees}deg)` }
      ],
      {
        duration: TURN_MS,
        easing: 'cubic-bezier(.2,.68,.16,1)',
        fill: 'forwards'
      }
    );

    await animation.finished;
    return animation;
  }

  function clearTurnSheet(animation) {
    // Hide the overlay only after the destination canvas is ready. Cancelling
    // the WAAPI effect before hiding it would restore rotateY(0deg) too early.
    el.turn.className = 'turn-sheet';
    el.turn.style.transform = '';
    if (animation) animation.cancel();
  }

  function waitForTurn() {
    return new Promise(resolve => {
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        el.turn.removeEventListener('transitionend', onEnd);
        resolve();
      };
      const onEnd = event => {
        if (event.target === el.turn && event.propertyName === 'transform') finish();
      };
      el.turn.addEventListener('transitionend', onEnd);
      window.setTimeout(finish, TURN_MS + 180);
    });
  }

  async function flipSpread(direction) {
    if (isAnimating) return;
    const nextIndex = spreadIndex + direction;
    if (nextIndex < 0 || nextIndex >= spreads.length) return;

    isAnimating = true;
    updateControls();
    const current = spreads[spreadIndex];
    const next = spreads[nextIndex];
    const forward = direction > 0;

    let turnAnimation = null;
    try {
      // Paint the underneath spread and both sides of the turning sheet first.
      const underSpread = forward
        ? { left: current.left, right: next.right }
        : { left: next.left, right: current.right };
      const frontPage = forward ? current.right : current.left;
      const backPage = forward ? next.left : next.right;

      el.turn.className = `turn-sheet is-visible preparing ${forward ? 'turn-forward' : 'turn-backward'}`;
      await Promise.all([
        paintSpread(underSpread),
        paintPage(el.frontCanvas, frontPage),
        paintPage(el.backCanvas, backPage)
      ]);

      el.turn.classList.remove('preparing');
      void el.turn.offsetWidth;
      await new Promise(resolve => requestAnimationFrame(() => resolve()));
      turnAnimation = await playTurnAnimation(forward ? -180 : 180);

      // Keep the turned sheet visible while the final spread is painted.
      spreadIndex = nextIndex;
      await paintSpread(spreads[spreadIndex]);
      clearTurnSheet(turnAnimation);
      turnAnimation = null;
    } catch (error) {
      setError(`A page could not be displayed: ${error.message || error}`);
    } finally {
      clearTurnSheet(turnAnimation);
      isAnimating = false;
      updateControls();
      const spread = spreads[spreadIndex];
      warmPages([spread.left - 2, spread.left - 1, spread.right + 1, spread.right + 2]);
    }
  }

  async function flipSingle(direction) {
    if (isAnimating) return;
    const nextPage = singlePage + direction;
    if (nextPage < 1 || nextPage > pdfDocument.numPages) return;

    isAnimating = true;
    updateControls();
    const forward = direction > 0;
    const currentPage = singlePage;

    let turnAnimation = null;
    try {
      el.turn.className = `turn-sheet is-visible preparing single-turn ${forward ? 'turn-forward' : 'turn-backward'}`;
      await Promise.all([
        paintSingle(nextPage),
        paintPage(el.frontCanvas, currentPage),
        paintPage(el.backCanvas, nextPage)
      ]);

      el.turn.classList.remove('preparing');
      void el.turn.offsetWidth;
      await new Promise(resolve => requestAnimationFrame(() => resolve()));
      turnAnimation = await playTurnAnimation(forward ? -180 : 180);

      // The single-page canvas already contains nextPage beneath the sheet.
      singlePage = nextPage;
      clearTurnSheet(turnAnimation);
      turnAnimation = null;
    } catch (error) {
      setError(`A page could not be displayed: ${error.message || error}`);
    } finally {
      clearTurnSheet(turnAnimation);
      isAnimating = false;
      updateControls();
      warmPages([singlePage - 2, singlePage - 1, singlePage + 1, singlePage + 2]);
    }
  }

  function nextPage() {
    if (mode === 'single') return flipSingle(1);
    return flipSpread(1);
  }

  function previousPage() {
    if (mode === 'single') return flipSingle(-1);
    return flipSpread(-1);
  }

  async function loadMagazine() {
    if (hasOpenedOnce) return refreshVisiblePages();
    try {
      if (!window.pdfjsLib) {
        throw new Error('The PDF rendering engine did not load. Connect to the internet, refresh the page, and try again.');
      }
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      el.loading.classList.remove('hidden');
      el.error.classList.add('hidden');
      el.loadingMessage.textContent = 'Loading the original magazine PDF…';

      const response = await fetch(pdfUrl);
      if (!response.ok) throw new Error(`The magazine PDF could not be downloaded (HTTP ${response.status}).`);
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength < 1000) throw new Error('The magazine PDF download appears to be incomplete.');
      const bytes = new Uint8Array(buffer);
      if (new TextDecoder('ascii').decode(bytes.subarray(0, 5)) !== '%PDF-') {
        throw new Error('The magazine file did not contain valid PDF data.');
      }

      el.loadingMessage.textContent = 'Rendering the magazine pages…';
      pdfDocument = await window.pdfjsLib.getDocument({ data: bytes, isEvalSupported: false }).promise;
      spreads = buildSpreads(pdfDocument.numPages);
      el.total.textContent = String(pdfDocument.numPages);
      mode = getMode();
      el.viewport.classList.toggle('is-single', mode === 'single');
      el.viewport.classList.toggle('is-spread', mode === 'spread');
      spreadIndex = 0;
      singlePage = 1;
      await refreshVisiblePages();
      hasOpenedOnce = true;
      el.loading.classList.add('hidden');
    } catch (error) {
      setError(error?.message || 'The magazine could not be loaded.');
    }
  }

  el.open.addEventListener('click', startOpening);
  el.next.addEventListener('click', nextPage);
  el.prev.addEventListener('click', previousPage);
  el.home.addEventListener('click', () => {
    el.reader.classList.add('hidden');
    el.intro.classList.remove('hidden', 'cutting', 'opening');
    el.open.disabled = false;
    isOpening = false;
  });
  el.fullscreen.addEventListener('click', async () => {
    try {
      if (!document.fullscreenElement) await el.reader.requestFullscreen();
      else await document.exitFullscreen();
    } catch (_) { /* Fullscreen is optional and may be blocked by the browser. */ }
  });

  document.addEventListener('keydown', event => {
    if (el.reader.classList.contains('hidden') || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowRight') { event.preventDefault(); nextPage(); }
    if (event.key === 'ArrowLeft') { event.preventDefault(); previousPage(); }
  });

  el.viewport.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    pointerStart = { x: event.clientX, y: event.clientY };
  });
  el.viewport.addEventListener('pointerup', event => {
    if (!pointerStart) return;
    const dx = event.clientX - pointerStart.x;
    const dy = event.clientY - pointerStart.y;
    pointerStart = null;
    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.25) {
      if (dx < 0) nextPage(); else previousPage();
    }
  });
  el.viewport.addEventListener('pointercancel', () => { pointerStart = null; });

  window.addEventListener('resize', () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      modeChanged();
      if (pdfDocument && !isAnimating) refreshVisiblePages().catch(error => setError(error.message));
    }, 160);
  });
})();
