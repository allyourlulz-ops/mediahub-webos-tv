/* Media Hub — settings, source list, playback progress, favourites and recents.
   Everything lives in localStorage under the mh1: prefix. A packaged webOS app
   has no cookies and no secure storage, so this is the only persistent store;
   the README says so plainly. */
(function (global) {
  'use strict';

  var MH = global.MH;

  function defaultSettings() {
    return {
      relayBase: '',
      tmdbKey: '',
      traktClientId: '',
      traktClientSecret: '',
      trakt: null,
      accent: 'amber',
      posterMode: false,
      font: 'system',
      lastRoute: ''
    };
  }

  function cleanSettings(value) {
    var base = defaultSettings();
    if (!value || typeof value !== 'object') { return base; }
    var keys = Object.keys(base);
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      if (value[key] !== undefined && value[key] !== null) { base[key] = value[key]; }
    }
    return base;
  }

  var data = MH.data = {};

  data.kinds = ['jellyfin', 'plex', 'xtream', 'm3u', 'addon'];

  /* ---------------- settings ---------------- */

  data.settings = function () {
    return cleanSettings(MH.store.get('settings', null));
  };

  data.saveSettings = function (value) {
    var clean = cleanSettings(value);
    MH.store.set('settings', clean);
    return clean;
  };

  data.patchSettings = function (patch) {
    return data.saveSettings(Object.assign(data.settings(), patch || {}));
  };

  /* ---------------- sources ---------------- */

  data.sources = function () {
    var list = MH.store.get('sources', []);
    return Array.isArray(list) ? list : [];
  };

  data.saveSources = function (list) {
    MH.store.set('sources', Array.isArray(list) ? list : []);
    return data.sources();
  };

  data.source = function (id) {
    var list = data.sources();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) { return list[i]; }
    }
    return null;
  };

  data.enabledSources = function () {
    return data.sources().filter(function (source) { return source.enabled !== false; });
  };

  data.newSource = function (kind) {
    var module = MH.sources[kind];
    var source = {
      id: MH.util.uid(kind),
      kind: kind,
      name: module && module.label ? module.label : kind,
      enabled: true,
      values: {}
    };
    var fields = (module && module.fields) || [];
    for (var i = 0; i < fields.length; i++) {
      source.values[fields[i].key] = fields[i].value || '';
    }
    return source;
  };

  data.addSource = function (source) {
    var list = data.sources();
    list.push(source);
    data.saveSources(list);
    return source;
  };

  /* Returns null when the id is unknown: testing a source that has not been
     saved yet must not silently add it. */
  data.updateSource = function (source) {
    var list = data.sources();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === source.id) {
        list[i] = source;
        data.saveSources(list);
        return source;
      }
    }
    return null;
  };

  data.removeSource = function (id) {
    data.saveSources(data.sources().filter(function (source) { return source.id !== id; }));
    MH.cache.drop('list:' + id);
  };

  data.deviceId = function () {
    var id = MH.store.get('deviceId', '');
    if (!id) {
      id = 'mediahub-' + Math.random().toString(36).slice(2, 10);
      MH.store.set('deviceId', id);
    }
    return id;
  };

  data.values = function (source, defaults) {
    var values = Object.assign({}, defaults || {});
    if (source && source.values) { Object.assign(values, source.values); }
    return values;
  };

  /* ---------------- playback progress ---------------- */

  var MAX_PROGRESS = 80;
  var PROGRESS_TTL = 60 * 24 * 3600 * 1000;

  function progressKey(sourceId, itemId) {
    return sourceId + '::' + String(itemId);
  }

  data.progressAll = function () {
    var map = MH.store.get('progress', {});
    return (map && typeof map === 'object') ? map : {};
  };

  data.progressFor = function (sourceId, itemId) {
    var map = data.progressAll();
    return map[progressKey(sourceId, itemId)] || null;
  };

  /* Records position. A finished item keeps its record with done=true so the
     cards can show the watched tick and continue-watching can skip it. */
  data.saveProgress = function (source, item, position, duration) {
    if (!source || !item || !duration || !isFinite(duration) || duration < 60) { return null; }
    var map = data.progressAll();
    var key = progressKey(source.id, item.id);
    var done = position / duration > 0.92;

    map[key] = {
      key: key,
      sourceId: source.id,
      itemId: item.id,
      title: item.title || '',
      image: item.image || '',
      type: item.type || 'video',
      raw: item.raw || null,
      position: done ? 0 : Math.round(position),
      duration: Math.round(duration),
      done: done,
      at: Date.now()
    };

    var keys = Object.keys(map);
    if (keys.length > MAX_PROGRESS) {
      keys.sort(function (a, b) { return (map[a].at || 0) - (map[b].at || 0); });
      while (keys.length > MAX_PROGRESS) { delete map[keys.shift()]; }
    }
    Object.keys(map).forEach(function (k) {
      if (map[k].at && Date.now() - map[k].at > PROGRESS_TTL) { delete map[k]; }
    });

    MH.store.set('progress', map);
    return map[key];
  };

  data.clearProgress = function (sourceId, itemId) {
    var map = data.progressAll();
    delete map[progressKey(sourceId, itemId)];
    MH.store.set('progress', map);
  };

  data.isWatched = function (sourceId, itemId) {
    var record = data.progressFor(sourceId, itemId);
    return !!(record && record.done);
  };

  data.progressValue = function (sourceId, itemId) {
    var record = data.progressFor(sourceId, itemId);
    if (!record || !record.duration) { return 0; }
    return Math.min(1, record.position / record.duration);
  };

  /* Newest unfinished items, for the Continue Watching rail. */
  data.continueWatching = function (limit) {
    var map = data.progressAll();
    var out = [];
    Object.keys(map).forEach(function (key) {
      var record = map[key];
      if (!record || record.done || !record.position || record.position < 20) { return; }
      if (!data.source(record.sourceId)) { return; }
      out.push(record);
    });
    out.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    return out.slice(0, limit || 12);
  };

  /* ---------------- favourites and recent channels ---------------- */

  data.favourites = function () {
    var list = MH.store.get('favs', []);
    return Array.isArray(list) ? list : [];
  };

  data.isFavourite = function (sourceId, itemId) {
    return data.favourites().some(function (entry) {
      return entry.sourceId === sourceId && entry.itemId === itemId;
    });
  };

  data.toggleFavourite = function (source, item) {
    if (!source || !item) { return false; }
    var list = data.favourites();
    var exists = list.some(function (entry) {
      return entry.sourceId === source.id && entry.itemId === item.id;
    });
    if (exists) {
      list = list.filter(function (entry) {
        return !(entry.sourceId === source.id && entry.itemId === item.id);
      });
    } else {
      list.unshift({
        key: source.id + '::' + item.id,
        sourceId: source.id,
        itemId: item.id,
        title: item.title,
        image: item.image,
        type: item.type,
        raw: item.raw || null,
        at: Date.now()
      });
    }
    MH.store.set('favs', list);
    return !exists;
  };

  data.recentChannels = function () {
    var list = MH.store.get('recent', []);
    return Array.isArray(list) ? list : [];
  };

  data.pushRecent = function (source, item) {
    if (!source || !item || !item.id) { return; }
    var list = data.recentChannels().filter(function (entry) {
      return !(entry.sourceId === source.id && entry.itemId === item.id);
    });
    list.unshift({
      key: source.id + '::' + item.id,
      sourceId: source.id,
      itemId: item.id,
      title: item.title,
      image: item.image,
      type: item.type,
      raw: item.raw || null,
      at: Date.now()
    });
    MH.store.set('recent', list.slice(0, 24));
  };

  /* Turns a stored favourite/recent record back into a playable item. */
  data.recordItem = function (record) {
    return {
      id: record.itemId,
      title: record.title,
      image: record.image,
      type: record.type || 'live',
      raw: record.raw || null
    };
  };

})(window);
