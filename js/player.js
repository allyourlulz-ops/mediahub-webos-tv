/* Media Hub — playback.
   Uses the TV's own <video>. HLS and DASH mime types are passed through
   explicitly so the platform player picks them up even when the server sends a
   lazy content type. Every play attempt may carry one fallback URL (typically a
   transcode), tried once if the first source errors. Reports progress so the
   Continue Watching rail can resume, and can collapse to a mini-player. */
(function (global) {
  'use strict';

  var MH = global.MH;
  var util = MH.util;

  var root = null;
  var video = null;
  var bar = null;
  var titleEl = null;
  var subEl = null;
  var timeEl = null;
  var msgEl = null;
  var seekEl = null;
  var seekFill = null;
  var hintEl = null;

  var hideTimer = null;
  var state = null;
  var triedFallback = false;
  var mini = false;
  var lastReport = 0;
  var started = false;

  var HINT = 'OK play/pause \u00b7 \u25c0 \u25b6 seek \u00b7 Yellow subtitles \u00b7 Back stops';

  function ensureNodes() {
    if (root) { return; }
    root = util.qs(document, '#player');
    video = util.qs(document, '#video');
    bar = util.qs(document, '#player-bar');
    titleEl = util.qs(document, '#player-title');
    subEl = util.qs(document, '#player-sub');
    timeEl = util.qs(document, '#player-time');
    msgEl = util.qs(document, '#player-msg');
    seekEl = util.qs(document, '#player-seek');
    seekFill = util.qs(document, '#player-seek-fill');
    hintEl = util.qs(document, '#player-hint');

    video.addEventListener('error', onError);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('loadedmetadata', onLoaded);
    video.addEventListener('ended', onEnded);
    video.addEventListener('waiting', function () { showHint('Buffering\u2026'); });
    video.addEventListener('playing', function () {
      showHint(HINT);
      util.hide(msgEl);
      showBar();
      scheduleHide();
      if (state && !started) {
        started = true;
        if (state.onStart) { state.onStart(); }
      }
    });
  }

  function showHint(text) {
    if (hintEl) { hintEl.textContent = text || ''; }
  }

  function onLoaded() {
    if (!state) { return; }
    if (state.startAt && state.startAt > 5 && !state.live && isFinite(video.duration)) {
      try {
        video.currentTime = Math.min(state.startAt, Math.max(0, video.duration - 15));
      } catch (e) { /* ignore */ }
      MH.ui.toast('Resuming at ' + util.fmtElapsed(state.startAt), 2600);
    }
    updateTime();
  }

  function onError() {
    if (!state) { return; }
    var err = video.error;
    var detail = 'code ' + (err ? err.code : '?');

    if (state.fallback && !triedFallback) {
      triedFallback = true;
      MH.log('player: primary source failed (' + detail + '), trying fallback');
      showMessage('Direct play failed (' + detail + '). Trying the server transcode\u2026');
      setSource(state.fallback, state.fallbackMime);
      return;
    }

    showMessage('Playback failed (' + detail + '). The TV may not decode this file ' +
      '(HEVC, Dolby Vision and DRM cannot be assumed), or the URL is unreachable from the TV. ' +
      'Probe, in Settings, reports what this set decodes.');
    state.error = detail;
  }

  function onTimeUpdate() {
    if (!state) { return; }
    updateTime();

    var now = Date.now();
    if (state.onProgress && !state.live && now - lastReport > 10000) {
      lastReport = now;
      state.onProgress(video.currentTime, video.duration || 0);
    }
  }

  function onEnded() {
    if (!state) { return; }
    var duration = video.duration || 0;
    if (state.onEnded) {
      var next = state.onEnded;
      close(true);
      try { next(duration); } catch (e) { MH.log('onEnded failed: ' + (e && e.message)); }
      return;
    }
    close(true);
  }

  function showMessage(text) {
    if (!msgEl) { return; }
    msgEl.textContent = text;
    util.show(msgEl);
    showBar();
    if (hideTimer) { clearTimeout(hideTimer); }
  }

  function updateTime() {
    if (!timeEl || !state) { return; }
    if (state.live) {
      timeEl.textContent = 'LIVE';
      return;
    }
    var total = video.duration;
    var current = video.currentTime;
    timeEl.textContent = util.fmtElapsed(current) + ' / ' + (isFinite(total) ? util.fmtElapsed(total) : '--:--');
    if (seekFill && isFinite(total) && total > 0) {
      seekFill.style.width = Math.round((current / total) * 100) + '%';
    }
  }

  function showBar() {
    if (!bar) { return; }
    bar.classList.remove('faded');
  }

  function scheduleHide() {
    if (hideTimer) { clearTimeout(hideTimer); }
    hideTimer = setTimeout(function () {
      if (state && video && !video.paused) { bar.classList.add('faded'); }
    }, 4000);
  }

  function setSource(url, mime) {
    util.clear(video);
    var source = document.createElement('source');
    source.src = url;
    if (mime) { source.type = mime; }
    source.addEventListener('error', onError);
    video.appendChild(source);
    video.load();
    var promise = video.play();
    if (promise && promise.catch) {
      promise.catch(function (e) { MH.log('player: play() rejected: ' + (e && e.name)); });
    }
  }

  function open(options) {
    ensureNodes();
    if (state) { close(); }

    triedFallback = false;
    started = false;
    lastReport = 0;
    mini = false;
    root.classList.remove('mini');

    state = {
      title: options.title || '',
      subtitle: options.subtitle || '',
      live: !!options.live,
      startAt: options.startAt || 0,
      fallback: options.fallbackUrl || null,
      fallbackMime: options.fallbackMime || null,
      onStop: options.onStop || null,
      onProgress: options.onProgress || null,
      onEnded: options.onEnded || null,
      onStart: options.onStart || null,
      onNext: options.onNext || null,
      onPrev: options.onPrev || null,
      opener: MH.focus.get(),
      error: null
    };

    if (seekEl) { seekEl.style.display = state.live ? 'none' : 'block'; }
    titleEl.textContent = state.title;
    subEl.textContent = state.subtitle;
    util.hide(msgEl);
    showHint(state.live ? 'OK pause \u00b7 Channel +/\u2212 zaps \u00b7 Back stops' : HINT);

    util.show(root);
    MH.focus.scope(root);
    setSource(options.url, options.mime);
    updateTime();
    showBar();
    scheduleHide();
    MH.log('player: open ' + options.url);
  }

  function close(finished) {
    if (!state) { return; }
    var ending = state;
    var watched = video ? video.currentTime : 0;
    var duration = video && isFinite(video.duration) ? video.duration : 0;

    if (video) {
      try { video.pause(); } catch (e) { /* ignore */ }
      util.clear(video);
      video.removeAttribute('src');
      try { video.load(); } catch (e) { /* ignore */ }
    }
    util.hide(root);
    root.classList.remove('mini');
    mini = false;
    state = null;
    if (hideTimer) { clearTimeout(hideTimer); }
    MH.focus.clearScope();

    if (ending.onStop) {
      try { ending.onStop(watched, duration, ending.error, !!finished); } catch (e) {
        MH.log('onStop failed: ' + (e && e.message));
      }
    }
    if (ending.opener) { MH.focus.set(ending.opener, true); }
    else { MH.focus.first(); }
  }

  function toggle() {
    if (!video) { return; }
    if (video.paused) {
      var promise = video.play();
      if (promise && promise.catch) { promise.catch(function () {}); }
    } else {
      video.pause();
    }
    showBar();
    scheduleHide();
  }

  function seek(delta) {
    if (!video || !state || state.live) { return; }
    var target = video.currentTime + delta;
    if (target < 0) { target = 0; }
    if (isFinite(video.duration) && target > video.duration - 1) { target = video.duration - 1; }
    video.currentTime = target;
    updateTime();
    showHint((delta > 0 ? '\u25b6 +' : '\u25c0 \u2212') + Math.abs(delta) + 's');
    showBar();
    scheduleHide();
  }

  /* The TV exposes in-band subtitle tracks only when the platform player has
     them; this cycles what it reports and says so plainly when it is nothing. */
  function cycleSubtitles() {
    if (!video) { return; }
    var tracks = video.textTracks;
    if (!tracks || !tracks.length) {
      MH.ui.toast('This stream exposes no subtitle tracks to the TV player.');
      return;
    }
    var showing = -1;
    for (var i = 0; i < tracks.length; i++) {
      if (tracks[i].mode === 'showing') { showing = i; }
    }
    for (var j = 0; j < tracks.length; j++) { tracks[j].mode = 'disabled'; }
    if (showing + 1 < tracks.length) {
      tracks[showing + 1].mode = 'showing';
      MH.ui.toast('Subtitles: ' + (tracks[showing + 1].label || ('track ' + (showing + 2))));
    } else {
      MH.ui.toast('Subtitles off');
    }
  }

  function minimize() {
    if (!state) { return; }
    mini = true;
    root.classList.add('mini');
    MH.focus.clearScope();
    MH.focus.first();
  }

  function restore() {
    if (!state) { return; }
    mini = false;
    root.classList.remove('mini');
    MH.focus.scope(root);
    showBar();
    scheduleHide();
  }

  function handleAction(action) {
    if (!state) { return; }
    if (action === 'back' || action === 'stop') {
      close();
      return;
    }
    if (action === 'ok' || action === 'playpause') {
      if (state.error && msgEl && msgEl.offsetParent) {
        close();
        return;
      }
      toggle();
      return;
    }
    if (action === 'left' || action === 'rewind') { seek(-10); return; }
    if (action === 'right' || action === 'forward') { seek(10); return; }
    if (action === 'chup') { if (state.onNext) { state.onNext(); } return; }
    if (action === 'chdown') { if (state.onPrev) { state.onPrev(); } return; }
    if (action === 'yellow') { cycleSubtitles(); return; }
    showBar();
    scheduleHide();
  }

  MH.player = {
    open: open,
    close: close,
    minimize: minimize,
    restore: restore,
    isOpen: function () { return !!state; },
    isFullscreen: function () { return !!state && !mini; },
    isMini: function () { return !!state && mini; },
    current: function () { return state; },
    handleAction: handleAction,
    toggle: toggle
  };

})(window);
