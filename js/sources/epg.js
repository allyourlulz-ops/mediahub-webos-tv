/* Media Hub — XMLTV guide.
   Guides are large (tens of MB is normal). Parsing keeps only what is still
   useful: programmes that ended less than three hours ago, at most 80 per
   channel, so a channel list of a few thousand stays inside the TV's memory.
   Channels are matched on tvg-id first, then on the display name. */
(function (global) {
  'use strict';

  var MH = global.MH;
  var util = MH.util;

  var CACHE_MS = 30 * 60 * 1000;
  var cache = {};

  function fail(message) {
    return Promise.reject({ name: 'EpgError', message: message });
  }

  /* "20240101120000 +0000" */
  function parseDate(value) {
    if (!value) { return null; }
    var match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-])(\d{2})(\d{2})/.exec(String(value));
    if (!match) { return null; }
    var ms = Date.UTC(
      parseInt(match[1], 10), parseInt(match[2], 10) - 1, parseInt(match[3], 10),
      parseInt(match[4], 10), parseInt(match[5], 10), parseInt(match[6] || '0', 10)
    );
    var offset = (parseInt(match[8], 10) * 3600 + parseInt(match[9], 10) * 60) * 1000;
    if (match[7] === '-') { ms += offset; } else { ms -= offset; }
    var date = new Date(ms);
    return isNaN(date.getTime()) ? null : date;
  }

  function parse(text) {
    var doc = util.parseXml(text);
    if (!doc) { throw { name: 'EpgError', message: 'The guide is not valid XML.' }; }

    var names = {};
    var display = doc.getElementsByTagName('channel');
    for (var c = 0; c < display.length; c++) {
      var id = util.attr(display[c], 'id');
      if (!id) { continue; }
      names[id] = util.tagText(display[c], 'display-name') || id;
    }

    var programmes = {};
    var nodes = doc.getElementsByTagName('programme');
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var channel = util.attr(node, 'channel');
      if (!channel) { continue; }
      var start = parseDate(util.attr(node, 'start'));
      if (!start) { continue; }
      var stop = parseDate(util.attr(node, 'stop'));
      var entry = {
        channel: channel,
        start: start.getTime(),
        stop: stop ? stop.getTime() : start.getTime() + 30 * 60 * 1000,
        title: util.tagText(node, 'title') || 'No title',
        desc: util.tagText(node, 'desc'),
        category: util.tagText(node, 'category')
      };
      if (!programmes[channel]) { programmes[channel] = []; }
      programmes[channel].push(entry);
    }

    var cutoff = Date.now() - 3 * 3600 * 1000;
    Object.keys(programmes).forEach(function (key) {
      var list = programmes[key];
      list.sort(function (a, b) { return a.start - b.start; });
      var kept = [];
      for (var j = 0; j < list.length; j++) {
        if (list[j].stop > cutoff) { kept.push(list[j]); }
        if (kept.length >= 80) { break; }
      }
      programmes[key] = kept;
    });

    return { at: Date.now(), names: names, programmes: programmes };
  }

  function load(url, force) {
    if (!url) { return fail('This source has no guide address. Add one in the source settings.'); }
    var hit = cache[url];
    if (!force && hit && (Date.now() - hit.data.at) < CACHE_MS) {
      return Promise.resolve(hit.data);
    }
    return MH.net.getText(url, { timeout: 90000, relay: 'auto' }).then(function (text) {
      MH.log('epg: parsing ' + Math.round(text.length / 1024) + ' KiB from ' + url);
      var data = parse(text);
      cache[url] = { data: data };
      return data;
    });
  }

  /* First candidate id that the guide actually knows. */
  function resolve(guide, candidates) {
    if (!guide) { return null; }
    for (var i = 0; i < candidates.length; i++) {
      var id = candidates[i];
      if (!id) { continue; }
      if (guide.programmes[id]) { return id; }
      var keys = Object.keys(guide.programmes);
      for (var k = 0; k < keys.length; k++) {
        if (keys[k].toLowerCase() === String(id).toLowerCase()) { return keys[k]; }
      }
    }
    /* Fall back to a display-name match. */
    var wanted = String(candidates[0] || '').toLowerCase();
    if (wanted) {
      var ids = Object.keys(guide.names);
      for (var n = 0; n < ids.length; n++) {
        if (String(guide.names[ids[n]]).toLowerCase() === wanted) { return ids[n]; }
      }
    }
    return null;
  }

  function now(guide, channelId) {
    if (!guide || !channelId) { return null; }
    var list = guide.programmes[channelId] || [];
    var stamp = Date.now();
    for (var i = 0; i < list.length; i++) {
      if (list[i].start <= stamp && list[i].stop > stamp) { return list[i]; }
    }
    return null;
  }

  function upcoming(guide, channelId, count) {
    var list = guide && channelId ? (guide.programmes[channelId] || []) : [];
    var stamp = Date.now();
    var out = [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].stop > stamp) {
        out.push(list[i]);
        if (out.length >= (count || 4)) { break; }
      }
    }
    return out;
  }

  function progress(programme) {
    if (!programme) { return 0; }
    var span = programme.stop - programme.start;
    if (span <= 0) { return 0; }
    return util.clamp((Date.now() - programme.start) / span, 0, 1);
  }

  MH.epg = {
    load: load,
    parse: parse,
    resolve: resolve,
    now: now,
    upcoming: upcoming,
    progress: progress,
    time: function (ms) {
      var date = new Date(ms);
      return util.pad2(date.getHours()) + ':' + util.pad2(date.getMinutes());
    },
    clear: function () { cache = {}; }
  };

})(window);
