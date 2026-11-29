# CORS relay

A packaged webOS app runs from `file://`, so its origin is opaque and every
request is a cross-origin request. Jellyfin and Plex answer with permissive CORS
headers and work directly. Many IPTV panels, M3U hosts and XMLTV guide servers
answer with no `Access-Control-Allow-Origin` at all, and those requests fail in
the TV's browser with status 0 — which looks exactly like "the server is down".

This worker is the smallest thing that fixes that. It is optional: leave the
relay field in Settings empty and the client only talks directly.

## Deploy (Cloudflare Workers, free tier)

1. Sign in to <https://dash.cloudflare.com> → Workers & Pages → Create.
2. Create a Worker, then edit it and paste the whole of `worker.js` over the
   starter code. Deploy.
3. Copy its address (`https://<name>.<account>.workers.dev`) into
   **Media Hub → Settings → CORS relay address**.

With Wrangler instead:

```sh
npm create cloudflare@latest media-hub-relay -- --type=hello-world
cp worker.js media-hub-relay/src/index.js
cd media-hub-relay && npx wrangler deploy
```

## What it does and does not do

- Forwards `GET` and `POST`, one target URL per request, with the headers the
  client asked for and `Access-Control-Allow-Origin: *` on the way back.
- Refuses anything that is not `http`/`https`, so it cannot be pointed at the
  filesystem or at `file://`.
- Logs nothing and stores nothing, but it does see the credentials those panels
  put in their URLs (`?username=…&password=…`). Host it yourself, on an account
  you control. Do not use somebody else's public relay with your panel login.
- It is a relay, not a proxy for DRM or a way around a paywall: it only fetches
  what the TV could have fetched itself if the server had sent the right header.

## Locking it down

If you would rather not run an open relay, add an allow-list of hosts at the top
of the worker:

```js
const ALLOWED = ['my-panel.example.com', 'epg.example.net'];
```

and reject targets whose `parsed.hostname` is not in it. That keeps the URL
useful for you and useless for anyone else who finds it.

## Other hosts

Anything that forwards a query string works; a 40-line Node/Express or Deno
equivalent is fine. The contract is only the four query parameters documented at
the top of `worker.js`.
