/* Media Hub — remote key map and spatial focus.
   Arrows 37-40, OK 13, Back 461, colour 403-406, channel 33/34,
   media 415 (play) / 19 (pause) / 412 / 417 / 413. */
(function (global) {
  'use strict';

  var MH = global.MH;

  /* ------------------------------------------------------------------ *
   * focus — geometry based, so any layout works without per-screen code
   * ------------------------------------------------------------------ */

  MH.focus = (function () {
    var current = null;
    var scope = null;
    var hooks = [];

    function candidates() {
      var root = scope || document;
      var nodes = root.querySelectorAll('.focusable');
      var list = [];
      for (var i = 0; i < nodes.length; i++) {
        var node = nodes[i];
        if (node.disabled) { continue; }
        var rect = node.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) { continue; }
        list.push(node);
      }
      return list;
    }

    function rectOf(node) {
      var r = node.getBoundingClientRect();
      return {
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
        cx: r.left + r.width / 2,
        cy: r.top + r.height / 2
      };
    }

    function reveal(node) {
      var parent = node.parentNode;
      while (parent && parent.nodeType === 1) {
        var style = getComputedStyle(parent);
        var ox = style.overflowX;
        var oy = style.overflowY;
        var scrollX = (ox === 'auto' || ox === 'scroll');
        var scrollY = (oy === 'auto' || oy === 'scroll');
        if (scrollX || scrollY) {
          var nr = node.getBoundingClientRect();
          var pr = parent.getBoundingClientRect();
          if (scrollX) {
            if (nr.left < pr.left + 6) {
              parent.scrollLeft -= (pr.left - nr.left) + 80;
            } else if (nr.right > pr.right - 6) {
              parent.scrollLeft += (nr.right - pr.right) + 80;
            }
          }
          if (scrollY) {
            if (nr.top < pr.top + 6) {
              parent.scrollTop -= (pr.top - nr.top) + 60;
            } else if (nr.bottom > pr.bottom - 6) {
              parent.scrollTop += (nr.bottom - pr.bottom) + 80;
            }
          }
        }
        parent = parent.parentNode;
      }
    }

    function set(node, quiet) {
      if (!node) { return; }
      if (current && current !== node) { current.classList.remove('focused'); }
      current = node;
      node.classList.add('focused');
      if (!quiet) { reveal(node); }
      for (var i = 0; i < hooks.length; i++) {
        try { hooks[i](node); } catch (e) { MH.log('focus hook failed: ' + e.message); }
      }
    }

    function move(dir) {
      var list = candidates();
      if (!list.length) { return; }

      if (!current || list.indexOf(current) === -1) {
        set(list[0]);
        return;
      }

      var from = rectOf(current);
      var best = null;
      var bestScore = Infinity;

      for (var i = 0; i < list.length; i++) {
        var node = list[i];
        if (node === current) { continue; }
        var to = rectOf(node);
        var dx = to.cx - from.cx;
        var dy = to.cy - from.cy;
        var primary;
        var secondary;
        var aligned;

        if (dir === 'right') {
          if (dx <= 6) { continue; }
          primary = dx; secondary = Math.abs(dy);
          aligned = Math.min(from.bottom, to.bottom) - Math.max(from.top, to.top);
        } else if (dir === 'left') {
          if (dx >= -6) { continue; }
          primary = -dx; secondary = Math.abs(dy);
          aligned = Math.min(from.bottom, to.bottom) - Math.max(from.top, to.top);
        } else if (dir === 'down') {
          if (dy <= 6) { continue; }
          primary = dy; secondary = Math.abs(dx);
          aligned = Math.min(from.right, to.right) - Math.max(from.left, to.left);
        } else if (dir === 'up') {
          if (dy >= -6) { continue; }
          primary = -dy; secondary = Math.abs(dx);
          aligned = Math.min(from.right, to.right) - Math.max(from.left, to.left);
        } else {
          return;
        }

        var score = primary + secondary * 2.2 - (aligned > 0 ? 400 : 0);
        if (score < bestScore) {
          bestScore = score;
          best = node;
        }
      }

      if (best) { set(best); }
    }

    return {
      get: function () { return current; },
      set: set,
      move: move,
      first: function () {
        var list = candidates();
        if (list.length) { set(list[0]); }
      },
      reset: function () { current = null; },
      scope: function (node) {
        scope = node || null;
        current = null;
        if (scope) {
          var list = candidates();
          if (list.length) { set(list[0], true); }
        }
      },
      clearScope: function () {
        scope = null;
        current = null;
      },
      refresh: function () {
        var list = candidates();
        if (current && list.indexOf(current) !== -1) { return; }
        if (list.length) { set(list[0], true); }
      },
      /* Called after every focus change: rails and paged lists use it to load
         more content just before the viewer reaches the end. */
      hook: function (fn) {
        hooks.push(fn);
        return function () {
          hooks = hooks.filter(function (item) { return item !== fn; });
        };
      }
    };
  })();

  /* ------------------------------------------------------------------ *
   * keys
   * ------------------------------------------------------------------ */

  MH.keys = (function () {
    var MAP = {
      37: 'left',
      38: 'up',
      39: 'right',
      40: 'down',
      13: 'ok',
      461: 'back',
      27: 'back',
      8: 'back',
      403: 'red',
      404: 'green',
      405: 'yellow',
      406: 'blue',
      33: 'chup',
      34: 'chdown',
      415: 'playpause',
      19: 'playpause',
      413: 'stop',
      412: 'rewind',
      417: 'forward'
    };

    var NAMES = {
      37: 'Left', 38: 'Up', 39: 'Right', 40: 'Down',
      13: 'OK', 461: 'Back', 27: 'Escape', 8: 'Backspace',
      403: 'Red', 404: 'Green', 405: 'Yellow', 406: 'Blue',
      33: 'Channel Up', 34: 'Channel Down',
      415: 'Play', 19: 'Pause', 413: 'Stop', 412: 'Rewind', 417: 'Fast Forward'
    };

    var history = [];
    var last = null;
    var listeners = [];

    function emit(event) {
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](event); } catch (e) { MH.log('key listener failed: ' + e.message); }
      }
    }

    function handle(event) {
      var action = event.action;

      if (action === 'back' && MH.osk && MH.osk.isOpen()) {
        MH.osk.close();
        return;
      }

      if (MH.player && MH.player.isFullscreen()) {
        MH.player.handleAction(action, event);
        return;
      }

      if (action === 'left' || action === 'right' || action === 'up' || action === 'down') {
        MH.focus.move(action);
        return;
      }

      if (action === 'ok') {
        var node = MH.focus.get();
        if (node && node.click) { node.click(); }
        return;
      }

      if (action === 'back') {
        MH.app.back();
        return;
      }

      if (MH.app) { MH.app.handleAction(action, event); }
    }

    function onKeyDown(e) {
      var code = e.keyCode || e.which || 0;
      var action = MAP[code] || null;

      var printable = e.key && e.key.length === 1;
      if (!action && printable && MH.osk && MH.osk.isOpen()) {
        MH.osk.insert(e.key);
        e.preventDefault();
        return;
      }

      if (!action) { return; }
      e.preventDefault();

      last = {
        code: code,
        key: e.key || '',
        action: action,
        name: NAMES[code] || action,
        time: Date.now()
      };
      history.unshift(last);
      if (history.length > 24) { history.pop(); }

      MH.log('key ' + code + ' ' + (e.key || '?') + ' -> ' + action);
      emit(last);
      handle(last);
    }

    document.addEventListener('keydown', onKeyDown, true);

    return {
      names: NAMES,
      last: function () { return last; },
      history: function () { return history.slice(0); },
      listen: function (fn) {
        listeners.push(fn);
        return function () {
          listeners = listeners.filter(function (item) { return item !== fn; });
        };
      }
    };
  })();

})(window);
