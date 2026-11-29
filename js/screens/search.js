/* Media Hub — search across every configured source, with TMDB underneath for
   discovery. The first press opens the on-screen keyboard; the results rail
   appears as each source answers. */
(function (global) {
  'use strict';

  var MH = global.MH;
  var util = MH.util;

  MH.screens.search = function (view) {
    MH.ui.setTitle('Search');

    var term = '';
    var stopped = false;

    view.appendChild(MH.ui.head('Search', 'Your own sources first, then TMDB for discovery.'));

    var chipBar = util.el('div', 'chip-row');
    var searchButton = util.el('div', 'chip-btn focusable', 'Search\u2026');
    chipBar.appendChild(searchButton);
    view.appendChild(chipBar);

    var results = util.el('div');
    view.appendChild(results);

    function prompt() {
      MH.osk.open({
        title: 'Search every source',
        value: term,
        onDone: function (value) {
          term = value;
          if (!term) { return; }
          searchButton.textContent = '"' + util.truncate(term, 28) + '"';
          run(term);
        }
      });
    }
    searchButton.onclick = prompt;

    function rail(title, subtitle) {
      var railNode = MH.ui.rail({ title: title, subtitle: subtitle || '' });
      results.appendChild(railNode.el);
      return railNode;
    }

    function card(source, item) {
      return MH.ui.card({
        title: item.title,
        meta: source.name + (item.subtitle ? ' \u00b7 ' + item.subtitle : ''),
        image: item.image,
        watched: MH.data.isWatched(source.id, item.id),
        progress: MH.data.progressValue(source.id, item.id),
        onClick: function () {
          if (item.type === 'folder') {
            MH.app.go('browse', { sourceId: source.id, node: item });
          } else {
            MH.app.go('detail', { sourceId: source.id, item: item });
          }
        }
      });
    }

    function run(query) {
      util.clear(results);
      stopped = false;

      var sources = MH.data.enabledSources().filter(function (source) {
        var module = MH.sources[source.kind];
        return module && module.search;
      });

      if (!sources.length) {
        results.appendChild(MH.ui.error('No source can search yet.',
          'Add Jellyfin, Emby, Plex, Xtream or M3U in Settings. TMDB results below are ' +
          'discovery only, and play only what your own sources hold.'));
      }

      var localRail = null;
      var pending = sources.length;
      var total = 0;

      sources.forEach(function (source) {
        MH.sources[source.kind].search(source, query).then(function (items) {
          if (stopped) { return; }
          if (items.length) {
            if (!localRail) { localRail = rail('In your library', 'from ' + query); }
            items.slice(0, 24).forEach(function (item) {
              localRail.add(card(source, item));
              total++;
            });
            MH.focus.refresh();
          }
        }).catch(function (err) {
          MH.log('search on ' + source.name + ' failed: ' + ((err && err.message) || err));
        }).then(function () {
          pending--;
          if (stopped || pending > 0) { return; }
          if (!total && sources.length) {
            results.appendChild(MH.ui.error('Nothing in your sources matched "' + query + '".',
              'The TMDB row below is discovery only: it finds titles, never streams.'));
          }
        });
      });

      if (MH.tmdb.configured()) {
        MH.tmdb.search(query).then(function (entries) {
          if (stopped || !entries.length) { return; }
          var railNode = rail('TMDB', 'discovery, not a stream');
          entries.forEach(function (entry) {
            railNode.add(MH.ui.card({
              title: entry.title,
              meta: entry.year ? (entry.year + (entry.kind === 'tv' ? ' \u00b7 Series' : '')) : '',
              image: entry.poster || entry.backdrop,
              onClick: function () { MH.app.go('detail', { tmdb: entry }); }
            }));
          });
          MH.focus.refresh();
        }).catch(function (err) {
          MH.log('tmdb search failed: ' + ((err && err.message) || err));
        });
      }
    }

    var placeholder = util.el('div', 'empty', 'Press Search, type a title, and Media Hub looks ' +
      'through every source you have connected.');
    results.appendChild(placeholder);

    if (MH.data.settings().lastSearch) {
      term = MH.data.settings().lastSearch;
    }

    return function () { stopped = true; };
  };

})(window);
