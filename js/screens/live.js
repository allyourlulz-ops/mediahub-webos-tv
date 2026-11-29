/* Media Hub — Live TV: every channel from every live-capable source, filtered by
   all / favourites / recently watched, paged so a 12,000-channel panel does not
   build 12,000 rows, with channel up/down inside the player. */
(function (global) {
  'use strict';

  var MH = global.MH;
  var util = MH.util;

  var PAGE = 60;

  function liveSources() {
    return MH.data.enabledSources().filter(function (source) {
      var module = MH.sources[source.kind];
      return module && module.channels;
    });
  }

  MH.screens.live = function (view) {
    MH.ui.setTitle('Live TV');

    var sources = liveSources();
    var entries = [];
    var filtered = [];
    var rendered = 0;
    var filter = 'all';
    var generation = 0;
    var listEl = null;
    var hooksActive = false;

    var head = MH.ui.head('Live TV', 'Channels from your own panels and playlists.');
    view.appendChild(head);

    var chips = MH.ui.chips({
      labels: ['All channels', 'Favourites', 'Recently watched'],
      active: 0,
      onSelect: function (index) {
        filter = index === 0 ? 'all' : (index === 1 ? 'fav' : 'recent');
        applyFilter();
      }
    });
    view.appendChild(chips.el);

    var body = util.el('div');
    view.appendChild(body);

    if (!sources.length) {
      body.appendChild(MH.ui.error('No source offers live channels yet.',
        'Add an Xtream Codes panel or an M3U playlist in Settings. Jellyfin and Plex ' +
        'play their own live TV only when the server exposes it, which this client ' +
        'does not assume.'));
      body.appendChild(MH.ui.button('Open Settings', 'primary', function () {
        MH.app.goRoot('settings');
      }));
      return;
    }

    var unhook = MH.focus.hook(function (node) {
      if (!hooksActive || !listEl || !node || node.parentNode !== listEl) { return; }
      if (rendered >= filtered.length) { return; }
      var siblings = listEl.children;
      for (var i = siblings.length - 10; i < siblings.length; i++) {
        if (siblings[i] === node) { renderPage(); return; }
      }
    });

    function recordEntry(record) {
      var source = MH.data.source(record.sourceId);
      if (!source) { return null; }
      return { source: source, item: MH.data.recordItem(record) };
    }

    function applyFilter() {
      if (filter === 'all') {
        filtered = entries.slice();
      } else if (filter === 'fav') {
        filtered = MH.data.favourites().map(recordEntry).filter(function (entry) { return !!entry; });
      } else {
        filtered = MH.data.recentChannels().map(recordEntry).filter(function (entry) { return !!entry; });
      }
      render();
    }

    function render() {
      util.clear(body);
      rendered = 0;
      listEl = null;
      hooksActive = false;

      if (!filtered.length) {
        if (filter !== 'all') {
          body.appendChild(MH.ui.error(filter === 'fav'
            ? 'No favourites yet.'
            : 'Nothing watched recently.',
            'Open All channels and press the star beside a channel to keep it here.'));
        } else {
          body.appendChild(MH.ui.error('No channels came back.',
            'The source answered, but with no live streams. Check the account is active.'));
        }
        return;
      }

      listEl = util.el('div', 'list');
      body.appendChild(listEl);
      hooksActive = true;
      renderPage();
    }

    function renderPage() {
      if (!listEl) { return; }
      var end = Math.min(filtered.length, rendered + PAGE);
      var fragment = document.createDocumentFragment();
      for (var i = rendered; i < end; i++) {
        fragment.appendChild(channelRow(filtered[i], i));
      }
      listEl.appendChild(fragment);
      rendered = end;
      MH.focus.refresh();
    }

    function channelRow(entry, index) {
      var row = util.el('div', 'list-item');

      var number = util.el('div', '', String(index + 1));
      number.style.width = '70px';
      number.style.flex = '0 0 70px';
      number.style.fontSize = '17px';
      number.style.color = '#6d7c8d';
      row.appendChild(number);

      if (entry.item.image) {
        var thumb = util.el('div', 'li-thumb');
        thumb.style.backgroundSize = 'contain';
        thumb.style.backgroundRepeat = 'no-repeat';
        MH.lazy.watch(thumb, function () {
          thumb.style.backgroundImage = util.cssUrl(entry.item.image);
        });
        row.appendChild(thumb);
      }

      var main = util.el('div', 'li-main');
      main.appendChild(util.el('div', 'li-title', entry.item.title));
      main.appendChild(util.el('div', 'li-sub',
        (entry.item.subtitle ? entry.item.subtitle + ' \u00b7 ' : '') + entry.source.name));
      row.appendChild(main);

      var isFav = MH.data.isFavourite(entry.source.id, entry.item.id);
      var star = util.el('div', 'li-right focusable', isFav ? '\u2605 Favourite' : '\u2606 Favourite');
      star.style.color = isFav ? 'var(--gold)' : 'var(--soft)';
      star.onclick = function (event) {
        event.stopPropagation();
        var added = MH.data.toggleFavourite(entry.source, entry.item);
        star.textContent = added ? '\u2605 Favourite' : '\u2606 Favourite';
        star.style.color = added ? 'var(--gold)' : 'var(--soft)';
        MH.ui.toast(added ? 'Added to favourites' : 'Removed from favourites', 2200);
      };
      row.appendChild(star);

      row.onclick = function () { playAt(index); };
      MH.ui.focusable(row);
      return row;
    }

    function playAt(index) {
      if (index < 0 || index >= filtered.length) { return; }
      var entry = filtered[index];
      MH.app.play(entry.source, entry.item, {
        live: true,
        onNext: function () { playAt(index + 1); },
        onPrev: function () { playAt(index - 1); }
      });
    }

    function load() {
      var token = ++generation;
      util.clear(body);
      body.appendChild(MH.ui.spinner('Loading channels\u2026'));
      MH.ui.status(sources.length + ' live source' + (sources.length === 1 ? '' : 's'));

      var jobs = sources.map(function (source) {
        return MH.sources[source.kind].channels(source).then(function (items) {
          return items.map(function (item) {
            if (item.subtitle && item.subtitle !== source.name) {
              item.subtitle = item.subtitle + ' \u00b7 ' + source.name;
            } else if (!item.subtitle) {
              item.subtitle = source.name;
            }
            return { source: source, item: item };
          });
        }).catch(function (err) {
          MH.log('live: ' + source.name + ' failed: ' + ((err && err.message) || err));
          MH.ui.toast(source.name + ' did not answer; other sources are listed.', 5000);
          return [];
        });
      });

      Promise.all(jobs).then(function (groups) {
        if (token !== generation) { return; }
        entries = [];
        groups.forEach(function (group) { entries = entries.concat(group); });
        applyFilter();
      });
    }

    var actions = util.el('div', 'chip-row');
    actions.appendChild(MH.ui.button('Refresh', 'small', load));
    actions.appendChild(MH.ui.button('Guide', 'small', function () { MH.app.goRoot('guide'); }));
    view.appendChild(actions);

    load();

    return function () {
      generation++;
      hooksActive = false;
      unhook();
    };
  };

})(window);
