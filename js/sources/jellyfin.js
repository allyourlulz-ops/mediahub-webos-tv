/* Media Hub — Jellyfin / Emby source.
   Same API shape for both; the only difference is Emby's /emby prefix, which is
   detected once and remembered on the source. Tokens travel as api_key in the
   query because a file:// origin cannot set an Authorization header without a
   preflight, and cookies do not exist. */
(function (global) {
  'use strict';

  var MH = global.MH;
  var util = MH.util;

  MH.sources = MH.sources || {};

  var DEFAULTS = {
    url: '',
    username: '',
    password: '',
    token: '',
    userId: '',
    detected: false,
    prefix: '',
    serverName: '',
    serverVersion: '',
    transcode: ''
  };

  function values(source) { return MH.data.values(source, DEFAULTS); }
  function base(source) { return util.trimSlash(values(source).url); }

  function fail(message) {
    return Promise.reject({ name: 'SourceError', message: message });
  }

  function remember(source, patch) {
    source.values = Object.assign({}, source.values || {}, patch);
    MH.data.updateSource(source);
    return source.values;
  }

  /* Full URL for an API path, including the Emby prefix once detected. */
  function api(source, path) {
    return base(source) + (values(source).prefix || '') + path;
  }

  function clientHeader() {
    return 'MediaBrowser Client="Media Hub", Device="webOS TV", DeviceId="' +
      MH.data.deviceId() + '", Version="' + MH.version + '"';
  }

  function withKey(url, token) {
    return util.addQuery(url, 'api_key=' + encodeURIComponent(token));
  }

  function detect(source) {
    var v = values(source);
    if (v.detected) { return Promise.resolve(v); }
    if (!v.url) { return fail('No server address is set for this source.'); }

    function accept(prefix, info) {
      return remember(source, {
        detected: true,
        prefix: prefix,
        serverName: info.ServerName || info.ProductName || 'Server',
        serverVersion: info.Version || ''
      });
    }

    return MH.net.getJson(base(source) + '/System/Info/Public').then(function (info) {
      var emby = /emby/i.test(String(info.ProductName || ''));
      return accept(emby ? '/emby' : '', info);
    }).catch(function () {
      return MH.net.getJson(base(source) + '/emby/System/Info/Public').then(function (info) {
        return accept('/emby', info);
      }).catch(function (err) {
        throw {
          name: 'SourceError',
          message: 'Neither Jellyfin nor Emby answered at ' + base(source) +
            '. Check the address, the port, and that the TV can reach it.',
          cause: err
        };
      });
    });
  }

  function session(source) {
    var v = values(source);
    if (v.token && v.userId) {
      return Promise.resolve({ token: v.token, userId: v.userId });
    }
    if (!v.username) {
      return fail('This source has neither an access token nor a username. ' +
        'Add one, or paste an API key from the server dashboard.');
    }
    return detect(source).then(function () {
      return MH.net.postJson(api(source, '/Users/AuthenticateByName'), {
        Username: v.username,
        Pw: v.password || ''
      }, {
        headers: { 'X-Emby-Authorization': clientHeader() }
      });
    }).then(function (data) {
      var token = data && data.AccessToken;
      if (!token) { throw { name: 'SourceError', message: 'The server accepted the request but returned no access token.' }; }
      var userId = (data.User && data.User.Id) || '';
      remember(source, { token: token, userId: userId, detected: true });
      return { token: token, userId: userId };
    }).catch(function (err) {
      if (err && err.status) {
        throw {
          name: 'SourceError',
          message: 'Sign-in was rejected (HTTP ' + err.status + '). Check the username and password.',
          cause: err
        };
      }
      if (err && !err.name) { err = { name: 'SourceError', message: 'Sign-in failed: ' + (err.message || err) }; }
      throw err;
    });
  }

  function imageUrl(source, token, id, kind) {
    var size = kind === 'poster' ? 'maxHeight=480&quality=82' : 'maxWidth=560&quality=82';
    return withKey(api(source, '/Items/' + id + '/Images/Primary?' + size), token);
  }

  function subtitleOf(item) {
    if (item.SeriesName) {
      var code = '';
      if (item.ParentIndexNumber) { code += 'S' + item.ParentIndexNumber; }
      if (item.IndexNumber) { code += (code ? 'E' : 'E') + item.IndexNumber; }
      return item.SeriesName + (code ? ' \u00b7 ' + code : '');
    }
    if (item.ProductionYear) { return String(item.ProductionYear); }
    if (item.OfficialRating) { return item.OfficialRating; }
    return item.Type || '';
  }

  function toNode(source, token, item) {
    var type = item.Type || '';
    var playable = (type === 'Movie' || type === 'Episode' || type === 'Video' ||
      type === 'MusicVideo' || type === 'Audio' || type === 'Trailer');
    var folder = !playable;
    return {
      id: item.Id,
      title: item.Name || 'Untitled',
      subtitle: subtitleOf(item),
      type: playable ? 'video' : 'folder',
      image: imageUrl(source, token, item.Id, folder ? 'poster' : 'wide'),
      raw: item
    };
  }

  function itemPath(source, session, nodeId, recursive) {
    return '/Users/' + session.userId + '/Items?ParentId=' + encodeURIComponent(nodeId) +
      '&SortBy=SortName&SortOrder=Ascending&Recursive=' + (recursive ? 'true' : 'false') +
      '&Fields=PrimaryImageAspectRatio,ProductionYear,OfficialRating,Overview,SeriesName,IndexNumber,ParentIndexNumber' +
      '&ImageTypeLimit=1&EnableImageTypes=Primary&Limit=300';
  }

  function streamUrls(source, token, itemId) {
    var direct = withKey(api(source, '/Videos/' + itemId + '/stream?static=true'), token);
    var hls = withKey(api(source, '/Videos/' + itemId + '/master.m3u8?' +
      'VideoCodec=h264&AudioCodec=aac&AudioChannels=2' +
      '&TranscodingContainer=ts&TranscodingProtocol=hls' +
      '&MaxWidth=1920&MaxHeight=1080&VideoBitrate=14000000&AudioBitrate=192000' +
      '&Context=Streaming&Static=false'), token);
    var prefer = values(source).transcode === 'hls';
    return {
      url: prefer ? hls : direct,
      mime: prefer ? 'application/vnd.apple.mpegurl' : '',
      fallbackUrl: prefer ? direct : hls,
      fallbackMime: prefer ? '' : 'application/vnd.apple.mpegurl'
    };
  }

  /* A pasted token may arrive without a user id; /Users/Me (Jellyfin) or
     /Users (Emby) fills it in. */
  function ensureUser(source, session) {
    if (session.userId) { return Promise.resolve(session); }
    return MH.net.getJson(withKey(api(source, '/Users/Me'), session.token)).then(function (me) {
      if (!me || !me.Id) { return session; }
      remember(source, { userId: me.Id });
      return { token: session.token, userId: me.Id };
    }).catch(function () {
      return MH.net.getJson(withKey(api(source, '/Users'), session.token)).then(function (list) {
        var first = Array.isArray(list) ? list[0] : null;
        if (!first) { return session; }
        remember(source, { userId: first.Id });
        return { token: session.token, userId: first.Id };
      }).catch(function () { return session; });
    });
  }

  MH.sources.jellyfin = {
    kind: 'jellyfin',
    label: 'Jellyfin / Emby',

    fields: [
      { key: 'url', label: 'Server address', hint: 'http://192.168.1.10:8096' },
      { key: 'username', label: 'Username' },
      { key: 'password', label: 'Password', mask: true },
      { key: 'token', label: 'Access token or API key (optional; skips sign-in)', mask: true },
      { key: 'transcode', label: 'Playback', options: [
        { value: '', label: 'Direct play, fall back to transcode' },
        { value: 'hls', label: 'Always transcode (HLS)' }
      ] }
    ],

    notes: 'Direct play uses the server\'s own file. If the TV cannot decode it ' +
      '(HEVC in MKV, Dolby Vision, subtitles burnt in), the client retries once with ' +
      'the server transcode at 1080p H.264.',

    ensureUser: ensureUser,

    test: function (source) {
      return detect(source).then(function (v) {
        return session(source).then(function (s) {
          return ensureUser(source, s);
        }).then(function (s) {
          return MH.net.getJson(withKey(api(source, '/Users/' + s.userId + '/Views'), s.token));
        }).then(function (data) {
          var count = (data.Items || []).length;
          return {
            ok: true,
            detail: (values(source).serverName || 'Server') +
              (values(source).serverVersion ? ' ' + values(source).serverVersion : '') +
              ' \u00b7 ' + count + ' libraries'
          };
        });
      });
    },

    roots: function (source) {
      return session(source).then(function (s) {
        return ensureUser(source, s);
      }).then(function (s) {
        return MH.net.getJson(withKey(api(source, '/Users/' + s.userId + '/Views'), s.token));
      }).then(function (data) {
        return (data.Items || []).map(function (item) {
          return {
            id: item.Id,
            title: item.Name || 'Library',
            subtitle: item.CollectionType || '',
            type: 'folder',
            image: '',
            raw: item
          };
        });
      });
    },

    children: function (source, nodeId) {
      return session(source).then(function (s) {
        return ensureUser(source, s);
      }).then(function (s) {
        return MH.net.getJson(withKey(api(source, itemPath(source, s, nodeId, false)), s.token));
      }).then(function (data) {
        var items = data.Items || [];
        return MH.util.sortBy(items.map(function (item) {
          return toNode(source, values(source).token, item);
        }), function (node) { return node.title; });
      });
    },

    search: function (source, term) {
      return session(source).then(function (s) {
        return ensureUser(source, s);
      }).then(function (s) {
        var url = '/Users/' + s.userId + '/Items?searchTerm=' + encodeURIComponent(term) +
          '&Recursive=true&IncludeItemTypes=Movie,Series,Episode,Video&Limit=60' +
          '&Fields=ProductionYear,SeriesName,IndexNumber,ParentIndexNumber' +
          '&ImageTypeLimit=1&EnableImageTypes=Primary';
        return MH.net.getJson(withKey(api(source, url), s.token));
      }).then(function (data) {
        return (data.Items || []).map(function (item) {
          return toNode(source, values(source).token, item);
        });
      });
    },

    play: function (source, item) {
      return session(source).then(function (s) {
        return streamUrls(source, s.token, item.id);
      });
    }
  };

})(window);
