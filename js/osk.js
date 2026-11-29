/* Media Hub — on-screen keyboard.
   Assumes nothing about the platform's IME: every character is reachable with
   the D-pad. A hardware keyboard, if present, types straight into it. */
(function (global) {
  'use strict';

  var MH = global.MH;
  var util = MH.util;

  var LAYOUTS = {
    abc: ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm/.:-'],
    ABC: ['1234567890', 'QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM/.:-'],
    sym: ['!@#$%^&*()', '_=+[]{}\\|', ';:\'",<>?~`', '\u00e9\u00e8\u00fc\u00f6\u00e4\u00df\u00e7\u00f1\u20ac\u00a3']
  };

  var root = null;
  var panel = null;
  var valueEl = null;
  var titleEl = null;
  var value = '';
  var opts = null;
  var layout = 'abc';
  var returnFocus = null;

  function renderValue() {
    if (!valueEl) { return; }
    util.clear(valueEl);
    var shown = (opts && opts.mask) ? new Array(value.length + 1).join('\u2022') : value;
    valueEl.appendChild(util.el('span', '', shown.length ? shown : ' '));
    valueEl.appendChild(util.el('span', 'caret', '_'));
  }

  function cancel() {
    if (!opts) { return; }
    util.hide(root);
    MH.focus.scope(null);
    opts = null;
    value = '';
    if (returnFocus) { MH.focus.set(returnFocus, true); }
    returnFocus = null;
  }

  function done() {
    var text = value;
    var callback = opts && opts.onDone;
    util.hide(root);
    MH.focus.scope(null);
    opts = null;
    value = '';
    if (returnFocus && returnFocus.focus) { MH.focus.set(returnFocus, true); }
    returnFocus = null;
    if (callback) { callback(text); }
  }

  function insert(ch) {
    value += ch;
    renderValue();
    MH.focus.refresh();
  }

  function backspace() {
    value = value.slice(0, Math.max(0, value.length - 1));
    renderValue();
  }

  function applyLayout(name) {
    layout = name;
    buildGrid();
    MH.focus.refresh();
  }

  function keyButton(label, className, onClick, wide) {
    var node = util.el('div', 'osk-key focusable' + (wide ? ' wide' : '') + (className ? ' ' + className : ''), label);
    node.onclick = onClick;
    return node;
  }

  function buildGrid() {
    var grid = util.qs(panel, '.osk-grid');
    util.clear(grid);

    var rows = LAYOUTS[layout];
    for (var r = 0; r < rows.length; r++) {
      var rowEl = util.el('div', 'osk-row');
      var chars = rows[r].split('');
      for (var c = 0; c < chars.length; c++) {
        (function (ch) {
          rowEl.appendChild(keyButton(ch, '', function () { insert(ch); }));
        })(chars[c]);
      }
      grid.appendChild(rowEl);
    }

    var actions = util.el('div', 'osk-row');
    actions.appendChild(keyButton('Space', 'wide', function () { insert(' '); }));
    actions.appendChild(keyButton('\u232b Delete', 'wide', backspace));
    actions.appendChild(keyButton(layout === 'abc' ? 'ABC' : 'abc', '', function () {
      applyLayout(layout === 'abc' ? 'ABC' : 'abc');
    }));
    actions.appendChild(keyButton('123#', '', function () {
      applyLayout(layout === 'sym' ? 'abc' : 'sym');
    }));
    actions.appendChild(keyButton('Clear', '', function () {
      value = '';
      renderValue();
    }));
    actions.appendChild(keyButton('Done', 'accent wide', done));
    grid.appendChild(actions);
  }

  function open(options) {
    if (!root) { root = util.qs(document, '#osk'); }
    opts = Object.assign({ title: 'Enter text', value: '', mask: false, onDone: null }, options || {});
    returnFocus = MH.focus.get();
    value = String(opts.value || '');
    layout = 'abc';

    util.clear(root);
    panel = util.el('div', 'osk-panel');
    titleEl = util.el('div', 'osk-title', opts.title);
    valueEl = util.el('div', 'osk-value');
    var grid = util.el('div', 'osk-grid');

    panel.appendChild(titleEl);
    panel.appendChild(valueEl);
    panel.appendChild(grid);
    root.appendChild(panel);

    renderValue();
    buildGrid();
    util.show(root);
    MH.focus.scope(root);
  }

  MH.osk = {
    open: open,
    close: cancel,
    isOpen: function () { return !!opts; },
    insert: insert,
    backspace: backspace,
    value: function () { return value; }
  };

})(window);
