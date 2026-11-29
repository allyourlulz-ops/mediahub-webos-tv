/**
 * Media Hub CORS relay.
 *
 * A packaged webOS app runs from file:// with an opaque origin, and many IPTV
 * panels, M3U hosts and guide servers send no Access-Control-Allow-Origin
 * header. Deploy this small worker yourself and put its address in
 * Settings -> CORS relay. The client keeps using it only for requests that
 * failed directly, so Plex and Jellyfin never touch it.
 *
 * It forwards GET and POST to one target per request:
 *   ?url=<target>          the URL to fetch (http or https only)
 *   &m=<METHOD>            optional, default GET
 *   &b=<body>              optional, JSON or form body
 *   &h=<Name: Value>       repeatable request headers
 *
 * Nothing is logged, nothing is stored. It does see the credentials that travel
 * in those URLs, which is why you host it yourself.
 */
export default {
  async fetch(request) {
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Max-Age': '86400'
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const incoming = new URL(request.url);
    const target = incoming.searchParams.get('url');
    if (!target) {
      return new Response('Media Hub relay: pass ?url=<https target>', {
        status: 400,
        headers: cors
      });
    }

    let parsed;
    try {
      parsed = new URL(target);
    } catch (e) {
      return new Response('Media Hub relay: bad url', { status: 400, headers: cors });
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return new Response('Media Hub relay: http and https only', { status: 400, headers: cors });
    }

    const headers = new Headers();
    for (const raw of incoming.searchParams.getAll('h')) {
      const split = raw.indexOf(':');
      if (split > 0) {
        headers.set(raw.slice(0, split).trim(), raw.slice(split + 1).trim());
      }
    }

    const method = (incoming.searchParams.get('m') || 'GET').toUpperCase();
    const body = incoming.searchParams.get('b');
    const init = { method, headers, redirect: 'follow' };
    if (body && method !== 'GET' && method !== 'HEAD') {
      init.body = body;
    }

    let upstream;
    try {
      upstream = await fetch(parsed.toString(), init);
    } catch (e) {
      return new Response('Media Hub relay: upstream failed: ' + e.message, {
        status: 502,
        headers: cors
      });
    }

    const out = new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: upstream.headers
    });
    for (const [key, value] of Object.entries(cors)) {
      out.headers.set(key, value);
    }
    return out;
  }
};
