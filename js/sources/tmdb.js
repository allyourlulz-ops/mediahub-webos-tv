/* Media Hub — TMDB discovery.
   The v3 key is the user's own, entered on the TV and stored in localStorage.
   Discovery only finds titles; it never claims a stream. Pressing OK on a result
   searches the configured sources for that title. */
(function (global) {
  'use strict';

  var MH = global.MH;
  var util = MH.util;

  var BASE = 'https://api.themoviedb.org/3';
  var IMAGE = 'https://image.tmdb.org/t/p/';

  function key() { return MH.data.settings().tmdbKey; }

  function get(path, params) {
    if (!key()) {
      return Promise.reject({
        name: 'TmdbError',
        message: 'No TMDB key. Add your own v3 key in Settings (it stays on the TV).'
      });
    }
    var url = util.addQuery(BASE + path, 'api_key=' + encodeURIComponent(key()) +
      '&language=en-US' + (params ? '&' + params : ''));
    return MH.net.getJson(url, { timeout: 15000 });
  }

  function normalize(raw, fallbackKind) {
    var kind = raw.media_type || fallbackKind || 'movie';
    if (kind === 'person') { return null; }
    var date = raw.release_date || raw.first_air_date || '';
    return {
      id: raw.id,
      kind: kind,
      title: raw.title || raw.name || 'Untitled',
      year: date ? String(date).slice(0, 4) : '',
      poster: raw.poster_path ? (IMAGE + 'w342' + raw.poster_path) : '',
      backdrop: raw.backdrop_path ? (IMAGE + 'w780' + raw.backdrop_path) : '',
      overview: raw.overview || '',
      rating: raw.vote_average ? String(Math.round(raw.vote_average * 10) / 10) : ''
    };
  }

  function normalizeList(data) {
    var list = (data && data.results) || [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var item = normalize(list[i]);
      if (item) { out.push(item); }
    }
    return out;
  }

  MH.tmdb = {
    configured: function () { return !!key(); },

    rows: function () {
      return [
        { id: 'trending', title: 'Trending this week', path: '/trending/all/week' },
        { id: 'movies', title: 'Popular movies', path: '/movie/popular' },
        { id: 'tv', title: 'Popular series', path: '/tv/popular' },
        { id: 'top', title: 'Top rated movies', path: '/movie/top_rated' }
      ];
    },

    row: function (row) {
      return get(row.path).then(normalizeList);
    },

    search: function (term) {
      return get('/search/multi', 'query=' + encodeURIComponent(term) + '&include_adult=false')
        .then(normalizeList);
    }
  };

})(window);
