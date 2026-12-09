/* Roomies Kenya: scroll-scrubbed video hero.
   The .hero-stage is sticky inside the tall .hero-pin. Scroll progress through the pin
   (0..1) is written to the CSS variable --p (which drives the card opening, the headline
   exit and the closing line in style.css) and mapped onto the video's currentTime.
   The clip is fetched as a Blob so it is always seekable, even on static servers that
   don't support HTTP range requests (python -m http.server). */
(function () {
  var pin = document.getElementById('heroPin');
  var video = document.getElementById('heroVideo');
  var media = document.getElementById('heroMedia');
  if (!pin || !video || !media) return;

  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var mobile = window.matchMedia('(max-width: 860px), (hover: none) and (pointer: coarse)').matches;
  var ready = false, target = 0, cur = 0, progress = 0, ticking = false;

  function clamp(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }

  function read() {
    ticking = false;
    var r = pin.getBoundingClientRect();
    var span = r.height - window.innerHeight;
    progress = span > 0 ? clamp(-r.top / span) : 0;
    pin.style.setProperty('--p', progress.toFixed(4));
    target = progress;
  }
  function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(read); } }

  // Smoothly ease currentTime toward the scroll target; never queue a seek while one
  // is still in flight (keeps fast flicks from freezing the decoder on phones).
  // The loop only runs while the hero is on screen (IntersectionObserver below), so it
  // costs nothing once the visitor has scrolled on.
  var heroVisible = true, looping = false;
  function loop() {
    if (!heroVisible) { looping = false; return; }
    if (ready && !video.seeking) {
      cur += (target - cur) * 0.16;
      var t = Math.min(cur, 0.999) * (video.duration || 0);
      if (Math.abs(video.currentTime - t) > (mobile ? 0.03 : 0.012)) {
        try { video.currentTime = t; } catch (e) {}
      }
    }
    requestAnimationFrame(loop);
  }
  function startLoop() { if (!looping) { looping = true; requestAnimationFrame(loop); } }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      heroVisible = entries[0].isIntersecting;
      if (heroVisible) startLoop();
    }).observe(pin);
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  read();

  // Tell the rest of the page when the hero has finished with the network, so the
  // walkthrough can start preloading its clips without slowing the hero down.
  var announced = false;
  function heroDone() {
    if (announced) return;
    announced = true;
    window.roomiesHeroDone = true;
    window.dispatchEvent(new Event('roomies:hero-done'));
  }

  // Reduced motion, or lite mode (slow connection / Data Saver, see smooth.js): keep the
  // still poster and the text transitions, and never download the video.
  if (reduce || window.roomiesLite) { heroDone(); return; }

  var src = (mobile && video.dataset.srcMobile) || video.dataset.src;

  // Let the page finish loading first (the still poster is already showing), then
  // start the video, so the download doesn't compete with the page's first paint.
  function whenPageLoaded(fn) {
    var go = function () { (window.requestIdleCallback || setTimeout)(fn, { timeout: 1200 }); };
    if (document.readyState === 'complete') go(); else window.addEventListener('load', go, { once: true });
  }
  whenPageLoaded(startVideo);
  startLoop();
  function startVideo() {

  // Loading indicator: a "Loading video" pill until the first frame shows, and a thin
  // honey bar along the bottom that fills as the full file downloads.
  var stage = pin.querySelector('.hero-stage');
  var loader = document.createElement('div');
  loader.className = 'hero-loader';
  loader.setAttribute('role', 'status');
  loader.innerHTML = '<i aria-hidden="true"></i><span>Loading video</span>';
  var bar = document.createElement('div');
  bar.className = 'hero-progress';
  bar.innerHTML = '<span></span>';
  stage.appendChild(loader); stage.appendChild(bar);
  function setProgress(p) { bar.firstChild.style.transform = 'scaleX(' + clamp(p).toFixed(3) + ')'; }
  function hideLoader() { loader.classList.add('is-done'); }
  function hideBar() { bar.classList.add('is-done'); }
  // Give up gracefully: if nothing has shown after 15 s, drop the indicators and leave
  // the still poster up (the download keeps going quietly in the background).
  var giveUp = setTimeout(function () { if (!ready) { hideLoader(); hideBar(); } heroDone(); }, 15000);

  // Download the clip ONCE, as a whole file (with progress), and only then hand it to
  // the <video> as an in-memory blob. The still poster shows meanwhile.
  // Do NOT also point the <video> at the URL to "stream" it: the player pauses its own
  // download once buffered but keeps the request open, and a second request for the same
  // file then waits on it — on Vercel that stalled every other download on the page too
  // (photos never loaded). One request per file avoids that entirely.
  video.preload = 'auto';
  fetch(src).then(function (res) {
    if (!res.ok) throw new Error(res.status);
    var total = +res.headers.get('content-length') || 0;
    if (!res.body || !total || !window.Response) return res.blob();
    var reader = res.body.getReader(), chunks = [], got = 0;
    function pump() {
      return reader.read().then(function (r) {
        if (r.done) return new Blob(chunks, { type: 'video/mp4' });
        chunks.push(r.value); got += r.value.length; setProgress(got / total);
        return pump();
      });
    }
    return pump();
  }).then(function (blob) {
    clearTimeout(giveUp);
    setProgress(1); setTimeout(hideBar, 400); hideLoader();
    heroDone();
    video.addEventListener('loadedmetadata', function () {
      try { video.currentTime = Math.min(cur, 0.999) * video.duration || 0.001; } catch (e) {}
      ready = true;
    }, { once: true });
    // reveal the video only once a real frame has painted (no blank flash, iOS-safe)
    video.addEventListener('seeked', function () { media.classList.add('is-ready'); }, { once: true });
    video.src = URL.createObjectURL(blob);
  }).catch(function () {
    // download failed: keep the still poster, drop the indicators
    hideBar(); hideLoader();
    heroDone();
  });

  // iOS paints a muted, never-played video only after a gesture: prime it once.
  function prime() {
    var p = video.play();
    if (p && p.then) p.then(function () { video.pause(); }).catch(function () {});
  }
  window.addEventListener('touchstart', prime, { once: true, passive: true });
  } // end startVideo
})();
