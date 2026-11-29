/* Media Hub — source picker and source form.
   The form is generated from each source module's `fields`, so adding a source
   type means adding a module, not touching this screen. */
(function (global) {
  'use strict';

  var MH = global.MH;
  var util = MH.util;

  function picker(view) {
    MH.ui.setTitle('Add a source');
    view.appendChild(MH.ui.head('Add a source', 'Pick what you want to connect.'));

    MH.data.kinds.forEach(function (kind) {
      var module = MH.sources[kind];
      if (!module) { return; }
      var row = util.el('div', 'list-item');
      var main = util.el('div', 'li-main');
      main.appendChild(util.el('div', 'li-title', module.label));
      if (module.notes) {
        main.appendChild(util.el('div', 'li-sub', util.truncate(module.notes, 110)));
      }
      row.appendChild(main);
      row.appendChild(util.el('div', 'li-right', 'Add'));
      row.onclick = function () { MH.app.go('source', { kind: kind }); };
      MH.ui.focusable(row);
      view.appendChild(row);
    });

    var back = util.el('div', 'chip-row');
    back.appendChild(MH.ui.button('Back', 'small', function () { MH.app.back(); }));
    view.appendChild(back);
  }

  function form(view, params) {
    var existing = params.id ? MH.data.source(params.id) : null;
    var source = existing || MH.data.newSource(params.kind);
    if (!source) {
      view.appendChild(MH.ui.head('Source missing'));
      return;
    }

    var module = MH.sources[source.kind] || {};
    MH.ui.setTitle(existing ? 'Edit source' : 'New ' + (module.label || source.kind));

    view.appendChild(MH.ui.head(
      existing ? (source.name || module.label) : 'New ' + (module.label || source.kind),
      module.notes || ''
    ));

    var refreshers = [];

    function textRow(label, key, options) {
      options = options || {};
      var row = util.el('div', 'list-item');
      var main = util.el('div', 'li-main');
      main.appendChild(util.el('div', 'li-title', label));
      var valueEl = util.el('div', 'li-sub', '');
      main.appendChild(valueEl);
      row.appendChild(main);
      row.appendChild(util.el('div', 'li-right', 'Enter'));

      function refresh() {
        var value = source.values[key] || '';
        if (!value) {
          valueEl.textContent = options.hint || 'not set';
          valueEl.style.color = 'var(--soft)';
        } else if (options.mask) {
          valueEl.textContent = new Array(value.length + 1).join('\u2022');
          valueEl.style.color = 'var(--text)';
        } else {
          valueEl.textContent = util.truncate(value, 64);
          valueEl.style.color = 'var(--text)';
        }
      }

      row.onclick = function () {
        MH.osk.open({
          title: label,
          value: source.values[key] || '',
          mask: !!options.mask,
          onDone: function (value) {
            var changed = (source.values[key] || '') !== value;
            source.values[key] = value;
            if (key === 'url' && changed) {
              source.values.detected = false;
              source.values.prefix = '';
            }
            refresh();
          }
        });
      };

      refreshers.push(refresh);
      refresh();
      MH.ui.focusable(row);
      view.appendChild(row);
    }

    function choiceRow(label, key, options) {
      var row = util.el('div', 'list-item');
      var main = util.el('div', 'li-main');
      main.appendChild(util.el('div', 'li-title', label));
      var valueEl = util.el('div', 'li-sub', '');
      main.appendChild(valueEl);
      row.appendChild(main);
      row.appendChild(util.el('div', 'li-right', 'Switch'));

      function refresh() {
        var value = source.values[key] || '';
        var label2 = options[0].label;
        for (var i = 0; i < options.length; i++) {
          if ((options[i].value || '') === value) { label2 = options[i].label; }
        }
        valueEl.textContent = label2;
      }

      row.onclick = function () {
        var value = source.values[key] || '';
        var index = 0;
        for (var i = 0; i < options.length; i++) {
          if ((options[i].value || '') === value) { index = i; }
        }
        source.values[key] = options[(index + 1) % options.length].value || '';
        refresh();
      };

      refresh();
      MH.ui.focusable(row);
      view.appendChild(row);
    }

    view.appendChild(MH.ui.subhead('Connection'));

    source.values.name = source.values.name || source.name || module.label || source.kind;
    textRow('Name', 'name', { hint: module.label || 'name shown in the lists' });

    (module.fields || []).forEach(function (field) {
      if (field.options) {
        choiceRow(field.label, field.key, field.options);
      } else {
        textRow(field.label, field.key, { hint: field.hint, mask: field.mask });
      }
    });

    var statusEl = util.el('div', 'empty');
    statusEl.style.padding = '18px 0 0 0';
    statusEl.style.fontSize = '18px';
    view.appendChild(statusEl);

    function setStatus(text, colour) {
      statusEl.textContent = text;
      statusEl.style.color = colour || 'var(--muted)';
    }

    var actions = util.el('div', 'chip-row');
    actions.style.marginTop = '20px';

    actions.appendChild(MH.ui.button('Save', 'primary', function () {
      source.name = (source.values.name || module.label || source.kind).trim() || module.label;
      source.values.name = source.name;
      if (existing) { MH.data.updateSource(source); }
      else { MH.data.addSource(source); }
      MH.ui.toast('Saved ' + source.name);
      MH.app.back();
    }));

    actions.appendChild(MH.ui.button('Test connection', 'small', function () {
      setStatus('Testing\u2026');
      if (!module.test) { setStatus('This source type has no test.', '#ff8585'); return; }
      module.test(source).then(function (result) {
        setStatus(result.detail || 'OK', 'var(--green)');
        MH.log('test ' + source.kind + ': ' + (result.detail || 'ok'));
      }).catch(function (err) {
        setStatus((err && err.message) || 'Test failed.', '#ff8585');
        MH.log('test ' + source.kind + ' failed: ' + ((err && err.message) || err));
      });
    }));

    if (source.kind === 'jellyfin' || source.kind === 'plex') {
      actions.appendChild(MH.ui.button('Sign out', 'small', function () {
        source.values.token = '';
        source.values.userId = '';
        source.values.detected = false;
        MH.data.updateSource(source);
        refreshers.forEach(function (refresh) { refresh(); });
        setStatus('Token cleared. Enter a password (or a new token) and test again.');
      }));
    }

    if (existing) {
      actions.appendChild(MH.ui.button('Delete', 'small danger', function () {
        MH.data.removeSource(existing.id);
        MH.ui.toast('Deleted ' + (existing.name || 'source'));
        MH.app.back();
      }));
    }

    view.appendChild(actions);

    var note = util.el('div', 'empty',
      'Credentials are stored in this TV\'s localStorage. That is the only persistent store a ' +
      'packaged webOS app has, and anything with shell access to the set can read it.');
    note.style.fontSize = '15px';
    view.appendChild(note);
  }

  MH.screens.source = function (view, params) {
    if (!params.id && !params.kind) { picker(view); return; }
    form(view, params);
  };

})(window);
