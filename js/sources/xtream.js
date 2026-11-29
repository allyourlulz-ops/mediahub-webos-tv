/* Media Hub — Xtream Codes source.
   Live, VOD and series by category. Stream URLs are built from the panel's own
   host and the account's credentials, which is the only shape these panels
   document. EPG comes from xmltv.php when the panel offers it. */
(function (global) {
  'use strict';

  var MH = global.MH;
  var util = MH.util;

  MH.sources = MH.sources || {};

  var DEFAULTS = { url: '', username: '', password: '' };

  function values(source) { return MH.data.values(source, DEFAULTS); }
  function base(source) { return util.trimSlash(values(source).url); }

  function fail(message) {
    return Promise.reject({ name: 'SourceError', message: message });
  }

  function api(source, extra) {
    var v = values(source);
    return base(source) + '/player_api.php?username=' + encodeURIComponent(v.username) +
      '&password=' + encodeURIComponent(v.password) + (extra ? '&' + extra : '');
  }

  function check(source) {
    if (!values(source).url) { return fail('No panel address is set for this source.'); }
    if (!values(source).username) { return fail('No username is set for this source.'); }
    return Promise.resolve();
  }

  function info(source) {
    return check(source).then(function () {
      return MH.net.getJson(api(source));
    }).then(function (data) {
      var user = (data && data.user_info) || {};
      if (String(user.auth) === '0') {
        throw { name: 'SourceError', message: 'The panel rejected these credentials.' };
      }
      if (String(user.status || '').toLowerCase() === 'expired') {
        throw { name: 'SourceError', message: 'This panel account is expired on the provider side.' };
      }
      return { user: user, server: (data && data.server_info) || {} };
    });
  }

  function liveUrl(source, streamId, ext) {
    var v = values(source);
    return base(source) + '/live/' + encodeURIComponent(v.username) + '/' +
      encodeURIComponent(v.password) + '/' + streamId + '.' + (ext || 'm3u8');
  }

  function vodUrl(source, streamId, container) {
    var v = values(source);
    return base(source) + '/movie/' + encodeURIComponent(v.username) + '/' +
      encodeURIComponent(v.password) + '/' + streamId + '.' + (container || 'mp4');
  }

  function seriesUrl(source, episodeId, container) {
    var v = values(source);
    return base(source) + '/series/' + encodeURIComponent(v.username) + '/' +
      encodeURIComponent(v.password) + '/' + episodeId + '.' + (container || 'mp4');
  }

  function list(url) {
    return MH.net.getJson(url).then(function (data) {
      return Array.isArray(data) ? data : [];
    });
  }

  function categoryNode(prefix, item) {
    return {
      id: prefix + ':' + String(item.category_id),
      title: item.category_name || 'Category',
      subtitle: '',
      type: 'folder',
      image: '',
      raw: { categoryId: String(item.category_id) }
    };
  }

  function liveNode(source, item) {
    return {
      id: 'live:' + String(item.stream_id),
      title: item.name || 'Channel',
      subtitle: item.num ? 'Channel ' + item.num : '',
      type: 'live',
      image: item.stream_icon || '',
      raw: {
        streamId: String(item.stream_id),
        epgId: item.epg_channel_id || '',
        name: item.name || ''
      }
    };
  }

  function vodNode(source, item) {
    return {
      id: 'vod:' + String(item.stream_id),
      title: item.name || 'Movie',
      subtitle: item.rating ? String(item.rating) : '',
      type: 'video',
      image: item.stream_icon || '',
      raw: {
        kind: 'vod',
        streamId: String(item.stream_id),
        container: item.container_extension || 'mp4'
      }
    };
  }

  function seriesNode(source, item) {
    return {
      id: 'series:' + String(item.series_id),
      title: item.name || 'Series',
      subtitle: item.rating ? String(item.rating) : '',
      type: 'folder',
      image: item.cover || '',
      raw: { kind: 'series', seriesId: String(item.series_id) }
    };
  }

  /* Episodes come back keyed by season number, each with an episodes array. */
  function episodeNodes(source, seriesId, data) {
    var out = [];
    var episodes = (data && data.episodes) || {};
    Object.keys(episodes).forEach(function (season) {
      var list = episodes[season] || [];
      list.forEach(function (ep) {
        var container = '';
        var info = ep.info || {};
        if (info.container_extension) { container = info.container_extension; }
        out.push({
          id: 'episode:' + String(ep.id),
          title: (ep.title || 'Episode ' + (ep.episode_num || '')),
          subtitle: 'S' + (ep.season || season) + ' \u00b7 E' + (ep.episode_num || '?'),
          type: 'video',
          image: ep.info && ep.info.movie_image ? ep.info.movie_image : '',
          raw: {
            kind: 'episode',
            episodeId: String(ep.id),
            container: container || 'mp4',
            seriesId: String(seriesId)
          }
        });
      });
    });
    return out;
  }

  MH.sources.xtream = {
    kind: 'xtream',
    label: 'Xtream Codes',

    fields: [
      { key: 'url', label: 'Panel address', hint: 'http://panel.example.com:8080' },
      { key: 'username', label: 'Username' },
      { key: 'password', label: 'Password', mask: true }
    ],

    notes: 'Many panels send no Access-Control-Allow-Origin header. If this source ' +
      'fails with a network error, set a relay address in Settings and it will be retried through it.',

    epgUrl: function (source) {
      var v = values(source);
      return base(source) + '/xmltv.php?username=' + encodeURIComponent(v.username) +
        '&password=' + encodeURIComponent(v.password);
    },

    test: function (source) {
      return info(source).then(function (result) {
        var user = result.user || {};
        var parts = [];
        if (user.username) { parts.push(user.username); }
        if (user.status) { parts.push('status ' + user.status); }
        if (user.exp_date && String(user.exp_date) !== 'null') {
          var date = new Date(parseInt(user.exp_date, 10) * 1000);
          if (!isNaN(date.getTime())) { parts.push('until ' + date.toISOString().slice(0, 10)); }
        }
        return { ok: true, detail: parts.join(' \u00b7 ') || 'Panel answered' };
      });
    },

    roots: function (source) {
      return info(source).then(function () {
        return [
          { id: 'live', title: 'Live TV', subtitle: 'channels by category', type: 'folder', image: '' },
          { id: 'vod', title: 'Movies', subtitle: 'VOD by category', type: 'folder', image: '' },
          { id: 'series', title: 'Series', subtitle: 'shows by category', type: 'folder', image: '' }
        ];
      });
    },

    children: function (source, nodeId) {
      var parts = String(nodeId).split(':');
      var kind = parts[0];

      if (nodeId === 'live' || nodeId === 'vod' || nodeId === 'series') {
        var action = nodeId === 'live' ? 'get_live_categories'
          : (nodeId === 'vod' ? 'get_vod_categories' : 'get_series_categories');
        return check(source).then(function () {
          return list(api(source, 'action=' + action));
        }).then(function (categories) {
          return categories.map(function (item) { return categoryNode(nodeId, item); });
        });
      }

      var categoryId = parts[1];

      if (kind === 'live') {
        return list(api(source, 'action=get_live_streams&category_id=' + encodeURIComponent(categoryId)))
          .then(function (items) { return items.map(function (item) { return liveNode(source, item); }); });
      }
      if (kind === 'vod') {
        return list(api(source, 'action=get_vod_streams&category_id=' + encodeURIComponent(categoryId)))
          .then(function (items) { return items.map(function (item) { return vodNode(source, item); }); });
      }
      if (kind === 'series') {
        return list(api(source, 'action=get_series&category_id=' + encodeURIComponent(categoryId)))
          .then(function (items) { return items.map(function (item) { return seriesNode(source, item); }); });
      }
      if (kind === 'serieinfo') {
        return MH.net.getJson(api(source, 'action=get_series_info&series_id=' + encodeURIComponent(categoryId)))
          .then(function (data) { return episodeNodes(source, categoryId, data); });
      }

      return fail('Unknown Xtream node: ' + nodeId);
    },

    /* A series is a folder of its episodes. */
    open: function (source, node) {
      if (node.raw && node.raw.kind === 'series') {
        return 'serieinfo:' + node.raw.seriesId;
      }
      return null;
    },

    play: function (source, item) {
      var raw = item.raw || {};
      if (item.type === 'live' || raw.streamId && !raw.kind) {
        return Promise.resolve({
          url: liveUrl(source, raw.streamId, 'm3u8'),
          mime: 'application/vnd.apple.mpegurl',
          fallbackUrl: liveUrl(source, raw.streamId, 'ts'),
          fallbackMime: 'video/mp2t',
          live: true
        });
      }
      if (raw.kind === 'vod') {
        return Promise.resolve({
          url: vodUrl(source, raw.streamId, raw.container),
          mime: '',
          fallbackUrl: '',
          fallbackMime: ''
        });
      }
      if (raw.kind === 'episode') {
        return Promise.resolve({
          url: seriesUrl(source, raw.episodeId, raw.container),
          mime: '',
          fallbackUrl: '',
          fallbackMime: ''
        });
      }
      return fail('This Xtream item cannot be played directly.');
    },

    search: function (source, term) {
      return list(api(source, 'action=get_live_streams')).then(function (items) {
        var needle = String(term).toLowerCase();
        return items.filter(function (item) {
          return String(item.name || '').toLowerCase().indexOf(needle) !== -1;
        }).slice(0, 60).map(function (item) { return liveNode(source, item); });
      });
    },

    /* Channel list for Live TV and the guide, without going through the tree. */
    channels: function (source) {
      return list(api(source, 'action=get_live_streams')).then(function (items) {
        return items.map(function (item) { return liveNode(source, item); });
      });
    }
  };

})(window);
