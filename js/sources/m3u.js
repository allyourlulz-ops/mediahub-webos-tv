/* Media Hub — M3U / M3U8 playlist source.
   Channels grouped by group-title, with tvg-id carried through so the guide can
   match programmes. The playlist's own url-tvg header is used as the EPG
   address when the source has none set. */
(function (global) {
  'use strict';

  var MH = global.MH;
  var util = MH.util;

  MH.sources = MH.sources || {};

  var DEFAULTS = { url: '', epgUrl: '' };
  var CACHE_MS = 10 * 60 * 1000;
  var cache = {};

  function values(source) { return MH.data.values(source, DEFAULTS); }

  function fail(message) {
    return Promise.reject({ name: 'SourceError', message: message });
  }

  function attributes(line) {
    var out = {};
    var re = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
    var match = re.exec(line);
    while (match) {
      out[match[1].toLowerCase()] = match[2];
      match = re.exec(line);
    }
    var comma = line.indexOf(',');
    out._display = comma === -1 ? '' : line.slice(comma + 1).trim();
    return out;
  }

  function parse(text) {
    var lines = String(text || '').split(/\r?\n/);
    var channels = [];
    var meta = { guideUrl: '' };
    var pending = null;
    var group = '';

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) { continue; }

      if (line.indexOf('#EXTM3U') === 0) {
        var header = attributes(line);
        if (header['url-tvg'] || header['x-tvg-url']) {
          meta.guideUrl = header['url-tvg'] || header['x-tvg-url'];
        }
        continue;
      }
      if (line.indexOf('#EXTINF:') === 0) {
        pending = attributes(line);
        group = pending['group-title'] || group;
        continue;
      }
      if (line.indexOf('#EXTGRP:') === 0) {
        group = line.slice(8).trim() || group;
        continue;
      }
      if (line.charAt(0) === '#') { continue; }
      if (!pending) { continue; }

      channels.push({
        name: pending['tvg-name'] || pending._display || 'Channel',
        url: line,
        logo: pending['tvg-logo'] || '',
        group: pending['group-title'] || group || 'Ungrouped',
        tvgId: pending['tvg-id'] || ''
      });
      pending = null;
    }

    return { channels: channels, meta: meta };
  }

  function mimeFor(url) {
    var clean = String(url || '').split('?')[0].toLowerCase();
    if (/\.m3u8$/.test(clean)) { return 'application/vnd.apple.mpegurl'; }
    if (/\.mpd$/.test(clean)) { return 'application/dash+xml'; }
    if (/\.mp4$/.test(clean) || /\.mkv$/.test(clean)) { return 'video/mp4'; }
    return '';
  }

  function load(source, force) {
    var v = values(source);
    if (!v.url) { return fail('No playlist address is set for this source.'); }
    var hit = cache[source.id];
    if (!force && hit && (Date.now() - hit.at) < CACHE_MS) {
      return Promise.resolve(hit);
    }
    return MH.net.getText(v.url, { timeout: 60000 }).then(function (text) {
      var parsed = parse(text);
      if (!parsed.channels.length) {
        throw {
          name: 'SourceError',
          message: 'No #EXTINF entries in this playlist. It may be a web page, or it may need ' +
            'a URL with credentials in it.'
        };
      }
      var entry = { at: Date.now(), channels: parsed.channels, meta: parsed.meta };
      cache[source.id] = entry;
      MH.log('m3u: ' + parsed.channels.length + ' channels from ' + source.name);
      return entry;
    });
  }

  function channelNode(channel) {
    return {
      id: 'ch:' + channel.url,
      title: channel.name,
      subtitle: channel.group,
      type: 'live',
      image: channel.logo,
      raw: { url: channel.url, tvgId: channel.tvgId, group: channel.group }
    };
  }

  MH.sources.m3u = {
    kind: 'm3u',
    label: 'M3U playlist',

    fields: [
      { key: 'url', label: 'Playlist address', hint: 'http://host/list.m3u or a URL with ?username=&password=' },
      { key: 'epgUrl', label: 'XMLTV guide address (optional)', hint: 'http://host/guide.xml' }
    ],

    notes: 'The playlist URL usually carries the account credentials. Use the relay in ' +
      'Settings if the host sends no CORS header.',

    epgUrl: function (source) {
      var v = values(source);
      if (v.epgUrl) { return v.epgUrl; }
      var hit = cache[source.id];
      return hit && hit.meta ? (hit.meta.guideUrl || '') : '';
    },

    test: function (source) {
      return load(source, true).then(function (entry) {
        var groups = {};
        entry.channels.forEach(function (channel) { groups[channel.group] = true; });
        return {
          ok: true,
          detail: entry.channels.length + ' channels \u00b7 ' +
            Object.keys(groups).length + ' groups' +
            (entry.meta.guideUrl ? ' \u00b7 guide found' : '')
        };
      });
    },

    roots: function (source) {
      return load(source).then(function (entry) {
        var groups = {};
        entry.channels.forEach(function (channel) {
          groups[channel.group] = (groups[channel.group] || 0) + 1;
        });
        var nodes = Object.keys(groups).sort().map(function (name) {
          return {
            id: 'group:' + name,
            title: name,
            subtitle: groups[name] + ' channels',
            type: 'folder',
            image: ''
          };
        });
        nodes.unshift({
          id: 'group:',
          title: 'All channels',
          subtitle: entry.channels.length + ' channels',
          type: 'folder',
          image: ''
        });
        return nodes;
      });
    },

    children: function (source, nodeId) {
      var group = String(nodeId).indexOf('group:') === 0 ? String(nodeId).slice(6) : null;
      return load(source).then(function (entry) {
        var list = entry.channels;
        if (group) {
          list = list.filter(function (channel) { return channel.group === group; });
        }
        return list.map(function (channel) { return channelNode(channel); });
      });
    },

    play: function (source, item) {
      var url = item.raw && item.raw.url ? item.raw.url : '';
      if (!url) { return fail('This playlist entry has no URL.'); }
      return Promise.resolve({
        url: url,
        mime: mimeFor(url),
        fallbackUrl: '',
        fallbackMime: '',
        live: item.type === 'live'
      });
    },

    search: function (source, term) {
      var needle = String(term).toLowerCase();
      return load(source).then(function (entry) {
        return entry.channels.filter(function (channel) {
          return channel.name.toLowerCase().indexOf(needle) !== -1;
        }).slice(0, 60).map(function (channel) { return channelNode(channel); });
      });
    },

    channels: function (source) {
      return load(source).then(function (entry) {
        return entry.channels.map(function (channel) { return channelNode(channel); });
      });
    }
  };

})(window);
