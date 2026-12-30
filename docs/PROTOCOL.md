# SlowPan protocol

The overlay is a pure renderer. It never opens a socket itself — a **transport
client** does that and re-dispatches each message as a `window` CustomEvent named
`svc:message`, with the parsed message as `event.detail`. The overlay listens for two
message types and ignores the rest.

> The wire schema is the contract. Breaking changes to it are a major version bump.

## Messages the overlay consumes

Both carry the same `kenburns` payload; `sync` is sent once on connect (state replay),
`kenburns:update` on every subsequent change.

```jsonc
{
  "type": "sync",            // or "kenburns:update"
  "kenburns": {
    "config": {
      "collection":  "sample",   // default collection name
      "durationMs":  8000,       // ms each image is shown (excl. crossfade)
      "transitionMs": 1500,      // ms crossfade
      "zoomMin":     1.0,
      "zoomMax":     1.25,
      "order":       "random"    // "random" | "sequential"
    },
    "collections": ["sample", "my-photos"],   // folder names (informational)
    "manifests": {
      "sample": [
        "/media/sample/01-slate.jpg",
        "/media/sample/02-violet.jpg"
      ],
      "my-photos": [ "/media/my-photos/a.jpg" ]
    }
  }
}
```

- **`manifests[name]`** is the ordered list of image URLs for that collection.
  - Bundled server URLs are same-origin paths (`/media/<coll>/<file>?v=<revision>`).
    Keep the revision when loading images. It changes when their contents change.
  - Streamer.bot: absolute URLs to SB's HTTP server (`http://127.0.0.1:7474/slowpan-media/<coll>/<file>`, per the action's `MEDIA_BASE`).
- The overlay uses the first nonempty list from an exact `?collection=<name>`
  pin, the configured collection, `sample` or the first playable name in sort
  order. The console warns about missing or empty selections.
- Use HTTP(S) image URLs from the page origin. For a separate local Streamer.bot
  mapping, set `window.__SB_MEDIA_BASE` to its loopback HTTP(S) origin before
  loading the scripts. A local file defaults to `http://127.0.0.1:7474`.
  The overlay rejects credentials in URLs and ignores malformed snapshots.
- The panel uses `collections` to list folders. Repeating a snapshot leaves
  the current playlist in place. Only an effective collection, order or image
  list change restarts it. Timing and zoom changes apply on the next slide.
- Hold is the time at full opacity. Starts are `durationMs + transitionMs`
  apart and motion lasts `durationMs + 2 × transitionMs`, including fade-out.

## Transports

Any transport that dispatches the above as `svc:message` works. Two ship:

| Transport | File | Feed |
|---|---|---|
| Bundled server | `overlay/panel-core.js` | connects to `ws(s)://<same-origin>`; server sends `sync` on connect, `kenburns:update` on change |
| Streamer.bot | `overlay/panel-client-sb.js` | subscribes to `General.Custom`; a C# action broadcasts the payload via `CPH.WebsocketBroadcastJson` |

The Streamer.bot client checks the exact instance name from the
[Hello message](https://docs.streamer.bot/api/websocket/guide/authentication)
before it sends [Subscribe and DoAction](https://docs.streamer.bot/api/websocket/requests).
It waits for a positive subscription reply before requesting Push, then a
positive action reply, a `General.Custom` update and a decoded image. An early
update waits for the action receipt. See [source settings](STREAMERBOT.md#3-add-the-browser-source).

Both clients retry closed sockets with ±25% jitter on a delay that starts at 2 s
and increases to a base of 15 s. Old sockets cannot dispatch data or trigger a
new request. Streamer.bot image requests pause on disconnection. A mismatched
instance clears the picture and playlist.

## Control messages (bundled server only)

Use the same host and port as the page. Browsers must send a matching HTTP
origin. Native clients may omit it. Messages are limited to 64 KiB. Send a
distinct `id` for each request (a safe integer or a string up to 128 characters).

```jsonc
{ "type": "setConfig", "id": "a", "config": { "durationMs": 6000 } }
{ "type": "rescan", "id": "b" }
{ "type": "setConfig:result", "id": "a", "ok": true, "reason": "" }
{ "type": "rescan:result", "id": "b", "ok": false, "reason": "Media folder unavailable." }
```

`setConfig` accepts only the six playback fields above. A failed edit leaves the
previous state in place. Only the sender receives the result, even for a no-op.
Legacy requests without an `id` receive `null`. A change in playback settings
or manifests also sends `kenburns:update` to all connected clients.

A `kenburns:error` event directs the operator to the action log. The overlay
never displays the supplied message. It keeps a usable image visible during
errors. After a full pass without a decoded image it retries after 2, 4, 8,
16 and then 30 seconds per pass until an image loads.

## Diagnostics

Load the overlay with `?sbdebug=1` (Streamer.bot transport) to log the connection and
message flow to the browser console.
