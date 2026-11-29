/* Media Hub — browse a source: libraries, folders, episodes.
   Cards in a wrapping grid, rendered in pages: a category with four thousand
   channels or a series with sixty episodes only builds what is near the viewer. */
(function (global) {
  'use strict';

  var MH = global.MH;
  var util = MH.util;

  var PAGE = 48;

  MH.screens.browse = function (view, params) {
    var source = MH.data.source(params.sourceId);
    var module = source ? MH.sources[source.kind] : null;

    if (!source || !module) {
      MH.ui.setTitle('Browse');
      view.appendChild(MH.ui.head('Source missing'));
      view.appendChild(MH.ui.error('That source no longer exists.',
        'It may have been deleted. Go back and pick another source in Settings.'));
      return;
    }

    function mapId(node) {
      if (!node) { return null; }
      if (module.open) {
        var mapped = module.open(source, node);
        if (mapped) { return mapped; }
      }
      return node.id;
    }

    var stack = [{
      id: params.node ? mapId(params.node) : null,
      title: params.node ? params.node.title : (source.name || module.label)
    }];

    var mode = 'list';
    var term = '';
    var generation = 0;
    var current = [];
    var rendered = 0;
    var gridEl = null;

    MH.ui.setTitle(source.name || module.label);

    var head = MH.ui.head(source.name || module.label, module.label || source.kind);
    view.appendChild(head);

    var actions = util.el('div', 'chip-row');
    actions.appendChild(chipButton('Search', startSearch));
    actions.appendChild(chipButton('Back', goBack));
    view.appendChild(actions);

    var body = util.el('div');
    view.appendChild(body);

    MH.app.setBack(function () {
      if (mode === 'search') { mode = 'list'; render(); return true; }
      if (stack.length > 1) { stack.pop(); render(); return true; }
      return false;
    });

    var unhook = MH.focus.hook(function (node) {
      if (!gridEl || !node || node.parentNode !== gridEl) { return; }
      if (rendered >= current.length) { return; }
      var siblings = gridEl.children;
      for (var i = siblings.length - 12; i < siblings.length; i++) {
        if (siblings[i] === node) { renderPage(); return; }
      }
    });

    function chipButton(label, handler) {
      var node = util.el('div', 'chip-btn focusable', label);
      node.onclick = handler;
      return node;
    }

    function updateCrumb() {
      var sub = util.qs(head, 'p');
      if (!sub) { return; }
      if (mode === 'search') {
        sub.textContent = 'Search: ' + term;
        return;
      }
      sub.textContent = stack.map(function (node) { return node.title; }).join('  \u203a  ');
    }

    function goBack() {
      if (mode === 'search') { mode = 'list'; render(); return; }
      if (stack.length > 1) { stack.pop(); render(); return; }
      MH.app.back();
    }

    function startSearch() {
      MH.osk.open({
        title: 'Search ' + (source.name || module.label),
        value: term,
        onDone: function (value) {
          if (!value) { return; }
          term = value;
          mode = 'search';
          render();
        }
      });
    }

    function render() {
      var token = ++generation;
      updateCrumb();
      util.clear(body);
      current = [];
      rendered = 0;
      body.appendChild(MH.ui.spinner('Loading\u2026'));

      var promise;
      if (mode === 'search') {
        promise = module.search ? module.search(source, term) : Promise.resolve([]);
      } else if (stack.length === 1) {
        promise = module.roots(source);
      } else {
        promise = module.children(source, stack[stack.length - 1].id);
      }

      promise.then(function (items) {
        if (token !== generation) { return; }
        current = items || [];
        util.clear(body);
        if (!current.length) {
          body.appendChild(MH.ui.error(mode === 'search'
            ? 'Nothing matched in this source.'
            : 'This folder is empty.'));
          return;
        }
        gridEl = util.el('div', 'grid');
        body.appendChild(gridEl);
        renderPage();
      }).catch(function (err) {
        if (token !== generation) { return; }
        util.clear(body);
        body.appendChild(MH.ui.error('Could not load this list.',
          (err && err.message) || String(err)));
      });
    }

    function renderPage() {
      if (!gridEl) { return; }
      var end = Math.min(current.length, rendered + PAGE);
      var fragment = document.createDocumentFragment();
      for (var i = rendered; i < end; i++) {
        fragment.appendChild(cardFor(current[i], i));
      }
      gridEl.appendChild(fragment);
      rendered = end;
      MH.focus.refresh();
    }

    function cardFor(item, index) {
      return MH.ui.card({
        title: item.title,
        meta: item.subtitle || '',
        image: item.image,
        watched: item.id ? MH.data.isWatched(source.id, item.id) : false,
        progress: item.id ? MH.data.progressValue(source.id, item.id) : 0,
        channel: item.type === 'live',
        onClick: function () { activate(item, index); }
      });
    }

    function activate(item, index) {
      if (item.type === 'folder') {
        stack.push({ id: mapId(item), title: item.title });
        mode = 'list';
        render();
        return;
      }
      playAt(index);
    }

    function playAt(index) {
      if (index < 0 || index >= current.length) { return; }
      var item = current[index];
      if (!item || item.type === 'folder') { return; }
      MH.app.play(source, item, {
        onNext: function () { playAt(index + 1); },
        onPrev: function () { playAt(index - 1); }
      });
    }

    render();

    return function () {
      generation++;
      unhook();
    };
  };

})(window);
