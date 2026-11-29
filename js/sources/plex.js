/* Media Hub — Plex source.
   Plex answers XML; the token goes in the query string. Sections, shows and
   seasons are folders; movies and episodes play through their Part key, with
   the universal transcoder as the fallback for anything the TV will not decode
   directly. */
(function (global) {
  'use strict';

  var MH = global.MH;
  var util = MH.util;

  MH.sources = MH.sources || {};

  var DEFAULTS = { url: '', token: '', serverName: '' };

  function values(source) { return MH.data.values(source, DEFAULTS); }
  function base(source) { return util.trimSlash(values(source).url); }

  function fail(message) {
    return Promise.reject({ name: 'SourceError', message: message });
  }

  function query(source) {
    return 'X-Plex-Token=' + encodeURIComponent(values(source).token || '') +
      '&X-Plex-Product=Media%20Hub&X-Plex-Version=' + encodeURIComponent(MH.version) +
      '&X-Plex-Client-Identifier=' + encodeURIComponent(MH.data.deviceId());
  }

  function api(source, path) {
    return util.addQuery(base(source) + path, query(source));
  }

  function get(source, path) {
    if (!values(source).url) { return fail('No server address is set for this source.'); }
    return MH.net.getXml(api(source, path));
  }

  function container(doc) {
    return doc ? doc.documentElement : null;
  }

  function childrenNamed(node, name) {
    var out = [];
    if (!node) { return out; }
    for (var i = 0; i < node.childNodes.length; i++) {
      var child = node.childNodes[i];
      if (child.nodeType === 1 && child.nodeName === name) { out.push(child); }
    }
    return out;
  }

  function thumb(source, path) {
    if (!path) { return ''; }
    return util.addQuery(base(source) + path, query(source));
  }

  function subtitleOf(node) {
    var type = util.attr(node, 'type');
    var year = util.attr(node, 'year');
    var parent = util.attr(node, 'parentTitle');
    var index = util.attr(node, 'index');
    if (type === 'episode' && parent) {
      return parent + (index ? ' \u00b7 E' + index : '');
    }
    if (year) { return year; }
    var count = util.attr(node, 'leafCount');
    if (count) { return count + ' items'; }
    return type;
  }

  function kindOf(type) {
    if (type === 'movie' || type === 'episode' || type === 'clip') { return 'video'; }
    return 'folder';
  }

  /* Node ids carry their kind so children() knows which endpoint to call. */
  function idFor(prefix, key) { return prefix + ':' + key; }

  function nodeFor(source, el) {
    var type = util.attr(el, 'type');
    var key = util.attr(el, 'ratingKey') || util.attr(el, 'key');
    var prefix;

    if (type === 'show') { prefix = 'show'; }
    else if (type === 'season') { prefix = 'season'; }
    else if (type === 'movie' || type === 'episode' || type === 'clip') { prefix = 'video'; }
    else { prefix = 'dir'; }

    return {
      id: idFor(prefix, key),
      title: util.attr(el, 'title') || 'Untitled',
      subtitle: subtitleOf(el),
      type: kindOf(type),
      image: thumb(source, util.attr(el, 'thumb') || util.attr(el, 'parentThumb') || util.attr(el, 'grandparentThumb')),
      raw: { ratingKey: key, type: type, title: util.attr(el, 'title') }
    };
  }

  function entries(doc) {
    var root = container(doc);
    var list = childrenNamed(root, 'Video').concat(childrenNamed(root, 'Directory'));
    return list.map(function (el) { return el; });
  }

  MH.sources.plex = {
    kind: 'plex',
    label: 'Plex',

    fields: [
      { key: 'url', label: 'Server address', hint: 'http://192.168.1.10:32400' },
      { key: 'token', label: 'X-Plex-Token', mask: true }
    ],

    notes: 'Find the token in Plex: open any item, Get Info, View XML, and copy ' +
      'X-Plex-Token from the URL. Direct play first; the server transcode (HLS) is the fallback.',

    test: function (source) {
      return get(source, '/library/sections').then(function (doc) {
        var root = container(doc);
        var name = util.attr(root, 'friendlyName') || 'Plex';
        var version = util.attr(root, 'version');
        var sections = childrenNamed(root, 'Directory').length;
        return {
          ok: true,
          detail: name + (version ? ' ' + version : '') + ' \u00b7 ' + sections + ' libraries'
        };
      });
    },

    roots: function (source) {
      return get(source, '/library/sections').then(function (doc) {
        var root = container(doc);
        return childrenNamed(root, 'Directory').filter(function (el) {
          var type = util.attr(el, 'type');
          return type === 'movie' || type === 'show';
        }).map(function (el) {
          return {
            id: idFor('section', util.attr(el, 'key')) + ':' + util.attr(el, 'type'),
            title: util.attr(el, 'title') || 'Library',
            subtitle: util.attr(el, 'type'),
            type: 'folder',
            image: '',
            raw: { key: util.attr(el, 'key'), type: util.attr(el, 'type') }
          };
        });
      });
    },

    children: function (source, nodeId) {
      var parts = String(nodeId).split(':');
      var kind = parts[0];
      var key = parts[1];

      if (kind === 'section') {
        return get(source, '/library/sections/' + encodeURIComponent(key) + '/all').then(function (doc) {
          return entries(doc).map(function (el) { return nodeFor(source, el); });
        });
      }
      if (kind === 'show' || kind === 'season') {
        return get(source, '/library/metadata/' + encodeURIComponent(key) + '/children').then(function (doc) {
          return entries(doc).map(function (el) { return nodeFor(source, el); });
        });
      }
      return fail('This Plex item has no children.');
    },

    search: function (source, term) {
      return get(source, '/search?query=' + encodeURIComponent(term)).then(function (doc) {
        return entries(doc).map(function (el) { return nodeFor(source, el); });
      });
    },

    play: function (source, item) {
      var key = item.raw && item.raw.ratingKey ? item.raw.ratingKey : String(item.id).split(':')[1];
      if (!key) { return fail('This Plex item has no rating key.'); }

      return get(source, '/library/metadata/' + encodeURIComponent(key)).then(function (doc) {
        var part = util.tag(doc, 'Part');
        var partKey = util.attr(part, 'key');
        if (!partKey) {
          throw {
            name: 'SourceError',
            message: 'Plex reported no playable part for this item. It may be a placeholder or unavailable.'
          };
        }
        var direct = util.addQuery(base(source) + partKey, query(source));
        var transcode = util.addQuery(
          base(source) + '/video/:/transcode/universal/start.m3u8',
          query(source) +
          '&path=' + encodeURIComponent('/library/metadata/' + key) +
          '&mediaIndex=0&partIndex=0&protocol=hls&directPlay=0&directStream=0' +
          '&fastSeek=1&copyts=1&X-Plex-Client-Profile-Name=Plex+for+Web'
        );
        return {
          url: direct,
          mime: '',
          fallbackUrl: transcode,
          fallbackMime: 'application/vnd.apple.mpegurl'
        };
      });
    }
  };

})(window);
