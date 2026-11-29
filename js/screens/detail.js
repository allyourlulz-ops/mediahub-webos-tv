/* Media Hub — title detail.
   Two shapes: an item that belongs to a source (play it, resume it, open its
   episodes) and a TMDB entry found by discovery (find it in your own sources).
   Metadata that the source does not carry is filled from TMDB when a key is set. */
(function (global) {
  'use strict';

  var MH = global.MH;
  var util = MH.util;

  /* Search every configured source for a title. Used by the hero, the detail
     screen and discovery. Returns [{source, item}]. */
  MH.findInSources = function (title) {
    var sources = MH.data.enabledSources().filter(function (source) {
      var module = MH.sources[source.kind];
      return module && module.search;
    });
    if (!sources.length) { return Promise.resolve([]); }

    var jobs = sources.map(function (source) {
      return MH.sources[source.kind].search(source, title).then(function (items) {
        return items.map(function (item) { return { source: source, item: item }; });
      }).catch(function (err) {
        MH.log('search on ' + source.name + ' failed: ' + ((err && err.message) || err));
        return [];
      });
    });

    return Promise.all(jobs).then(function (groups) {
      var flat = [];
      groups.forEach(function (group) { flat = flat.concat(group); });
      return flat;
    });
  };

  function chipRow(labels) {
    var row = util.el('div', 'hero-chips');
    labels.forEach(function (chip) {
      if (!chip || !chip.label) { return; }
      row.appendChild(MH.ui.chip(chip.label, chip.cls));
    });
    return row;
  }

  MH.screens.detail = function (view, params) {
    var source = params.sourceId ? MH.data.source(params.sourceId) : null;
    var item = params.item || null;
    var tmdb = params.tmdb || null;

    if (!item && !tmdb) {
      MH.ui.setTitle('Detail');
      view.appendChild(MH.ui.head('Nothing selected'));
      return;
    }

    var title = item ? item.title : tmdb.title;
    MH.ui.setTitle(title);

    var hero = util.el('section', 'detail-hero');
    var bg = util.el('div', 'hero-bg');
    var initialImage = item ? (item.image || '') : (tmdb.backdrop || tmdb.poster || '');
    if (initialImage) { bg.style.backgroundImage = util.cssUrl(initialImage); }
    hero.appendChild(bg);

    var body = util.el('div', 'detail-body');
    body.appendChild(util.el('p', 'eyebrow', source ? source.name : 'TMDB'));

    var titleEl = util.el('h1', 'detail-title', title);
    body.appendChild(titleEl);

    var chips = util.el('div', 'hero-chips');
    if (item) {
      if (item.subtitle) { chips.appendChild(MH.ui.chip(item.subtitle)); }
      if (item.type === 'live') { chips.appendChild(MH.ui.chip('Live', 'live')); }
      if (MH.data.isWatched(source.id, item.id)) { chips.appendChild(MH.ui.chip('Watched', 'green')); }
    }
    if (tmdb) {
      if (tmdb.year) { chips.appendChild(MH.ui.chip(tmdb.year)); }
      if (tmdb.rating) { chips.appendChild(MH.ui.chip('\u2605 ' + tmdb.rating, 'gold')); }
      chips.appendChild(MH.ui.chip(tmdb.kind === 'tv' ? 'Series' : 'Movie', 'accent'));
    }
    body.appendChild(chips);

    var overview = util.el('p', 'detail-overview', (item && item.raw && item.raw.Overview) || (tmdb && tmdb.overview) || '');
    if (!overview.textContent) { overview.style.display = 'none'; }
    body.appendChild(overview);

    var actions = util.el('div', 'hero-actions');
    body.appendChild(actions);
    hero.appendChild(body);
    view.appendChild(hero);

    var extras = util.el('div');
    view.appendChild(extras);

    /* ---------- actions ---------- */

    function addButton(label, cls, handler) {
      var node = util.el('div', 'btn focusable' + (cls ? ' ' + cls : ''), label);
      node.onclick = handler;
      actions.appendChild(node);
      return node;
    }

    if (item && item.type !== 'folder') {
      var record = MH.data.progressFor(source.id, item.id);
      var resumable = record && !record.done && record.position > 20;
      addButton(resumable ? 'Resume' : 'Play', 'primary', function () {
        MH.app.play(source, item, {});
      });
      if (resumable) {
        addButton('Start over', '', function () {
          MH.data.clearProgress(source.id, item.id);
          MH.app.play(source, item, { startAt: 0 });
        });
      }
      if (item.type === 'live') {
        addButton('Live TV', '', function () { MH.app.goRoot('live'); });
      }
    }

    if (item && item.type === 'folder') {
      addButton('Open', 'primary', function () {
        MH.app.go('browse', { sourceId: source.id, node: item });
      });
    }

    if (tmdb) {
      var playButton = addButton('Find in your sources', 'primary', function () {
        playButton.textContent = 'Searching\u2026';
        MH.findInSources(tmdb.title).then(function (matches) {
          playButton.textContent = 'Find in your sources';
          renderMatches(matches);
        }).catch(function () {
          playButton.textContent = 'Find in your sources';
          MH.ui.toast('That search failed. Check the source status in Settings.');
        });
      });
      if (tmdb.overview) { overview.style.display = 'block'; }
    }

    /* ---------- children (episodes, seasons, seasons of a series) ---------- */

    if (item && item.type === 'folder' && source) {
      var module = MH.sources[source.kind];
      var rail = MH.ui.rail({ title: 'Contents', subtitle: 'from ' + source.name });
      extras.appendChild(rail.el);
      extras.appendChild(MH.ui.spinner('Loading\u2026'));

      var nodeId = item.id;
      if (module.open) {
        var mapped = module.open(source, item);
        if (mapped) { nodeId = mapped; }
      }

      (module.children ? module.children(source, nodeId) : Promise.resolve([]))
        .then(function (items) {
          util.clear(extras);
          if (!items.length) {
            extras.appendChild(MH.ui.error('This folder is empty.'));
            return;
          }
          rail.clear();
          items.forEach(function (child) {
            rail.add(MH.ui.card({
              title: child.title,
              meta: child.subtitle,
              image: child.image,
              watched: MH.data.isWatched(source.id, child.id),
              progress: MH.data.progressValue(source.id, child.id),
              onClick: function () {
                if (child.type === 'folder') {
                  MH.app.go('browse', { sourceId: source.id, node: child });
                } else {
                  MH.app.play(source, child, {});
                }
              }
            }));
          });
          extras.appendChild(rail.el);
        })
        .catch(function (err) {
          util.clear(extras);
          extras.appendChild(MH.ui.error('Could not list the contents.',
            (err && err.message) || String(err)));
        });
    }

    function renderMatches(matches) {
      var existing = util.qs(extras, '.match-rail');
      if (existing) { extras.removeChild(existing); }

      if (!matches.length) {
        extras.appendChild(MH.ui.error('Not in your library.',
          'None of the configured sources returned a match. Media Hub does not fetch a ' +
          'stream from anywhere else.'));
        return;
      }

      var rail = MH.ui.rail({ title: 'In your sources', subtitle: matches.length + ' matches' });
      rail.el.className = 'rail match-rail';
      matches.forEach(function (match) {
        rail.add(MH.ui.card({
          title: match.item.title,
          meta: match.source.name + (match.item.subtitle ? ' \u00b7 ' + match.item.subtitle : ''),
          image: match.item.image,
          onClick: function () {
            if (match.item.type === 'folder') {
              MH.app.go('browse', { sourceId: match.source.id, node: match.item });
            } else {
              MH.app.play(match.source, match.item, {});
            }
          }
        }));
      });
      extras.appendChild(rail.el);
      MH.focus.refresh();
    }

    /* ---------- metadata from TMDB ---------- */

    if (item && MH.tmdb.configured() && (!item.raw || !item.raw.Overview)) {
      MH.tmdb.search(item.title).then(function (entries) {
        if (!entries.length) { return; }
        var match = entries[0];
        if (!initialImage && (match.backdrop || match.poster)) {
          bg.style.backgroundImage = util.cssUrl(match.backdrop || match.poster);
        }
        if (!overview.textContent && match.overview) {
          overview.textContent = match.overview;
          overview.style.display = 'block';
        }
        if (match.rating) { chips.appendChild(MH.ui.chip('\u2605 ' + match.rating, 'gold')); }
        if (match.year) { chips.appendChild(MH.ui.chip(match.year)); }
      }).catch(function () { /* metadata is a bonus, never a blocker */ });
    }

    return function () {
      /* nothing to tear down; async callbacks are dropped by the argument checks */
    };
  };

})(window);
