# SlowPan protocol

A transport client sends parsed messages to the renderer as
`window` events named `svc:message`. Read the message from `event.detail`.
Send a complete snapshot for every state message. A breaking wire change
requires a major version bump.

| Message | Producer | When |
| --- | --- | --- |
| `sync` | Bundled Node server only | Once when a WebSocket connects, including on reconnect |
| `kenburns:update` | Node or Streamer.bot | Node broadcasts when the effective snapshot changes. Streamer.bot broadcasts on each successful Push, even if nothing changed. |
| `kenburns:error` | Streamer.bot | Push cannot read the root or complete the scan. See the local action log. |

## Snapshot

```json
{
  "type": "sync",
  "kenburns": {
    "config": {
      "collection": "sample",
      "durationMs": 8000,
      "transitionMs": 1500,
      "zoomMin": 1,
      "zoomMax": 1.25,
      "order": "random"
    },
    "collections": ["my-photos", "sample"],
    "manifests": {
      "my-photos": [],
      "sample": ["/media/sample/01-slate.jpg?v=423df6f64d8885f66bf37a0a"]
    }
  }
}
```

`collections` supplies the Node panel picker. It can include empty folders.
Each `manifests` entry is a filename-sorted array of image URLs. The renderer
uses those lists to select a picture. It tries an exact `collection` URL pin,
the effective default, `sample`, then the first nonempty folder in sorted order.
An empty selection and no images leave the player waiting for an update.

- Node serves `/media/<folder>/<filename>?v=<revision>`. Retain the revision.
  It changes with the file contents. A timestamp change alone can trigger a
  scan without changing the snapshot.
- Streamer.bot sends absolute URLs under the configured `MEDIA_BASE`, such as
  `http://127.0.0.1:7474/slowpan-media/sample/01-slate.jpg`. Use the URLs
  as received. An additional decode can change the file selected.
- The renderer accepts HTTP(S) images on the page origin without embedded
  credentials. To use a separate local mapping with Streamer.bot, set
  `window.__SB_MEDIA_BASE` to the loopback HTTP(S) origin before the scripts
  load. A file-based source defaults to `http://127.0.0.1:7474`.
- A changed effective collection, ordered URL list or order starts a new
  playlist. Duplicate snapshots, a second source joining and unrelated edits
  preserve the sequence. Zoom and timing edits apply on the next slide.
  With images ready, starts are `durationMs + transitionMs` apart and
  motion lasts `durationMs + 2 × transitionMs`. Hold starts at full opacity.

## Bundled server

`overlay/panel-core.js` uses the page's host and port. The server checks
both HTTP requests and WebSocket handshakes. An accepted `Host` includes
the listening port (optional on port 80) and uses `127.0.0.1`, `localhost`
or `[::1]`. A non-loopback bind needs `allowLan: true` and additional
`allowedHosts` entries without schemes, ports or wildcards. List the
server names clients use. For IPv6, put the unbracketed address in the
configuration. A supplied `Origin` must be HTTP and match that request's
host and port. Duplicate Host or Origin headers are refused.

This protects against unexpected browser origins. A native program can omit
Origin or supply its own headers. Restrict access to trusted clients.
The control page checks `HEAD /health` for `X-SlowPan-Panel: 1` before opening
its socket and preview. It requires the bundled server.

### Commands and replies

Send JSON text frames up to **64 KiB** on the Node socket. Use a distinct
`id` per request, either a safe integer or a string up to 128 characters.
Omitted IDs receive `null`. Binary messages, malformed JSON, unknown commands
and invalid IDs are ignored. Oversized messages close the connection.

```json
{"type":"setConfig","id":"edit-1","config":{"durationMs":6500,"order":"sequential"}}
```

Only these six fields can appear in a nonempty `config` patch. Unrecognized
keys, invalid types or invalid strings reject the whole edit. The server
clamps finite numbers to the ranges below.

| Field | Accepted value |
| --- | --- |
| `collection` | One nonempty folder name, no surrounding whitespace, trailing dot, control characters, slash, backslash or colon |
| `durationMs` | 2000–30000 ms |
| `transitionMs` | 200–5000 ms |
| `zoomMin` | 1–2 |
| `zoomMax` | Effective `zoomMin` through 2.5 |
| `order` | `random` or `sequential` |

Send both zoom limits together when editing the range. Listener and media
paths are file settings only. The server rereads the file before writing,
serializes edits and scans, and replaces a valid file atomically. A damaged
file blocks saves until repaired. A valid but unavailable collection name
can be saved while a fallback plays.

```json
{"type":"setConfig:result","id":"edit-1","ok":true,"reason":""}
```

```json
{"type":"rescan","id":"scan-1"}
```

```json
{"type":"rescan:result","id":"scan-1","ok":false,"reason":"Media folder unavailable."}
```

Match `type` and `id` on the requesting connection. Only the sender gets a
result, including for a no-op. `ok` reports the operation's outcome.
`reason` explains a rejection. A changed snapshot may reach all clients
before the reply. An unchanged rescan returns a result without replaying
the slideshow. If the root is unavailable a failed rescan can also publish
an empty inventory. The panel reports an unconfirmed operation after two
seconds. Read current state before deciding whether to retry.

## Streamer.bot

`overlay/panel-client-sb.js` uses the [configured local
endpoint](STREAMERBOT.md#3-add-the-browser-source). It does not implement
Node commands or receive a Node `sync`. The client follows this sequence.

1. Verify the exact instance name in
   [Hello](https://docs.streamer.bot/api/websocket/guide/authentication)
   within 5 s of starting the connection. If no Hello arrives, the client
   retires the socket and retries with backoff. A mismatch or authentication
   challenge clears images and blocks requests on that connection.
   Instance selection does not authenticate a client.
2. [Subscribe](https://docs.streamer.bot/api/websocket/requests) to
   `General.Custom` and wait up to 4 s for a successful reply.
3. Request `Kenburns Push` with `DoAction` and wait up to 5 s for its
   receipt. A positive receipt confirms queueing. In listen-only mode, skip
   this request and wait for an external Push.
4. Expect an update within 8 s. A Custom event's `data` may be the object or
   JSON text. The latest early event waits for the action receipt. The wire
   format has no per-request ID on broadcasts. A second source can trigger
   the same state for all subscribers.
5. Allow 10 s for the renderer to confirm the delivered snapshot with a
   decoded picture. A queued action alone never completes the check. After
   an update or decode timeout the subscription stays open for recovery.

For a refused or timed-out subscription, fix the cause and reconnect.
Use `&sbdebug=1` for console diagnostics. A failed Push can send

```json
{"type":"kenburns:error","message":"Check the media folder and action log."}
```

The player shows a generic hint when blank. It never displays the supplied
error string. A failed folder is skipped when the rest of the scan succeeds.

## Recovery

Both transports retry closed sockets with ±25% jitter. The initial base delay
is 2 s and grows to 15 s. Old sockets cannot dispatch state. On a Streamer.bot
disconnect, the player cancels both layers' motion and fades, clears their
images and ignores pending decodes. A matching instance can resume the same
playlist at its next slide after a fresh update. A wrong instance discards
the playlist. Only a fresh decode can confirm a reconnect.

Malformed settings leave the previous state intact. Invalid image URLs are
filtered. The player skips undecodable images and keeps the last usable
picture during media failure. After a full failed pass it waits 2, 4, 8,
16 and then 30 seconds between attempts. A successful decode resets the delay.
