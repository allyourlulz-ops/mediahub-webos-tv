/* Media Hub — core utilities, storage, lazy loading, caching and the shared
   visual components (hero, rail, card, list row, chips).
   ES2015 only. Runs on Chromium 53 as-is; no transpile step. */
(function (global) {
  'use strict';

  var MH = global.MH = global.MH || {};
  MH.version = '0.2.0';
  MH.sources = MH.sources || {};
  MH.screens = MH.screens || {};

  /* ------------------------------------------------------------------ *
   * util
   * ------------------------------------------------------------------ */

  var util = MH.util = {};

  util.el = function (tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) { node.className = cls; }
    if (text !== undefined && text !== null) { node.textContent = String(text); }
    return node;
  };

  util.clear = function (node) {
    if (!node) { return node; }
    while (node.firstChild) { node.removeChild(node.firstChild); }
    return node;
  };

  util.qs = function (root, sel) { return (root || document).querySelector(sel); };

  util.show = function (node) { if (node) { node.classList.remove('hidden'); } };
  util.hide = function (node) { if (node) { node.classList.add('hidden'); } };

  util.clamp = function (v, lo, hi) {
    if (v < lo) { return lo; }
    if (v > hi) { return hi; }
    return v;
  };

  util.uid = function (prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  };

  util.wait = function (ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  };

  util.parseXml = function (text) {
    try {
      var doc = new DOMParser().parseFromString(text, 'text/xml');
      if (!doc || doc.getElementsByTagName('parsererror').length > 0) { return null; }
      return doc;
    } catch (e) {
      return null;
    }
  };

  util.tag = function (node, name) {
    if (!node) { return null; }
    var list = node.getElementsByTagName(name);
    return list.length ? list[0] : null;
  };

  util.tagText = function (node, name) {
    var found = util.tag(node, name);
    return found ? found.textContent : '';
  };

  util.attr = function (node, name) {
    if (!node) { return ''; }
    var value = node.getAttribute(name);
    return value === null ? '' : value;
  };

  util.bool = function (value) {
    return value === true || value === 'true' || value === 1 || value === '1';
  };

  util.num = function (value, fallback) {
    var n = parseInt(value, 10);
    return isNaN(n) ? (fallback === undefined ? 0 : fallback) : n;
  };

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  util.pad2 = pad2;

  util.fmtClock = function (date) {
    return pad2(date.getHours()) + ':' + pad2(date.getMinutes());
  };

  util.fmtDuration = function (seconds) {
    if (!isFinite(seconds) || seconds <= 0) { return ''; }
    var mins = Math.round(seconds / 60);
    if (mins < 60) { return mins + ' min'; }
    var hours = Math.floor(mins / 60);
    var rest = mins % 60;
    return hours + ' h ' + pad2(rest) + ' min';
  };

  util.fmtElapsed = function (seconds) {
    if (!isFinite(seconds) || seconds < 0) { seconds = 0; }
    var total = Math.floor(seconds);
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    if (h > 0) { return h + ':' + pad2(m) + ':' + pad2(s); }
    return m + ':' + pad2(s);
  };

  util.addQuery = function (url, query) {
    if (!query) { return url; }
    return url + (url.indexOf('?') === -1 ? '?' : '&') + query;
  };

  util.trimSlash = function (url) {
    return String(url || '').replace(/\/+$/, '');
  };

  util.joinUrl = function (base, path) {
    if (!path) { return base; }
    if (/^https?:\/\//i.test(path)) { return path; }
    return util.trimSlash(base) + (path.charAt(0) === '/' ? path : '/' + path);
  };

  util.truncate = function (text, max) {
    text = String(text || '');
    if (text.length <= max) { return text; }
    return text.slice(0, max - 1) + '\u2026';
  };

  util.sortBy = function (list, keyFn) {
    return list.slice(0).sort(function (a, b) {
      var ka = String(keyFn(a) || '').toLowerCase();
      var kb = String(keyFn(b) || '').toLowerCase();
      return ka < kb ? -1 : (ka > kb ? 1 : 0);
    });
  };

  util.cssUrl = function (url) {
    return 'url("' + String(url || '').replace(/"/g, '%22') + '")';
  };

  /* ------------------------------------------------------------------ *
   * log
   * ------------------------------------------------------------------ */

  var logLines = [];
  MH.log = function () {
    var parts = [];
    for (var i = 0; i < arguments.length; i++) {
      var value = arguments[i];
      if (value === null || value === undefined) { parts.push(String(value)); continue; }
      if (typeof value === 'object') {
        try { parts.push(JSON.stringify(value)); } catch (e) { parts.push('[object]'); }
      } else {
        parts.push(String(value));
      }
    }
    var line = new Date().toISOString().slice(11, 19) + ' ' + parts.join(' ');
    logLines.push(line);
    if (logLines.length > 300) { logLines.shift(); }
    try { console.log('[MH] ' + parts.join(' ')); } catch (e) { /* console may be absent */ }
  };
  MH.logLines = function () { return logLines.slice(0); };

  /* ------------------------------------------------------------------ *
   * store — localStorage with an in-memory fallback
   * ------------------------------------------------------------------ */

  MH.store = (function () {
    var PREFIX = 'mh1:';
    var memory = {};
    var usable = false;

    try {
      global.localStorage.setItem(PREFIX + 'probe', '1');
      global.localStorage.removeItem(PREFIX + 'probe');
      usable = true;
    } catch (e) {
      usable = false;
    }

    function get(key, fallback) {
      var raw;
      try {
        raw = usable ? global.localStorage.getItem(PREFIX + key) : memory[key];
      } catch (e) {
        raw = memory[key];
      }
      if (raw === null || raw === undefined) { return fallback; }
      try {
        return JSON.parse(raw);
      } catch (e) {
        return fallback;
      }
    }

    function set(key, value) {
      var raw;
      try { raw = JSON.stringify(value); } catch (e) { return false; }
      memory[key] = raw;
      if (!usable) { return false; }
      try {
        global.localStorage.setItem(PREFIX + key, raw);
        return true;
      } catch (e) {
        MH.log('store: write failed for ' + key + ': ' + (e && e.name));
        usable = false;
        return false;
      }
    }

    function remove(key) {
      delete memory[key];
      if (usable) {
        try { global.localStorage.removeItem(PREFIX + key); } catch (e) { /* ignore */ }
      }
    }

    return {
      available: function () { return usable; },
      get: get,
      set: set,
      remove: remove
    };
  })();

  /* ------------------------------------------------------------------ *
   * cache — small in-memory TTL cache for list and image URLs
   * ------------------------------------------------------------------ */

  MH.cache = (function () {
    var entries = {};

    function get(key) {
      var hit = entries[key];
      if (!hit) { return null; }
      if (hit.exp && hit.exp < Date.now()) { delete entries[key]; return null; }
      return hit.value;
    }

    function set(key, value, ttlMs) {
      entries[key] = { value: value, exp: Date.now() + (ttlMs || 180000) };
      return value;
    }

    function memo(key, ttlMs, factory) {
      var hit = get(key);
      if (hit) { return Promise.resolve(hit); }
      return factory().then(function (value) {
        set(key, value, ttlMs);
        return value;
      });
    }

    return {
      get: get,
      set: set,
      memo: memo,
      drop: function (prefix) {
        Object.keys(entries).forEach(function (key) {
          if (key.indexOf(prefix) === 0) { delete entries[key]; }
        });
      }
    };
  })();

  /* ------------------------------------------------------------------ *
   * lazy — IntersectionObserver (Chrome 51, so available on 53)
   * ------------------------------------------------------------------ */

  MH.lazy = (function () {
    var supported = (typeof global.IntersectionObserver !== 'undefined');
    var observer = null;

    function rootElement() {
      return document.getElementById('content');
    }

    function getObserver() {
      if (!supported) { return null; }
      if (!observer) {
        var root = rootElement();
        observer = new global.IntersectionObserver(function (entries) {
          for (var i = 0; i < entries.length; i++) {
            var entry = entries[i];
            if (!entry.isIntersecting) { continue; }
            var node = entry.target;
            observer.unobserve(node);
            var fn = node.__mhLazy;
            node.__mhLazy = null;
            if (fn) {
              try { fn(); } catch (e) { MH.log('lazy callback failed: ' + (e && e.message)); }
            }
          }
        }, { root: root, rootMargin: '700px 0px 900px 0px', threshold: 0 });
      }
      return observer;
    }

    function watch(node, fn) {
      var io = getObserver();
      if (!io) {
        try { fn(); } catch (e) { MH.log('lazy callback failed: ' + (e && e.message)); }
        return;
      }
      node.__mhLazy = fn;
      io.observe(node);
    }

    function unwatch(node) {
      if (observer && node) { observer.unobserve(node); }
      if (node) { node.__mhLazy = null; }
    }

    function image(img, url) {
      if (!url) { return img; }
      watch(img, function () { img.src = url; });
      return img;
    }

    return { watch: watch, unwatch: unwatch, image: image, supported: supported };
  })();

  /* ------------------------------------------------------------------ *
   * ui components
   * ------------------------------------------------------------------ */

  var toastEl = null;
  var toastTimer = null;

  var ui = MH.ui = {};

  ui.focusable = function (node, cls) {
    node.className = (node.className ? node.className + ' ' : '') + 'focusable' + (cls ? ' ' + cls : '');
    node.setAttribute('tabindex', '-1');
    return node;
  };

  ui.status = function (text) {
    var node = util.qs(document, '#status');
    if (node) { node.textContent = text || ''; }
  };

  ui.setTitle = function (text) {
    document.title = text ? (text + ' \u00b7 Media Hub') : 'Media Hub';
  };

  ui.toast = function (message, ms) {
    if (!toastEl) { toastEl = util.qs(document, '#toast'); }
    if (!toastEl) { return; }
    toastEl.textContent = message;
    util.show(toastEl);
    if (toastTimer) { clearTimeout(toastTimer); }
    toastTimer = setTimeout(function () { util.hide(toastEl); }, ms || 4200);
  };

  ui.hideToast = function () {
    if (toastEl) { util.hide(toastEl); }
  };

  ui.button = function (label, cls, onClick) {
    var node = util.el('div', 'btn focusable' + (cls ? ' ' + cls : ''), label);
    node.onclick = onClick;
    return node;
  };

  ui.chip = function (label, cls) {
    return util.el('span', 'chip' + (cls ? ' ' + cls : ''), label);
  };

  ui.pill = ui.chip;

  ui.kv = function (key, value) {
    var row = util.el('div', 'kv');
    row.appendChild(util.el('span', 'k', key));
    row.appendChild(util.el('span', 'v', value));
    return row;
  };

  ui.error = function (message, detail) {
    var box = util.el('div', 'empty tight');
    box.appendChild(util.el('div', '', message));
    if (detail) {
      var d = util.el('div', '', String(detail));
      d.style.color = 'var(--soft)';
      d.style.marginTop = '10px';
      d.style.fontSize = '16px';
      box.appendChild(d);
    }
    return box;
  };

  ui.spinner = function (label) {
    return util.el('div', 'empty', label || 'Loading\u2026');
  };

  ui.head = function (title, subtitle) {
    var head = util.el('div', 'screen-head');
    head.appendChild(util.el('h2', '', title));
    if (subtitle) { head.appendChild(util.el('p', '', subtitle)); }
    return head;
  };

  ui.subhead = function (title) {
    var head = util.el('div', 'sub-head');
    head.appendChild(util.el('h3', '', title));
    return head;
  };

  /* A card: 16:9 by default, 2:3 in poster mode, channel logos contained.
     options: {title, meta, image, progress(0..1), watched, badge, channel, poster, onClick} */
  ui.card = function (options) {
    var o = options || {};
    var card = util.el('article', 'card' + (o.channel ? ' is-channel' : ''));

    var poster = util.el('div', 'poster');
    if (o.image) {
      var img = util.el('img');
      img.alt = '';
      MH.lazy.image(img, o.image);
      poster.appendChild(img);
    }
    poster.appendChild(util.el('div', 'scrim'));

    if (o.watched) { poster.appendChild(util.el('span', 'watched', '\u2713')); }
    if (o.badge) { poster.appendChild(util.el('span', 'badge', o.badge)); }
    if (o.progress && o.progress > 0) {
      var bar = util.el('span', 'progress');
      var fill = util.el('span');
      fill.style.width = Math.round(util.clamp(o.progress, 0, 1) * 100) + '%';
      bar.appendChild(fill);
      poster.appendChild(bar);
    }

    card.appendChild(poster);
    card.appendChild(util.el('div', 'card-title', o.title || 'Untitled'));
    if (o.meta) { card.appendChild(util.el('div', 'card-meta', o.meta)); }
    card.onclick = o.onClick || function () {};
    ui.focusable(card);
    return card;
  };

  /* A horizontal rail. Returns an object so screens can append lazily. */
  ui.rail = function (options) {
    var o = options || {};
    var rail = util.el('section', 'rail');
    var head = util.el('div', 'rail-head');
    head.appendChild(util.el('h3', '', o.title || ''));
    var sub = util.el('span', '', o.subtitle || '');
    head.appendChild(sub);
    rail.appendChild(head);

    var shell = util.el('div', 'rail-shell');
    var strip = util.el('div', 'rail-strip');
    shell.appendChild(strip);
    rail.appendChild(shell);

    function updateEdges() {
      var max = strip.scrollWidth - strip.clientWidth;
      if (strip.scrollLeft > 8) { shell.classList.add('can-prev'); } else { shell.classList.remove('can-prev'); }
      if (max > 8 && strip.scrollLeft < max - 8) { shell.classList.add('can-next'); } else { shell.classList.remove('can-next'); }
    }
    strip.addEventListener('scroll', updateEdges);

    var api = {
      el: rail,
      strip: strip,
      head: head,
      count: 0,
      add: function (node) {
        strip.appendChild(node);
        api.count++;
        updateEdges();
        return node;
      },
      addAll: function (nodes) {
        var fragment = document.createDocumentFragment();
        for (var i = 0; i < nodes.length; i++) {
          fragment.appendChild(nodes[i]);
          api.count++;
        }
        strip.appendChild(fragment);
        updateEdges();
      },
      clear: function () {
        util.clear(strip);
        api.count = 0;
      },
      subtitle: function (text) { sub.textContent = text || ''; },
      setTitle: function (text) { head.firstChild.textContent = text; },
      remove: function () { if (rail.parentNode) { rail.parentNode.removeChild(rail); } },
      edges: updateEdges
    };

    return api;
  };

  ui.skeletonRail = function (count) {
    var rail = util.el('section', 'rail');
    var head = util.el('div', 'rail-head');
    var line = util.el('div', 'skeleton skeleton-line');
    line.style.height = '24px';
    line.style.width = '280px';
    head.appendChild(line);
    rail.appendChild(head);

    var shell = util.el('div', 'rail-shell');
    var strip = util.el('div', 'rail-strip');
    for (var i = 0; i < (count || 6); i++) {
      strip.appendChild(util.el('div', 'skeleton skeleton-card'));
    }
    shell.appendChild(strip);
    rail.appendChild(shell);
    return rail;
  };

  /* A vertical list row. */
  ui.listRow = function (options) {
    var o = options || {};
    var row = util.el('div', 'list-item');
    if (o.image) {
      var thumb = util.el('div', 'li-thumb');
      MH.lazy.watch(thumb, function () {
        thumb.style.backgroundImage = util.cssUrl(o.image);
      });
      row.appendChild(thumb);
    }
    var main = util.el('div', 'li-main');
    main.appendChild(util.el('div', 'li-title', o.title || 'Untitled'));
    if (o.subtitle) { main.appendChild(util.el('div', 'li-sub', o.subtitle)); }
    row.appendChild(main);
    if (o.right) { row.appendChild(util.el('div', 'li-right', o.right)); }
    row.onclick = o.onClick || function () {};
    ui.focusable(row);
    return row;
  };

  /* A row of filter chips. options: {labels, active, onSelect(index)} */
  ui.chips = function (options) {
    var o = options || {};
    var row = util.el('div', 'chip-row');
    var nodes = [];

    function paint(active) {
      for (var i = 0; i < nodes.length; i++) {
        if (i === active) { nodes[i].classList.add('is-active'); }
        else { nodes[i].classList.remove('is-active'); }
      }
    }

    (o.labels || []).forEach(function (label, index) {
      var node = util.el('div', 'chip-btn focusable', label);
      if (index === (o.active || 0)) { node.classList.add('is-active'); }
      node.onclick = function () {
        paint(index);
        if (o.onSelect) { o.onSelect(index); }
      };
      nodes.push(node);
      row.appendChild(node);
    });

    return { el: row, set: paint };
  };

  /* A hero billboard. options: {eyebrow, onPlay(entry), onMore(entry)}
     api.setEntries(list) + api.start()/api.stop() rotate through the list. */
  ui.hero = function (options) {
    var o = options || {};
    var entries = [];
    var index = 0;
    var timer = null;

    var el = util.el('section', 'hero');
    var bg = util.el('div', 'hero-bg');
    el.appendChild(bg);

    var body = util.el('div', 'hero-body');
    var eyebrow = util.el('p', 'eyebrow', o.eyebrow || '');
    var title = util.el('h1', 'hero-title');
    var chips = util.el('div', 'hero-chips');
    var overview = util.el('p', 'hero-overview');
    var actions = util.el('div', 'hero-actions');

    body.appendChild(eyebrow);
    body.appendChild(title);
    body.appendChild(chips);
    body.appendChild(overview);
    body.appendChild(actions);
    el.appendChild(body);

    function button(label, cls, handler) {
      var node = util.el('div', 'btn focusable' + (cls ? ' ' + cls : ''), label);
      node.onclick = handler;
      return node;
    }

    function render() {
      var entry = entries[index] || {};
      title.textContent = entry.title || 'Media Hub';
      overview.textContent = entry.overview || '';
      if (entry.eyebrow) { eyebrow.textContent = entry.eyebrow; }

      util.clear(chips);
      (entry.chips || []).forEach(function (chip) {
        chips.appendChild(ui.chip(chip.label, chip.cls));
      });

      if (entry.image) {
        bg.style.backgroundImage = util.cssUrl(entry.image);
        bg.classList.add('on');
      } else {
        bg.classList.remove('on');
      }

      util.clear(actions);
      actions.appendChild(button(entry.actionLabel || 'Play', 'primary', function () {
        if (o.onPlay) { o.onPlay(entry); }
      }));
      actions.appendChild(button('More info', '', function () {
        if (o.onMore) { o.onMore(entry); }
      }));

      if (entries.length > 1) {
        var dots = util.el('div', 'hero-dots');
        for (var i = 0; i < entries.length; i++) {
          dots.appendChild(util.el('span', 'hero-dot' + (i === index ? ' on' : '')));
        }
        actions.appendChild(dots);
      }
    }

    var api = {
      el: el,
      setEntries: function (list) {
        entries = list || [];
        index = 0;
        render();
      },
      entries: function () { return entries; },
      current: function () { return entries[index] || null; },
      next: function () {
        if (entries.length < 2) { return; }
        index = (index + 1) % entries.length;
        render();
        update();
      },
      start: function (ms) {
        api.stop();
        if (entries.length < 2) { return; }
        timer = setInterval(function () { api.next(); }, ms || 11000);
      },
      stop: function () {
        if (timer) { clearInterval(timer); timer = null; }
      }
    };

    function update() {
      if (document.activeElement === el) { /* placeholder: focus lives on cards */ }
    }

    render();
    return api;
  };

})(window);
