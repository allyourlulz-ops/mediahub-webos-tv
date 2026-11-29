/* Media Hub — EPG guide: channels with now and next from XMLTV.
   Guides are large; the first load says so, the parse keeps only what is still
   useful, and the row list is paged like every other list. */
(function (global) {
  'use strict';

  var MH = global.MH;
  var util = MH.util;

  var PAGE = 60;

  function guideSources() {
    return MH.data.enabledSources().filter(function (source) {
      var module = MH.sources[source.kind];
      return module && module.epgUrl && module.channels;
    });
  }

  MH.screens.guide = function (view) {
    MH.ui.setTitle('Guide');

    var sources = guideSources();
    var channels = [];
    var guide = null;
    var rendered = 0;
    var generation = 0;
    var listEl = null;
    var hooksActive = false;

    var head = MH.ui.head('Guide', 'Now and next for the first source that carries a guide.');
    view.appendChild(head);

    var actions = util.el('div', 'chip-row');
    actions.appendChild(MH.ui.button('Refresh', 'small', function () { load(true); }));
    actions.appendChild(MH.ui.button('Live TV', 'small', function () { MH.app.goRoot('live'); }));
    view.appendChild(actions);

    var body = util.el('div');
    view.appendChild(body);

    if (!sources.length) {
      body.appendChild(MH.ui.error('No source has a guide address.',
        'Xtream panels answer xmltv.php automatically. For an M3U playlist, set an XMLTV ' +
        'address on the source. Both must be reachable from the TV: if the host sends no ' +
        'CORS header, set a relay in Settings.'));
      return;
    }

    var unhook = MH.focus.hook(function (node) {
      if (!hooksActive || !listEl || !node || node.parentNode !== listEl) { return; }
      if (rendered >= channels.length) { return; }
      var siblings = listEl.children;
      for (var i = siblings.length - 10; i < siblings.length; i++) {
        if (siblings[i] === node) { renderPage(); return; }
      }
    });

    function load(force) {
      var token = ++generation;
      var source = sources[0];
      var module = MH.sources[source.kind];

      util.clear(body);
      hooksActive = false;
      body.appendChild(MH.ui.spinner('Loading the guide\u2026 a big one can take a minute.'));
      MH.ui.status(source.name);

      module.channels(source).then(function (items) {
        if (token !== generation) { return null; }
        channels = items;
        var url = module.epgUrl(source);
        if (!url) {
          throw {
            name: 'EpgError',
            message: 'This source has no guide address. For an M3U playlist, set an XMLTV ' +
              'address on the source (or check that the playlist header carries url-tvg).'
          };
        }
        return MH.epg.load(url, force).then(function (loaded) {
          if (token !== generation) { return; }
          guide = loaded;
          render();
        });
      }).catch(function (err) {
        if (token !== generation) { return; }
        util.clear(body);
        body.appendChild(MH.ui.error('The guide could not be loaded.',
          ((err && err.message) || String(err)) +
          '  If this says network or CORS, set a relay address in Settings.'));
      });
    }

    function render() {
      util.clear(body);
      rendered = 0;
      listEl = null;
      hooksActive = false;

      if (!channels.length) {
        body.appendChild(MH.ui.error('The panel returned no channels for the guide.'));
        return;
      }

      listEl = util.el('div', 'list');
      body.appendChild(listEl);
      hooksActive = true;
      renderPage();
      MH.focus.refresh();
    }

    function renderPage() {
      if (!listEl) { return; }
      var end = Math.min(channels.length, rendered + PAGE);
      var fragment = document.createDocumentFragment();
      for (var i = rendered; i < end; i++) {
        fragment.appendChild(channelRow(channels[i], i));
      }
      listEl.appendChild(fragment);
      rendered = end;
      MH.focus.refresh();
    }

    function channelRow(item, index) {
      var channelId = MH.epg.resolve(guide, [
        item.raw && item.raw.tvgId,
        item.raw && item.raw.epgId,
        item.title
      ]);
      var now = MH.epg.now(guide, channelId);
      var upcoming = MH.epg.upcoming(guide, channelId, 2);
      var next = upcoming.length > 1 ? upcoming[1] : null;

      var row = util.el('div', 'guide-channel');

      row.appendChild(util.el('div', 'guide-name', item.title));

      var slots = util.el('div', 'guide-slots');

      if (now) {
        var nowSlot = util.el('div', 'guide-slot now');
        nowSlot.style.width = '520px';
        nowSlot.appendChild(util.el('div', 'guide-slot-title', now.title));
        nowSlot.appendChild(util.el('div', 'guide-slot-time',
          MH.epg.time(now.start) + '\u2013' + MH.epg.time(now.stop) + ' \u00b7 ' +
          Math.round(MH.epg.progress(now) * 100) + '%'));
        slots.appendChild(nowSlot);
      } else {
        var blank = util.el('div', 'guide-slot');
        blank.style.width = '520px';
        blank.appendChild(util.el('div', 'guide-slot-title', 'No guide data'));
        blank.appendChild(util.el('div', 'guide-slot-time', ''));
        slots.appendChild(blank);
      }

      if (next) {
        var nextSlot = util.el('div', 'guide-slot');
        nextSlot.style.width = '380px';
        nextSlot.appendChild(util.el('div', 'guide-slot-title', next.title));
        nextSlot.appendChild(util.el('div', 'guide-slot-time', MH.epg.time(next.start) + ' next'));
        slots.appendChild(nextSlot);
      }

      row.appendChild(slots);
      row.onclick = function () { playAt(index); };
      MH.ui.focusable(row);
      return row;
    }

    function playAt(index) {
      if (index < 0 || index >= channels.length) { return; }
      MH.app.play(sources[0], channels[index], {
        live: true,
        onNext: function () { playAt(index + 1); },
        onPrev: function () { playAt(index - 1); }
      });
    }

    load(false);

    return function () {
      generation++;
      hooksActive = false;
      unhook();
    };
  };

})(window);
