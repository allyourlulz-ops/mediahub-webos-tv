/* Media Hub — settings: appearance (accent, card shape, font), sources, keys,
   tracking, relay, diagnostics. Everything is stored in this TV's localStorage. */
(function (global) {
  'use strict';

  var MH = global.MH;
  var util = MH.util;

  var ACCENTS = [
    { id: 'white', label: 'White', colour: '#ededed' },
    { id: 'amber', label: 'Amber', colour: '#f5b942' },
    { id: 'coral', label: 'Coral', colour: '#ff6f5e' },
    { id: 'teal', label: 'Teal', colour: '#2ec4a6' },
    { id: 'cyan', label: 'Cyan', colour: '#48b9e5' },
    { id: 'pink', label: 'Pink', colour: '#ef6bb6' }
  ];

  function textRow(parent, label, key, options) {
    options = options || {};
    var row = util.el('div', 'list-item');

    var main = util.el('div', 'li-main');
    main.appendChild(util.el('div', 'li-title', label));

    var valueEl = util.el('div', 'li-sub', '');
    main.appendChild(valueEl);

    if (options.why) {
      var why = util.el('div', 'li-sub', options.why);
      why.style.whiteSpace = 'normal';
      why.style.marginTop = '6px';
      why.style.color = 'var(--soft)';
      main.appendChild(why);
    }
    row.appendChild(main);
    row.appendChild(util.el('div', 'li-right', 'Enter'));

    function refresh() {
      var value = MH.data.settings()[key] || '';
      if (!value) {
        valueEl.textContent = options.hint || 'not set';
        valueEl.style.color = 'var(--soft)';
      } else if (options.mask) {
        valueEl.textContent = new Array(value.length + 1).join('\u2022');
        valueEl.style.color = 'var(--text)';
      } else {
        valueEl.textContent = util.truncate(value, 70);
        valueEl.style.color = 'var(--text)';
      }
    }

    row.onclick = function () {
      MH.osk.open({
        title: label,
        value: MH.data.settings()[key] || '',
        mask: !!options.mask,
        onDone: function (value) {
          var patch = {};
          patch[key] = value;
          MH.data.patchSettings(patch);
          refresh();
          MH.ui.toast(label + (value ? ' saved' : ' cleared'), 2200);
        }
      });
    };

    refresh();
    MH.ui.focusable(row);
    parent.appendChild(row);
    return row;
  }

  MH.screens.settings = function (view) {
    MH.ui.setTitle('Settings');

    view.appendChild(MH.ui.head('Settings',
      'Sources, keys and appearance. Nothing here leaves the TV except requests to the ' +
      'services you configure.'));

    /* ---------------- appearance ---------------- */

    view.appendChild(MH.ui.subhead('Appearance'));

    var accentRow = util.el('div', 'chip-row');
    var accentChips = [];
    ACCENTS.forEach(function (accent) {
      var chip = util.el('div', 'chip-btn focusable', accent.label);
      chip.style.borderBottom = '4px solid ' + accent.colour;
      if (MH.data.settings().accent === accent.id) { chip.classList.add('is-active'); }
      chip.onclick = function () {
        MH.data.patchSettings({ accent: accent.id });
        MH.app.applyLook();
        accentChips.forEach(function (node) { node.classList.remove('is-active'); });
        chip.classList.add('is-active');
        MH.ui.toast(accent.label + ' accent', 2000);
      };
      accentChips.push(chip);
      accentRow.appendChild(chip);
    });
    view.appendChild(accentRow);

    var accentNote = util.el('div', 'empty',
      'Blue on the remote switches between landscape and poster cards.');
    accentNote.style.fontSize = '16px';
    accentNote.style.margin = '0 0 14px 0';
    view.appendChild(accentNote);

    var shapeRow = util.el('div', 'chip-row');
    shapeRow.appendChild(MH.ui.button(
      MH.data.settings().posterMode ? 'Cards: posters' : 'Cards: landscape',
      'small',
      function () {
        MH.data.patchSettings({ posterMode: !MH.data.settings().posterMode });
        MH.app.applyLook();
        MH.app.refresh();
      }
    ));
    view.appendChild(shapeRow);

    view.appendChild(MH.ui.subhead('Font'));

    var fontRow = util.el('div', 'chip-row');
    var fontNote = util.el('div', 'empty');
    fontNote.style.fontSize = '16px';
    fontNote.style.margin = '0 0 18px 0';

    var systemChip = util.el('div', 'chip-btn focusable', 'TV system font');
    var interChip = util.el('div', 'chip-btn focusable', 'Inter');
    if (MH.data.settings().font === 'inter') { interChip.classList.add('is-active'); }
    else { systemChip.classList.add('is-active'); }

    function setFont(name) {
      MH.data.patchSettings({ font: name });
      MH.app.applyLook();
      if (name === 'inter') {
        interChip.classList.add('is-active');
        systemChip.classList.remove('is-active');
      } else {
        systemChip.classList.add('is-active');
        interChip.classList.remove('is-active');
      }
      MH.ui.toast(name === 'inter' ? 'Inter' : 'TV system font', 2000);
    }

    systemChip.onclick = function () { setFont('system'); };
    interChip.onclick = function () { setFont('inter'); };
    fontRow.appendChild(systemChip);
    fontRow.appendChild(interChip);
    view.appendChild(fontRow);
    view.appendChild(fontNote);

    /* Inter is bundled (fonts/Inter-*.woff2). A packaged webOS app loads from
       file://, where a font can be refused; this reports what the TV did. */
    if (global.document.fonts && global.document.fonts.load) {
      global.document.fonts.load('400 16px Inter').then(function (faces) {
        var ok = !!(faces && faces.length);
        fontNote.textContent = ok
          ? 'Inter is bundled with the app and loads on this TV.'
          : 'Inter did not load on this TV (the file:// font policy may block it). ' +
            'The TV system font is used instead; layout is identical.';
        fontNote.style.color = ok ? 'var(--green)' : 'var(--soft)';
      }).catch(function () {
        fontNote.textContent = 'Inter availability could not be checked on this TV.';
        fontNote.style.color = 'var(--soft)';
      });
    } else {
      fontNote.textContent = 'This TV cannot report whether Inter loaded; the system font is used.';
    }

    /* ---------------- sources ---------------- */

    view.appendChild(MH.ui.subhead('Sources'));

    var sources = MH.data.sources();
    if (!sources.length) {
      view.appendChild(util.el('div', 'empty',
        'No sources yet. Add a Jellyfin, Emby or Plex server, an Xtream panel, an M3U ' +
        'playlist or a Stremio-compatible add-on.'));
    }

    sources.forEach(function (source) {
      var module = MH.sources[source.kind] || {};
      var panel = util.el('div', 'panel');

      var title = util.el('div', '');
      title.style.fontSize = '23px';
      title.style.fontWeight = '700';
      title.textContent = source.name || module.label || source.kind;
      panel.appendChild(title);

      var sub = util.el('div', '');
      sub.style.fontSize = '16px';
      sub.style.color = 'var(--muted)';
      sub.style.marginTop = '6px';
      sub.textContent = (module.label || source.kind) +
        (source.kind === 'jellyfin' && source.values && source.values.serverName
          ? ' \u00b7 ' + source.values.serverName
          : '');
      panel.appendChild(sub);

      var result = util.el('div', '');
      result.style.fontSize = '16px';
      result.style.marginTop = '10px';
      result.style.color = 'var(--soft)';
      panel.appendChild(result);

      var buttons = util.el('div', 'chip-row');
      buttons.style.marginTop = '14px';
      buttons.appendChild(MH.ui.button('Edit', 'small', function () {
        MH.app.go('source', { id: source.id });
      }));
      buttons.appendChild(MH.ui.button('Test', 'small', function () {
        result.textContent = 'Testing\u2026';
        result.style.color = 'var(--soft)';
        if (!module.test) { result.textContent = 'No test for this source type.'; return; }
        module.test(source).then(function (answer) {
          result.textContent = answer.detail || 'OK';
          result.style.color = 'var(--green)';
        }).catch(function (err) {
          result.textContent = (err && err.message) || 'Test failed.';
          result.style.color = '#ff8585';
        });
      }));
      buttons.appendChild(MH.ui.button('Delete', 'small danger', function () {
        MH.data.removeSource(source.id);
        MH.ui.toast('Deleted ' + (source.name || 'source'));
        MH.app.refresh();
      }));
      panel.appendChild(buttons);

      view.appendChild(panel);
    });

    var addRow = util.el('div', 'chip-row');
    addRow.appendChild(MH.ui.button('Add a source', 'primary', function () {
      MH.app.go('source', {});
    }));
    view.appendChild(addRow);

    /* ---------------- discovery ---------------- */

    view.appendChild(MH.ui.subhead('Discovery'));

    textRow(view, 'TMDB v3 API key', 'tmdbKey', {
      hint: 'your own key from themoviedb.org',
      mask: true,
      why: 'Enables the hero billboard, discovery rows and metadata. Without it the app ' +
        'still browses and plays your sources.'
    });

    /* ---------------- tracking ---------------- */

    view.appendChild(MH.ui.subhead('Trakt'));

    var traktStatus = util.el('div', 'empty');
    traktStatus.style.fontSize = '17px';
    traktStatus.style.margin = '0 0 16px 0';

    function paintTrakt() {
      if (!MH.trakt.available()) {
        traktStatus.textContent = 'Add a client id and secret from your own Trakt API app.';
        traktStatus.style.color = 'var(--soft)';
        return;
      }
      traktStatus.textContent = MH.trakt.connected()
        ? 'Connected as ' + MH.trakt.who() + '. Plays are scrobbled and the watchlist ' +
          'appears on Home.'
        : 'Not connected. Trakt shows a code to enter on another device.';
      traktStatus.style.color = MH.trakt.connected() ? 'var(--green)' : 'var(--soft)';
    }

    textRow(view, 'Trakt client id', 'traktClientId', { hint: 'trakt.tv/oauth/applications' });
    textRow(view, 'Trakt client secret', 'traktClientSecret', { hint: 'kept on this TV only', mask: true });

    var traktActions = util.el('div', 'chip-row');
    traktActions.appendChild(MH.ui.button('Connect Trakt', 'small primary', function () {
      if (!MH.trakt.available()) {
        traktStatus.textContent = 'Add the client id and secret first.';
        traktStatus.style.color = '#ff8585';
        return;
      }
      traktStatus.textContent = 'Asking Trakt for a device code\u2026';
      MH.trakt.start(function (start) {
        traktStatus.textContent = 'On a phone or computer open ' + start.verification_url +
          ' and enter ' + start.user_code + '. This screen updates by itself.';
        MH.ui.toast('Trakt code: ' + start.user_code + ' \u2014 ' + start.verification_url, 60000);
      }).then(function (token) {
        traktStatus.textContent = 'Connected as ' + (token.username || 'Trakt user') + '.';
        traktStatus.style.color = 'var(--green)';
        MH.ui.toast('Trakt connected');
        MH.app.refresh();
      }).catch(function (err) {
        traktStatus.textContent = (err && err.message) || 'Trakt sign-in failed.';
        traktStatus.style.color = '#ff8585';
      });
    }));
    traktActions.appendChild(MH.ui.button('Disconnect', 'small', function () {
      MH.trakt.disconnect();
      paintTrakt();
      MH.ui.toast('Trakt disconnected');
    }));
    view.appendChild(traktActions);
    view.appendChild(traktStatus);
    paintTrakt();

    /* ---------------- network ---------------- */

    view.appendChild(MH.ui.subhead('Network'));

    textRow(view, 'CORS relay address', 'relayBase', {
      hint: 'https://your-relay.workers.dev (optional)',
      why: 'Needed only for hosts that send no Access-Control-Allow-Origin: IPTV panels, ' +
        'M3U hosts and some guides. Deploy relay/worker.js and paste its address here.'
    });

    /* ---------------- diagnostics ---------------- */

    view.appendChild(MH.ui.subhead('This TV'));

    var facts = util.el('div', 'panel');
    facts.appendChild(MH.ui.kv('Media Hub', MH.version));
    facts.appendChild(MH.ui.kv('localStorage', MH.store.available() ? 'working' : 'blocked, memory only'));
    facts.appendChild(MH.ui.kv('Sources', String(sources.length)));
    facts.appendChild(MH.ui.kv('Continue watching', String(MH.data.continueWatching(99).length)));
    facts.appendChild(MH.ui.kv('Device id', MH.data.deviceId()));
    facts.appendChild(MH.ui.kv('User agent', navigator.userAgent));
    view.appendChild(facts);

    var diagRow = util.el('div', 'chip-row');
    diagRow.appendChild(MH.ui.button('Probe remote and decoders', 'small', function () {
      MH.app.goRoot('probe');
    }));
    view.appendChild(diagRow);

    var erase = MH.ui.button('Erase all data on this TV', 'small danger', function () {
      if (erase.armed) {
        MH.store.remove('sources');
        MH.store.remove('settings');
        MH.store.remove('progress');
        MH.store.remove('favs');
        MH.store.remove('recent');
        MH.ui.toast('Erased. Restart the app to start clean.');
        erase.armed = false;
        MH.app.goRoot('settings');
        return;
      }
      erase.armed = true;
      erase.textContent = 'Press again to erase sources, settings and watch history';
      MH.ui.toast('Press the same button again to confirm.');
    });
    view.appendChild(erase);

    var legal = util.el('div', 'empty',
      'Media Hub ships no movies, series, channels or streams. It connects sources you own ' +
      'or are authorised to use, and plays what they return. Design reference: ARVIO ' +
      '(Apache-2.0); this client is a rewrite for Chromium 53. Inter is bundled under the ' +
      'SIL Open Font License.');
    legal.style.fontSize = '15px';
    legal.style.marginTop = '30px';
    view.appendChild(legal);
  };

})(window);
