/* Media Hub — Stremio-compatible add-on catalogs.
   Only direct HTTP streams are used: an add-on that answers with an infoHash
   (torrent) is reported as unsupported rather than silently ignored, because
   this client has no torrent engine and never will.
   The app ships no catalogs; the user adds the address of an add-on they run or
   are entitled to use. */
(function (global) {
  'use strict';

  var MH = global.MH;
  var util = MH.util;

  MH.sources = MH.sources || {};

  var DEFAULTS = { url: '' };
  var cache = {};

  function values(source) { return MH.data.values(source, DEFAULTS); }
  function base(source) { return util.trimSlash(values(source).url); }

  function fail(message) {
    return Promise.reject({ name: 'SourceError', message: message });
  }

  function get(source, path) {
    if (!base(source)) { return fail('No add-on address is set for this source.'); }
    return MH.net.getJson(base(source) + path, { timeout: 25000 });
  }

  function manifest(source) {
    var hit = cache[source.id];
    if (hit) { return Promise.resolve(hit); }
    return get(source, '/manifest.json').then(function (data) {
      if (!data || !data.id) {
        throw { name: 'SourceError', message: 'That address did not return an add-on manifest.' };
      }
      cache[source.id] = data;
      return data;
    });
  }

  function catalogs(source) {
    return manifest(source).then(function (data) {
      return (data.catalogs || []).filter(function (catalog) {
        return catalog && catalog.type && catalog.id;
      });
    });
  }

  function metaNode(source, meta, type) {
    return {
      id: 'meta:' + type + ':' + meta.id,
      title: meta.name || meta.id,
      subtitle: meta.releaseInfo || '',
      type: 'video',
      image: meta.poster || meta.background || '',
      raw: { kind: 'meta', type: meta.type || type, id: meta.id, name: meta.name || '' }
    };
  }

  function catalogPath(catalog, extra) {
    var path = '/catalog/' + catalog.type + '/' + encodeURIComponent(catalog.id);
    if (extra) { path += '/' + encodeURIComponent(extra); }
    return path + '.json';
  }

  MH.sources.addon = {
    kind: 'addon',
    label: 'Add-on catalog',

    fields: [
      { key: 'url', label: 'Add-on address', hint: 'https://your-addon.example.com' }
    ],

    notes: 'Stremio-compatible add-ons only. Catalogs become browsable rows; a stream ' +
      'must be a direct HTTP(S) URL. Torrent and debrid hashes are refused, not played.',

    test: function (source) {
      return manifest(source).then(function (data) {
        var count = (data.catalogs || []).length;
        return {
          ok: true,
          detail: (data.name || data.id) + (data.version ? ' ' + data.version : '') +
            ' \u00b7 ' + count + ' catalogs'
        };
      });
    },

    roots: function (source) {
      return catalogs(source).then(function (list) {
        return list.map(function (catalog, index) {
          return {
            id: 'cat:' + index,
            title: catalog.name || catalog.id,
            subtitle: catalog.type,
            type: 'folder',
            image: '',
            raw: { catalog: catalog }
          };
        });
      });
    },

    children: function (source, nodeId) {
      if (String(nodeId).indexOf('cat:') !== 0) {
        return fail('Unknown add-on node: ' + nodeId);
      }
      var index = parseInt(String(nodeId).slice(4), 10);
      return catalogs(source).then(function (list) {
        var catalog = list[index];
        if (!catalog) { return fail('That catalog is no longer in the add-on manifest.'); }
        return get(source, catalogPath(catalog)).then(function (data) {
          var metas = (data && data.metas) || [];
          return metas.map(function (meta) { return metaNode(source, meta, catalog.type); });
        });
      });
    },

    search: function (source, term) {
      return catalogs(source).then(function (list) {
        var searchable = list.filter(function (catalog) {
          var extra = catalog.extra || [];
          for (var i = 0; i < extra.length; i++) {
            if (extra[i] && extra[i].name === 'search') { return true; }
          }
          return false;
        }).slice(0, 3);
        if (!searchable.length) { return []; }

        return Promise.all(searchable.map(function (catalog) {
          return get(source, catalogPath(catalog, 'search=' + term)).then(function (data) {
            var metas = (data && data.metas) || [];
            return metas.map(function (meta) { return metaNode(source, meta, catalog.type); });
          }).catch(function () { return []; });
        })).then(function (groups) {
          var flat = [];
          groups.forEach(function (group) { flat = flat.concat(group); });
          return flat;
        });
      });
    },

    play: function (source, item) {
      var raw = item.raw || {};
      if (raw.kind !== 'meta') { return fail('This add-on item has nothing to stream.'); }

      return get(source, '/stream/' + raw.type + '/' + encodeURIComponent(raw.id) + '.json').then(function (data) {
        var streams = (data && data.streams) || [];
        var usable = streams.filter(function (stream) { return stream && stream.url; });
        if (!usable.length) {
          var hasTorrent = streams.some(function (stream) { return stream && stream.infoHash; });
          throw {
            name: 'SourceError',
            message: hasTorrent
              ? 'This add-on offered only torrent hashes. This client plays direct HTTP streams ' +
                'only; there is no torrent engine here.'
              : 'This add-on returned no playable stream for that title.'
          };
        }

        /* Prefer HLS, then DASH, then whatever came first. */
        var pick = usable[0];
        for (var i = 0; i < usable.length; i++) {
          if (/\.m3u8(\?|$)/i.test(usable[i].url)) { pick = usable[i]; break; }
        }
        var mime = /\.m3u8(\?|$)/i.test(pick.url) ? 'application/vnd.apple.mpegurl'
          : (/\.mpd(\?|$)/i.test(pick.url) ? 'application/dash+xml' : '');

        return {
          url: pick.url,
          mime: mime,
          fallbackUrl: '',
          fallbackMime: '',
          title: pick.title || item.title
        };
      });
    }
  };

})(window);
