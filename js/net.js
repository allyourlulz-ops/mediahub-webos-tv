/* Media Hub — network layer.
   XHR only (no AbortController, no fetch niceties worth the risk on Chromium 53).
   Every request is credential-free at the transport level: no cookies, no
   withCredentials. Credentials travel in the query string, because a file://
   packaged app has an opaque origin and cannot hold cookies.

   Relay: requests to hosts that send no Access-Control-Allow-Origin fail with
   status 0. When a relay base is configured, a failed request is retried
   through it once. `relay: 'always'` skips the direct attempt; `relay: 'never'`
   never uses it. */
(function (global) {
  'use strict';

  var MH = global.MH;

  function netError(status, message, extra) {
    var err = {
      name: 'NetError',
      status: status || 0,
      message: message || 'request failed',
      network: !status
    };
    if (extra) { Object.assign(err, extra); }
    return err;
  }

  /* Build the relay URL: ?url=<target>&m=<method>&b=<body>&h=<Name: Value>
     The worker in relay/worker.js understands exactly these. */
  function relayUrl(base, target, method, opts) {
    var query = 'url=' + encodeURIComponent(target);
    if (method && method !== 'GET') { query += '&m=' + encodeURIComponent(method); }
    if (opts.json !== undefined) {
      query += '&b=' + encodeURIComponent(JSON.stringify(opts.json));
    } else if (typeof opts.body === 'string') {
      query += '&b=' + encodeURIComponent(opts.body);
    }
    var headers = opts.headers || {};
    var names = Object.keys(headers);
    for (var i = 0; i < names.length; i++) {
      query += '&h=' + encodeURIComponent(names[i] + ': ' + headers[names[i]]);
    }
    return MH.util.trimSlash(base) + '/?' + query;
  }

  function raw(method, url, opts) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      var body = null;

      try {
        xhr.open(method, url, true);
      } catch (e) {
        reject(netError(0, 'bad url: ' + url));
        return;
      }

      xhr.withCredentials = false;
      xhr.timeout = opts.timeout || 20000;

      if (opts.json !== undefined) {
        body = JSON.stringify(opts.json);
        try { xhr.setRequestHeader('Content-Type', 'application/json'); } catch (e) { /* relay sets it */ }
      } else if (typeof opts.body === 'string') {
        body = opts.body;
      }

      var headers = opts.headers || {};
      var names = Object.keys(headers);
      for (var i = 0; i < names.length; i++) {
        try { xhr.setRequestHeader(names[i], headers[names[i]]); } catch (e) { /* ignored by browsers */ }
      }

      xhr.onload = function () {
        var text = xhr.responseText || '';
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve({ status: xhr.status, text: text, url: url });
        } else {
          reject(netError(xhr.status, 'HTTP ' + xhr.status + ' from ' + url, {
            body: text.slice(0, 400)
          }));
        }
      };
      xhr.onerror = function () { reject(netError(0, 'network or CORS failure: ' + url)); };
      xhr.ontimeout = function () { reject(netError(0, 'timed out: ' + url)); };
      xhr.onabort = function () { reject(netError(0, 'aborted')); };

      try {
        xhr.send(body);
      } catch (e) {
        reject(netError(0, 'send failed: ' + (e && e.message)));
      }
    });
  }

  function relayBase(opts) {
    if (opts.relayBase !== undefined) { return opts.relayBase; }
    var settings = MH.data && MH.data.settings ? MH.data.settings() : {};
    return settings.relayBase || '';
  }

  function request(method, url, opts) {
    opts = opts || {};
    var base = relayBase(opts);
    var mode = opts.relay || 'auto';

    if (mode === 'always' && base) {
      return raw(method, relayUrl(base, url, method, opts), Object.assign({}, opts, {
        json: undefined,
        body: null
      }));
    }

    return raw(method, url, opts).catch(function (err) {
      if (mode === 'never' || !base || err.status !== 0) { throw err; }
      MH.log('relay: retrying ' + url + ' through ' + base);
      return raw(method, relayUrl(base, url, method, opts), Object.assign({}, opts, {
        json: undefined,
        body: null
      }));
    });
  }

  function parseJson(response) {
    try {
      return JSON.parse(response.text);
    } catch (e) {
      throw netError(response.status, 'not JSON: ' + MH.util.truncate(response.text, 120), {
        body: response.text.slice(0, 400)
      });
    }
  }

  MH.net = {
    request: request,

    getJson: function (url, opts) {
      return request('GET', url, opts).then(parseJson);
    },

    postJson: function (url, payload, opts) {
      var merged = Object.assign({}, opts || {});
      merged.json = payload;
      return request('POST', url, merged).then(parseJson);
    },

    getText: function (url, opts) {
      return request('GET', url, opts).then(function (response) { return response.text; });
    },

    getXml: function (url, opts) {
      return request('GET', url, opts).then(function (response) {
        var doc = MH.util.parseXml(response.text);
        if (!doc) {
          throw netError(response.status, 'not XML (check that this URL serves XML, not a login page)', {
            body: response.text.slice(0, 200)
          });
        }
        return doc;
      });
    },

    postForm: function (url, fields, opts) {
      var parts = [];
      var names = Object.keys(fields);
      for (var i = 0; i < names.length; i++) {
        parts.push(encodeURIComponent(names[i]) + '=' + encodeURIComponent(fields[names[i]]));
      }
      var merged = Object.assign({}, opts || {});
      merged.body = parts.join('&');
      merged.headers = Object.assign({ 'Content-Type': 'application/x-www-form-urlencoded' }, merged.headers || {});
      return request('POST', url, merged);
    },

    relayUrl: relayUrl
  };

})(window);
