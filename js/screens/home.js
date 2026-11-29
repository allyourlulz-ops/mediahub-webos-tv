/* Media Hub — Home feed.
   A rotating hero over a stack of rails, the first rail overlapping the hero.
   Rows are built lazily: a rail is fetched only when it approaches the viewport
   (IntersectionObserver), so a home with twelve rows still opens instantly. */
(function (global) {
  'use strict';

  var MH = global.MH;
  var util = MH.util;

  function tmdbChips(entry) {
    var chips = [];
    if (entry.year) { chips.push({ label: entry.year }); }
    if (entry.rating) { chips.push({ label: '\u2605 ' + entry.rating, cls: 'gold' }); }
    chips.push({ label: entry.kind === 'tv' ? 'Series' : 'Movie', cls: 'accent' });
    return chips;
  }

  function heroEntry(entry) {
    return {
      tmdb: entry,
      title: entry.title,
      overview: entry.overview,
      image: entry.backdrop || entry.poster,
      chips: tmdbChips(entry),
      eyebrow: 'Trending today'
    };
  }

  MH.screens.home = function (view) {
    MH.ui.setTitle('Home');
    var stopped = false;

    var hero = MH.ui.hero({
      onPlay: function (entry) {
        if (entry.tmdb) { playFromDiscovery(entry.tmdb); }
        else { MH.app.goRoot('settings'); }
      },
      onMore: function (entry) {
        if (entry.tmdb) { MH.app.go('detail', { tmdb: entry.tmdb }); }
        else { MH.app.goRoot('settings'); }
      }
    });
    view.appendChild(hero.el);

    var rails = util.el('div', 'feed');
    view.appendChild(rails);

    /* ---------- hero content ---------- */

    if (MH.tmdb.configured()) {
      MH.tmdb.row({ id: 'trending', title: 'Trending', path: '/trending/all/week' })
        .then(function (items) {
          if (stopped) { return; }
          var entries = [];
          for (var i = 0; i < items.length && entries.length < 5; i++) {
            if (items[i].backdrop) { entries.push(heroEntry(items[i])); }
          }
          if (!entries.length) { return; }
          hero.setEntries(entries);
          hero.start(11000);
          MH.focus.refresh();
        })
        .catch(function (err) {
          MH.log('hero failed: ' + ((err && err.message) || err));
        });
    } else {
      hero.setEntries([{
        title: 'Your media, on your TV',
        overview: 'Connect your own Jellyfin, Emby or Plex server, an Xtream panel or an M3U ' +
          'playlist. Media Hub ships no films, series or channels; it plays what your ' +
          'sources return.',
        chips: [{ label: 'No TMDB key', cls: 'accent' }, { label: 'Add sources in Settings' }],
        eyebrow: 'Media Hub for webOS TV 4.5',
        actionLabel: 'Open settings'
      }]);
    }

    /* ---------- rail helpers ---------- */

    function removeNode(node) {
      if (node && node.parentNode) { node.parentNode.removeChild(node); }
    }

    /* Placeholder that becomes one rail once it comes near the viewport. */
    function lazyRail(title, subtitle, loader, renderCard) {
      var skeleton = MH.ui.skeletonRail(6);
      rails.appendChild(skeleton);

      MH.lazy.watch(skeleton, function () {
        if (stopped) { return; }
        loader().then(function (items) {
          if (stopped) { return; }
          if (!items || !items.length) { removeNode(skeleton); return; }
          var rail = MH.ui.rail({ title: title, subtitle: subtitle || '' });
          var cards = [];
          for (var i = 0; i < items.length; i++) {
            cards.push(renderCard(items[i]));
          }
          rail.addAll(cards);
          if (skeleton.parentNode) { skeleton.parentNode.replaceChild(rail.el, skeleton); }
          MH.focus.refresh();
        }).catch(function (err) {
          MH.log('rail "' + title + '" failed: ' + ((err && err.message) || err));
          removeNode(skeleton);
        });
      });
    }

    function sourceCard(source, item) {
      return MH.ui.card({
        title: item.title,
        meta: item.subtitle || '',
        image: item.image,
        progress: MH.data.progressValue(source.id, item.id),
        watched: MH.data.isWatched(source.id, item.id),
        onClick: function () { openSourceItem(source, item); }
      });
    }

    function openSourceItem(source, item) {
      if (item.type === 'folder') {
        MH.app.go('browse', { sourceId: source.id, node: item });
        return;
      }
      MH.app.go('detail', { sourceId: source.id, item: item });
    }

    function tmdbCard(entry) {
      return MH.ui.card({
        title: entry.title,
        meta: entry.year ? (entry.year + (entry.kind === 'tv' ? ' \u00b7 Series' : '')) : (entry.kind === 'tv' ? 'Series' : ''),
        image: entry.poster || entry.backdrop,
        onClick: function () { MH.app.go('detail', { tmdb: entry }); }
      });
    }

    /* ---------- continue watching ---------- */

    var continueList = MH.data.continueWatching(14);
    if (continueList.length) {
      var cwRail = MH.ui.rail({ title: 'Continue watching', subtitle: continueList.length + ' to finish' });
      continueList.forEach(function (record) {
        var source = MH.data.source(record.sourceId);
        if (!source) { return; }
        var item = {
          id: record.itemId,
          title: record.title,
          image: record.image,
          type: record.type,
          raw: record.raw
        };
        var left = Math.max(0, record.duration - record.position);
        cwRail.add(MH.ui.card({
          title: record.title,
          meta: util.fmtDuration(left) + ' left',
          image: record.image,
          progress: record.duration ? record.position / record.duration : 0,
          onClick: function () { MH.app.play(source, item, {}); }
        }));
      });
      rails.appendChild(cwRail.el);
    }

    /* ---------- Trakt watchlist ---------- */

    if (MH.trakt && MH.trakt.connected()) {
      lazyRail('Trakt watchlist', 'from your account', function () {
        return MH.trakt.watchlist();
      }, tmdbCard);
    }

    /* ---------- TMDB rows ---------- */

    if (MH.tmdb.configured()) {
      MH.tmdb.rows().forEach(function (row) {
        if (row.id === 'trending') { return; }
        lazyRail(row.title, 'TMDB', function () {
          return MH.tmdb.row(row);
        }, tmdbCard);
      });
    }

    /* ---------- sources ---------- */

    MH.data.enabledSources().forEach(function (source) {
      var module = MH.sources[source.kind];
      if (!module) { return; }

      if (source.kind === 'addon') {
        lazyRail(source.name, 'add-on catalogs', function () {
          return module.roots(source).then(function (catalogs) {
            return catalogs.slice(0, 6).map(function (catalog) {
              return { title: catalog.title, catalog: catalog };
            });
          });
        }, function (entry) {
          return MH.ui.card({
            title: entry.title,
            meta: 'Open catalog',
            onClick: function () { MH.app.go('browse', { sourceId: source.id, node: entry.catalog }); }
          });
        });
        return;
      }

      if (source.kind === 'xtream' || source.kind === 'm3u') {
        var entries = [];
        if (source.kind === 'm3u') {
          entries.push({ title: 'Live channels', meta: 'The whole playlist', action: function () { MH.app.goRoot('live'); } });
          entries.push({ title: 'Guide', meta: 'Now and next', action: function () { MH.app.goRoot('guide'); } });
        } else {
          entries.push({ title: 'Live TV', meta: 'Channels by category', action: function () { MH.app.go('browse', { sourceId: source.id, node: { id: 'live', title: 'Live TV' } }); } });
          entries.push({ title: 'Movies', meta: 'VOD by category', action: function () { MH.app.go('browse', { sourceId: source.id, node: { id: 'vod', title: 'Movies' } }); } });
          entries.push({ title: 'Series', meta: 'Shows by category', action: function () { MH.app.go('browse', { sourceId: source.id, node: { id: 'series', title: 'Series' } }); } });
        }
        var rail = MH.ui.rail({ title: source.name, subtitle: 'browse this source' });
        entries.forEach(function (entry) {
          rail.add(MH.ui.card({
            title: entry.title,
            meta: entry.meta,
            onClick: entry.action
          }));
        });
        rails.appendChild(rail.el);
        return;
      }

      /* Jellyfin / Plex: one rail per library, loaded together. */
      var placeholder = MH.ui.skeletonRail(6);
      rails.appendChild(placeholder);
      MH.lazy.watch(placeholder, function () {
        if (stopped) { return; }
        module.roots(source).then(function (libraries) {
          if (stopped) { return; }
          removeNode(placeholder);
          if (!libraries.length) { return; }
          libraries.slice(0, 5).forEach(function (library) {
            var rail = MH.ui.rail({ title: library.title, subtitle: source.name });
            rails.appendChild(rail.el);
            module.children(source, library.id).then(function (items) {
              if (stopped) { return; }
              var cards = [];
              for (var i = 0; i < items.length && i < 24; i++) {
                cards.push(sourceCard(source, items[i]));
              }
              rail.addAll(cards);
              if (!cards.length) { removeNode(rail.el); }
              MH.focus.refresh();
            }).catch(function (err) {
              MH.log('library "' + library.title + '" failed: ' + ((err && err.message) || err));
              removeNode(rail.el);
            });
          });
        }).catch(function (err) {
          MH.log('source "' + source.name + '" failed: ' + ((err && err.message) || err));
          removeNode(placeholder);
        });
      });
    });

    /* ---------- empty state ---------- */

    if (!MH.data.sources().length) {
      var intro = util.el('section', 'rail');
      var head = util.el('div', 'rail-head');
      head.appendChild(util.el('h3', '', 'Start here'));
      intro.appendChild(head);
      var strip = util.el('div', 'rail-strip');

      var starters = [
        { title: 'Settings', meta: 'Add a source or a key', run: function () { MH.app.goRoot('settings'); } },
        { title: 'Probe', meta: 'What this TV decodes', run: function () { MH.app.goRoot('probe'); } },
        { title: 'Search', meta: 'Find a title you own', run: function () { MH.app.goRoot('search'); } }
      ];
      starters.forEach(function (entry) {
        strip.appendChild(MH.ui.card({ title: entry.title, meta: entry.meta, onClick: entry.run }));
      });
      intro.appendChild(strip);
      rails.appendChild(intro);
    }

    /* ---------- discovery playback ---------- */

    function playFromDiscovery(entry) {
      MH.ui.status('Searching your sources for ' + entry.title + '\u2026');
      MH.findInSources(entry.title).then(function (matches) {
        var playable = matches.filter(function (match) { return match.item.type !== 'folder'; });
        if (!playable.length) {
          MH.app.go('detail', { tmdb: entry });
          return;
        }
        MH.app.play(playable[0].source, playable[0].item, {});
      }).catch(function (err) {
        MH.log('discovery search failed: ' + ((err && err.message) || err));
        MH.app.go('detail', { tmdb: entry });
      });
    }

    return function () {
      stopped = true;
      hero.stop();
    };
  };

})(window);
