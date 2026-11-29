/* Media Hub — app shell: top navigation, routes, back stack, playback entry
   point, and the look (accent, poster layout, Inter). */
(function (global) {
  'use strict';

  var MH = global.MH;
  var util = MH.util;

  var NAV = [
    { route: 'home', label: 'Home' },
    { route: 'live', label: 'Live TV' },
    { route: 'guide', label: 'Guide' },
    { route: 'search', label: 'Search' },
    { route: 'settings', label: 'Settings' }
  ];

  var ROOTS = ['home', 'live', 'guide', 'search', 'settings', 'probe'];
  var ACCENTS = ['white', 'amber', 'coral', 'teal', 'cyan', 'pink'];

  var view = null;
  var shell = null;
  var nav = null;
  var stack = [];
  var cleanup = null;
  var backHandler = null;
  var exitArmedAt = 0;

  /* ---------------- look ---------------- */

  function applyLook() {
    if (!shell) { shell = util.qs(document, '#app'); }
    if (!shell) { return; }
    var settings = MH.data.settings();

    ACCENTS.forEach(function (name) { shell.classList.remove('accent-' + name); });
    shell.classList.add('accent-' + (ACCENTS.indexOf(settings.accent) !== -1 ? settings.accent : 'amber'));

    if (settings.posterMode) { shell.classList.add('is-poster'); }
    else { shell.classList.remove('is-poster'); }

    if (settings.font === 'inter') { shell.classList.add('font-inter'); }
    else { shell.classList.remove('font-inter'); }
  }

  /* ---------------- navigation chrome ---------------- */

  function buildNav() {
    util.clear(nav);
    NAV.forEach(function (item) {
      var node = MH.ui.focusable(util.el('div', 'nav-item', item.label));
      node.setAttribute('data-route', item.route);
      node.onclick = function () { goRoot(item.route); };
      nav.appendChild(node);
    });
  }

  function setActive(route) {
    if (!nav) { return; }
    var nodes = nav.querySelectorAll('.nav-item');
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (node.getAttribute('data-route') === route) { node.classList.add('is-active'); }
      else { node.classList.remove('is-active'); }
    }
  }

  /* ---------------- routing ---------------- */

  function render() {
    var entry = stack[stack.length - 1];
    if (!entry) { return; }

    if (cleanup) {
      try { cleanup(); } catch (e) { MH.log('cleanup failed: ' + (e && e.message)); }
      cleanup = null;
    }
    backHandler = null;

    MH.ui.hideToast();

    var screen = MH.screens[entry.name];
    if (!screen) {
      MH.log('no screen named ' + entry.name);
      return;
    }

    util.clear(view);
    MH.focus.reset();
    setActive(entry.name);

    var content = util.qs(document, '#content');
    if (content) { content.scrollTop = 0; }

    var result = screen(view, entry.params || {});
    if (typeof result === 'function') { cleanup = result; }

    var first = view.querySelector('.focusable');
    if (first) { MH.focus.set(first, true); }
    else { MH.focus.first(); }
  }

  function goRoot(name, params) {
    stack = [{ name: name, params: params || {} }];
    if (ROOTS.indexOf(name) !== -1) { MH.data.patchSettings({ lastRoute: name }); }
    render();
  }

  function go(name, params) {
    stack.push({ name: name, params: params || {} });
    render();
  }

  function refresh() {
    render();
  }

  function back() {
    if (backHandler) {
      var consumed = false;
      try { consumed = backHandler(); } catch (e) { MH.log('back handler failed: ' + (e && e.message)); }
      if (consumed) { return; }
    }
    if (MH.player.isMini()) {
      MH.player.close();
      return;
    }
    if (stack.length > 1) {
      stack.pop();
      render();
      return;
    }
    if (Date.now() - exitArmedAt < 2500) {
      if (global.webOS && global.webOS.platformBack) { global.webOS.platformBack(); }
      else { MH.ui.toast('This build has no webOS bridge; close the app from the TV.'); }
      exitArmedAt = 0;
      return;
    }
    exitArmedAt = Date.now();
    MH.ui.toast('Press Back again to leave Media Hub.');
  }

  function setBack(fn) { backHandler = fn; }

  function handleAction(action) {
    if (action === 'red') { back(); return; }
    if (action === 'green') { render(); MH.ui.toast('Refreshed'); return; }
    if (action === 'blue') {
      var settings = MH.data.settings();
      MH.data.patchSettings({ posterMode: !settings.posterMode });
      applyLook();
      render();
      MH.ui.toast(settings.posterMode ? 'Landscape cards' : 'Poster cards');
      return;
    }
  }

  /* ---------------- playback ---------------- */

  function traktPayload(item) {
    var raw = item.raw || {};
    if (raw.SeriesName && raw.IndexNumber) {
      return {
        show: { title: raw.SeriesName },
        season: raw.ParentIndexNumber || 1,
        number: raw.IndexNumber
      };
    }
    var kind = String(raw.type || raw.kind || '');
    var year = raw.ProductionYear || raw.year || '';
    if (kind === 'Movie' || kind === 'movie' || kind === 'vod') {
      var movie = { title: item.title };
      if (year) { movie.year = parseInt(year, 10) || undefined; }
      return { movie: movie };
    }
    return null;
  }

  function play(source, item, options) {
    options = options || {};
    var module = MH.sources[source.kind];
    if (!module || !module.play) {
      MH.ui.toast('This source cannot play items.');
      return;
    }

    var live = !!options.live || item.type === 'live';
    var record = (item.id && !live) ? MH.data.progressFor(source.id, item.id) : null;
    var startAt = 0;
    if (options.startAt !== undefined) { startAt = options.startAt; }
    else if (record && !record.done && record.position > 20) { startAt = record.position; }

    MH.ui.status('Opening ' + item.title + '\u2026');

    module.play(source, item).then(function (result) {
      if (!result || !result.url) {
        throw { name: 'SourceError', message: 'The source returned no playable address.' };
      }

      var track = (MH.trakt && MH.trakt.connected()) ? traktPayload(item) : null;
      var reported = false;

      MH.player.open({
        url: result.url,
        mime: result.mime || '',
        title: result.title || item.title,
        subtitle: result.subtitle || '',
        live: !!result.live || live,
        startAt: startAt,
        fallbackUrl: result.fallbackUrl || '',
        fallbackMime: result.fallbackMime || '',
        onNext: options.onNext,
        onPrev: options.onPrev,
        onStart: function () {
          if (live) { MH.data.pushRecent(source, item); }
        },
        onProgress: function (current, duration) {
          if (!track || reported || !duration || duration < 120) { return; }
          reported = true;
          MH.trakt.scrobbleStart(track);
        },
        onStop: function (watched, duration, error, finished) {
          if (!live && duration > 60 && !error) {
            MH.data.saveProgress(source, item, watched, duration);
          }
          if (track && duration > 120) {
            MH.trakt.scrobbleStop(track, (watched / duration) * 100);
          }
          if (finished && options.onEnded) { options.onEnded(); }
        }
      });
    }).catch(function (err) {
      MH.log('play failed: ' + ((err && err.message) || err));
      MH.ui.toast('Could not play "' + item.title + '": ' +
        ((err && err.message) || 'unknown error'), 6000);
    });
  }

  function sendToPlayer(source, item) {
    return MH.sources[source.kind].play(source, item);
  }

  /* ---------------- boot ---------------- */

  function init() {
    view = util.qs(document, '#view');
    nav = util.qs(document, '#nav');
    shell = util.qs(document, '#app');

    if (!view || !nav || !shell) {
      MH.log('shell missing: #view, #nav or #app not found');
      return;
    }

    applyLook();
    buildNav();

    global.onerror = function (message, source, line) {
      MH.log('uncaught: ' + message + ' at ' + source + ':' + line);
      return false;
    };

    var last = MH.data.settings().lastRoute;
    goRoot(ROOTS.indexOf(last) !== -1 ? last : 'home');

    if (!MH.data.sources().length) {
      MH.ui.toast('No sources yet. Settings \u203a Sources connects your own server or playlist.', 8000);
    }
    MH.log('Media Hub ' + MH.version + ' started; storage ' +
      (MH.store.available() ? 'ok' : 'memory only'));
  }

  MH.app = {
    init: init,
    go: go,
    goRoot: goRoot,
    back: back,
    refresh: refresh,
    setBack: setBack,
    handleAction: handleAction,
    play: play,
    applyLook: applyLook,
    traktPayload: traktPayload
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})(window);
