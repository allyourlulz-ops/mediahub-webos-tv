/* Media Hub — Trakt watch tracking.
   Device-code sign-in (no redirect URI, so no browser round trip on the TV) and
   scrobble start/stop. Everything here is best effort: if Trakt is unreachable
   or not configured, playback is untouched. */
(function (global) {
  'use strict';

  var MH = global.MH;

  var API = 'https://api.trakt.tv';

  function settings() { return MH.data.settings(); }

  function credentials() {
    var s = settings();
    return {
      clientId: s.traktClientId || '',
      clientSecret: s.traktClientSecret || ''
    };
  }

  function headers(token) {
    var creds = credentials();
    var out = {
      'Content-Type': 'application/json',
      'trakt-api-version': '2',
      'trakt-api-key': creds.clientId
    };
    if (token) { out.Authorization = 'Bearer ' + token; }
    return out;
  }

  function fail(message) {
    return Promise.reject({ name: 'TraktError', message: message });
  }

  function save(token, profile) {
    var s = MH.data.settings();
    var value = {
      access_token: token.access_token,
      refresh_token: token.refresh_token,
      expires: Date.now() + ((token.expires_in || 7776000) * 1000),
      username: profile || (s.trakt && s.trakt.username) || ''
    };
    MH.data.patchSettings({ trakt: value });
    return value;
  }

  function current() {
    var s = settings();
    return s.trakt && s.trakt.access_token ? s.trakt : null;
  }

  function refresh(token) {
    var creds = credentials();
    return MH.net.postJson(API + '/oauth/token', {
      refresh_token: token.refresh_token,
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      redirect_uri: 'urn:ietf:wg:oauth:2.0:oob',
      grant_type: 'refresh_token'
    }).then(function (data) {
      return save(data, token.username);
    });
  }

  function ensure() {
    var token = current();
    if (!token) { return fail('Trakt is not connected.'); }
    if (token.expires && Date.now() < token.expires - 60000) {
      return Promise.resolve(token);
    }
    return refresh(token).catch(function () { return fail('Trakt sign-in expired. Connect again in Settings.'); });
  }

  function profile(token) {
    return MH.net.getJson(API + '/users/settings', { headers: headers(token.access_token), timeout: 12000 })
      .then(function (data) {
        return (data && data.user && data.user.username) || '';
      }).catch(function () { return ''; });
  }

  function deviceFlow(onCode) {
    var creds = credentials();
    if (!creds.clientId || !creds.clientSecret) {
      return fail('Add the Trakt client id and secret in Settings first.');
    }

    return MH.net.postJson(API + '/oauth/device/code', { client_id: creds.clientId }, {
      headers: headers(null),
      timeout: 15000
    }).then(function (start) {
      if (!start || !start.device_code) {
        throw { name: 'TraktError', message: 'Trakt did not start the device sign-in.' };
      }
      if (onCode) { onCode(start); }

      var deadline = Date.now() + ((start.expires_in || 600) * 1000);
      var interval = Math.max(4, (start.interval || 5)) * 1000;

      function attempt() {
        if (Date.now() > deadline) {
          return fail('The sign-in code expired. Try again.');
        }
        return MH.net.postJson(API + '/oauth/device/token', {
          code: start.device_code,
          client_id: creds.clientId,
          client_secret: creds.clientSecret
        }, {
          headers: headers(null),
          timeout: 15000
        }).then(function (token) {
          if (!token || !token.access_token) {
            throw { name: 'TraktError', message: 'Trakt returned no token.' };
          }
          return profile(token).then(function (name) { return save(token, name); });
        }).catch(function (err) {
          /* 400 while the user has not typed the code yet, 429 to slow down. */
          if (err && (err.status === 400 || err.status === 429)) {
            return MH.util.wait(interval).then(attempt);
          }
          throw err;
        });
      }

      return attempt();
    });
  }

  function post(path, body, token) {
    return MH.net.postJson(API + path, body, { headers: headers(token.access_token), timeout: 15000 });
  }

  /* item: {movie:{title,year,ids}} or {show:{title,ids}, season, number} */
  function payload(item, progress) {
    var out = { progress: Math.round(MH.util.clamp(progress, 0, 100)) };
    if (item.show) {
      out.show = item.show;
      out.episode = { season: item.season || 1, number: item.number || 1 };
    } else {
      out.movie = item.movie;
    }
    return out;
  }

  function track(kind, item, progress) {
    return ensure().then(function (token) {
      return post('/scrobble/' + kind, payload(item, progress), token);
    }).catch(function (err) {
      MH.log('trakt ' + kind + ' failed: ' + (err && (err.message || err.status)));
      return null;
    });
  }

  MH.trakt = {
    available: function () {
      var creds = credentials();
      return !!(creds.clientId && creds.clientSecret);
    },

    connected: function () { return !!current(); },

    who: function () {
      var token = current();
      return token ? (token.username || 'connected') : '';
    },

    start: function (onCode) { return deviceFlow(onCode); },

    disconnect: function () {
      MH.data.patchSettings({ trakt: null });
      return Promise.resolve();
    },

    scrobbleStart: function (item) { return track('start', item, 1); },
    scrobbleStop: function (item, percent) { return track('stop', item, percent); },

    /* Watchlist for the Home rail. Trakt answers with its own artwork when asked
       for images; entries are shaped like TMDB results so the same card renders. */
    watchlist: function () {
      return ensure().then(function (token) {
        return MH.net.getJson(API + '/sync/watchlist?extended=images', {
          headers: headers(token.access_token),
          timeout: 15000
        });
      }).then(function (data) {
        var out = [];
        var groups = [
          { list: (data && data.movies) || [], kind: 'movie' },
          { list: (data && data.shows) || [], kind: 'tv' }
        ];
        groups.forEach(function (group) {
          group.list.forEach(function (entry) {
            var media = group.kind === 'movie' ? entry.movie : entry.show;
            if (!media) { return; }
            var poster = media.images && media.images.poster ? media.images.poster[0] : '';
            out.push({
              id: media.ids ? media.ids.tmdb : media.title,
              kind: group.kind,
              title: media.title,
              year: media.year ? String(media.year) : '',
              rating: '',
              overview: '',
              poster: poster,
              backdrop: poster
            });
          });
        });
        return out;
      }).catch(function (err) {
        MH.log('trakt watchlist failed: ' + ((err && err.message) || err.status));
        return [];
      });
    },

    markWatched: function (item) {
      return ensure().then(function (token) {
        return post('/sync/history', {
          movies: item.movie ? [item.movie] : undefined,
          episodes: item.show ? [{ show: item.show, episode: { season: item.season, number: item.number } }] : undefined
        }, token);
      }).catch(function () { return null; });
    }
  };

})(window);
