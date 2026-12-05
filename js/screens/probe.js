/* Media Hub — probe: what the remote sends and what this TV decodes.
   This is the first screen for a reason. Every other feature assumes a key map
   and a decoder profile; both are guesses until a real set reports them. */
(function (global) {
  'use strict';

  var MH = global.MH;
  var util = MH.util;

  var MIME_CHECKS = [
    { label: 'HLS (m3u8)', mime: 'application/vnd.apple.mpegurl' },
    { label: 'MPEG-TS', mime: 'video/mp2t' },
    { label: 'MP4 / H.264 + AAC', mime: 'video/mp4; codecs="avc1.42E01E,mp4a.40.2"' },
    { label: 'MP4 / HEVC', mime: 'video/mp4; codecs="hvc1.1.6.L93.B0"' },
    { label: 'MP4 / HEVC (hev1 tag)', mime: 'video/mp4; codecs="hev1.1.6.L93.B0"' },
    { label: 'Dolby Vision (dvh1)', mime: 'video/mp4; codecs="dvh1.05.06"' },
    { label: 'Dolby Vision (dvhe)', mime: 'video/mp4; codecs="dvhe.05.06"' },
    { label: 'WebM / VP9', mime: 'video/webm; codecs="vp9"' },
    { label: 'AV1', mime: 'video/mp4; codecs="av01.0.08M.08"' },
    { label: 'DASH (mpd)', mime: 'application/dash+xml' },
    { label: 'AC-3 audio in MP4', mime: 'audio/mp4; codecs="ac-3"' },
    { label: 'E-AC-3 audio in MP4', mime: 'audio/mp4; codecs="ec-3"' }
  ];

  function video() {
    return document.createElement('video');
  }

  function canPlay(mime) {
    var el = video();
    try {
      var answer = el.canPlayType(mime);
      return answer ? answer : 'no';
    } catch (e) {
      return 'error';
    }
  }

  function mse(mime) {
    try {
      if (!global.MediaSource || !global.MediaSource.isTypeSupported) { return 'no MSE'; }
      return global.MediaSource.isTypeSupported(mime) ? 'yes' : 'no';
    } catch (e) {
      return 'error';
    }
  }

  function grade(answer) {
    if (answer === 'probably' || answer === 'yes') { return 'good'; }
    if (answer === 'maybe') { return 'warn'; }
    return 'bad';
  }

  function css(label, property, value) {
    var supported = !!(global.CSS && global.CSS.supports && global.CSS.supports(property, value));
    return { label: label, value: supported ? 'yes' : 'no', cls: supported ? 'good' : 'bad' };
  }

  function feature(label, test) {
    var ok = false;
    try { ok = !!test(); } catch (e) { ok = false; }
    return { label: label, value: ok ? 'yes' : 'no', cls: ok ? 'good' : 'bad' };
  }

  function renderEngine(panel) {
    util.clear(panel);

    var ua = navigator.userAgent || '';
    var chrome = /Chrome\/([\d.]+)/.exec(ua);
    var webos = global.webOS || null;

    var storageOk = MH.store.available();
    var cookiesOk = false;
    try {
      document.cookie = 'mhprobe=1; path=/';
      cookiesOk = document.cookie.indexOf('mhprobe=1') !== -1;
    } catch (e) {
      cookiesOk = false;
    }

    panel.appendChild(util.el('h3', '', 'Engine'));
    panel.appendChild(MH.ui.kv('User agent', ua));
    panel.appendChild(MH.ui.kv('Chromium', chrome ? chrome[1] : 'unknown'));
    panel.appendChild(MH.ui.kv('webOS bridge', webos ? 'present' : 'absent'));
    panel.appendChild(MH.ui.kv('platformBack()', webos && webos.platformBack ? 'available' : 'not available'));
    panel.appendChild(MH.ui.kv('Screen', global.innerWidth + '\u00d7' + global.innerHeight +
      ' at dpr ' + (global.devicePixelRatio || 1)));
    panel.appendChild(MH.ui.kv('localStorage', storageOk ? 'working' : 'blocked, ephemeral only'));
    panel.appendChild(MH.ui.kv('Cookies', cookiesOk ? 'working' : 'blocked (expected from file://)'));

    var flags = util.el('div', 'row');
    flags.style.flexWrap = 'wrap';
    flags.style.marginTop = '12px';

    var jsChecks = [
      feature('Promise', function () { return global.Promise; }),
      feature('fetch', function () { return global.fetch; }),
      feature('AbortController', function () { return global.AbortController; }),
      feature('Object.values', function () { return global.Object && global.Object['values']; }),
      feature('padStart', function () { return 'x'.padStart; }),
      feature('Promise.finally', function () { return Promise.prototype.finally; }),
      feature('MediaSource', function () { return global.MediaSource; }),
      feature('TextDecoder', function () { return global.TextDecoder; }),
      css('grid', 'display', 'grid'),
      css('flex gap', 'gap', '10px'),
      css('var()', 'color', 'var(--x)'),
      css('sticky', 'position', 'sticky'),
      css('backdrop-filter', 'backdrop-filter', 'blur(2px)')
    ];

    jsChecks.forEach(function (check) {
      flags.appendChild(MH.ui.pill(check.label + ': ' + check.value, check.cls));
    });
    panel.appendChild(flags);
  }

  function renderDecode(panel) {
    util.clear(panel);
    panel.appendChild(util.el('h3', '', 'Decode support (this set)'));

    MIME_CHECKS.forEach(function (check) {
      var direct = canPlay(check.mime);
      var throughMse = mse(check.mime);
      var row = util.el('div', 'kv');
      var key = util.el('span', 'k', check.label);
      var value = util.el('span', 'v');
      var tag = util.el('span', 'pill ' + grade(direct), 'video: ' + direct);
      var tag2 = util.el('span', 'pill ' + grade(throughMse), 'MSE: ' + throughMse);
      value.appendChild(tag);
      value.appendChild(tag2);
      row.appendChild(key);
      row.appendChild(value);
      panel.appendChild(row);
    });

    var note = util.el('div', 'empty',
      '"maybe" means the platform player will try. Dolby Vision and DRM cannot be ' +
      'assumed from a profile: only an actual stream proves them.');
    note.style.fontSize = '16px';
    note.style.paddingTop = '14px';
    panel.appendChild(note);
  }

  MH.screens.probe = function (view) {
    MH.ui.setTitle('Probe');
    MH.ui.status('Press every key on the remote');

    /* Without this head the panels started at the very top, under the floating
       navigation, which hid the engine title. Every other screen opens with one. */
    view.appendChild(MH.ui.head('Probe',
      'Press every key on the remote. This is what this set sends and what it decodes.'));

    var top = util.el('div', 'probe-top');

    var pad = util.el('div', 'keypad-display');
    pad.style.display = 'flex';
    var codeEl = util.el('div', 'keypad-code', '\u2014');
    var nameEl = util.el('div', 'keypad-name', 'press a key');
    var rawEl = util.el('div', 'keypad-raw', 'keyCode, key name, mapped action');
    pad.appendChild(codeEl);
    pad.appendChild(nameEl);
    pad.appendChild(rawEl);
    top.appendChild(pad);

    var engine = util.el('div', 'panel');
    top.appendChild(engine);
    view.appendChild(top);

    var columns = util.el('div', 'columns');

    var keysPanel = util.el('div', 'panel col-half');
    keysPanel.appendChild(util.el('h3', '', 'Keys seen'));
    var keyList = util.el('div');
    keysPanel.appendChild(keyList);
    columns.appendChild(keysPanel);

    var decodePanel = util.el('div', 'panel col-half');
    columns.appendChild(decodePanel);

    view.appendChild(columns);

    var actions = util.el('div', 'row');
    actions.style.marginTop = '24px';
    actions.appendChild(MH.ui.button('Re-run checks', '', function () {
      renderEngine(engine);
      renderDecode(decodePanel);
      MH.ui.toast('Checks re-run');
    }));
    actions.appendChild(MH.ui.button('Test a stream URL', 'primary', function () {
      MH.osk.open({
        title: 'Stream URL (HLS .m3u8 or DASH .mpd)',
        value: '',
        onDone: function (url) {
          if (!url) { return; }
          testPlay(url);
        }
      });
    }));
    actions.appendChild(MH.ui.button('Clear key history', '', function () {
      keyHistory.length = 0;
      renderHistory();
    }));
    view.appendChild(actions);

    var logPanel = util.el('div', 'panel');
    logPanel.style.marginTop = '12px';
    logPanel.appendChild(util.el('h3', '', 'Log (also on ares-inspect)'));
    var logBody = util.el('div');
    logBody.style.fontSize = '15px';
    logBody.style.lineHeight = '1.55';
    logBody.style.color = '#7e8ea0';
    logPanel.appendChild(logBody);
    view.appendChild(logPanel);

    var keyHistory = [];

    function renderHistory() {
      util.clear(keyList);
      if (!keyHistory.length) {
        keyList.appendChild(util.el('div', 'empty', 'Nothing yet.'));
      }
      for (var i = 0; i < keyHistory.length; i++) {
        var entry = keyHistory[i];
        var row = util.el('div', 'kv');
        row.appendChild(util.el('span', 'k', String(entry.code)));
        row.appendChild(util.el('span', 'v', entry.name + ' \u2192 ' + entry.action +
          (entry.key ? '  (key "' + entry.key + '")' : '')));
        keyList.appendChild(row);
      }
    }

    function renderLog() {
      var lines = MH.logLines().slice(-14);
      logBody.textContent = lines.length ? lines.join('\n') : 'Empty.';
      logBody.style.whiteSpace = 'pre-wrap';
    }

    function testPlay(url) {
      var clean = url.split('?')[0].toLowerCase();
      var mime = /\.m3u8$/.test(clean) ? 'application/vnd.apple.mpegurl'
        : (/\.mpd$/.test(clean) ? 'application/dash+xml' : '');
      MH.player.open({
        url: url,
        mime: mime,
        title: 'Probe: ' + url,
        live: /\.m3u8$/.test(clean),
        onStop: function () { renderLog(); }
      });
    }

    var unsubscribe = MH.keys.listen(function (event) {
      codeEl.textContent = String(event.code);
      nameEl.textContent = event.name;
      rawEl.textContent = 'key "' + (event.key || '(none)') + '" \u00b7 action ' + (event.action || 'unmapped');
      keyHistory.unshift({ code: event.code, name: event.name, action: event.action || 'unmapped', key: event.key });
      if (keyHistory.length > 12) { keyHistory.pop(); }
      renderHistory();
      renderLog();
    });

    renderEngine(engine);
    renderDecode(decodePanel);
    renderHistory();
    renderLog();

    return function () {
      unsubscribe();
    };
  };

})(window);
