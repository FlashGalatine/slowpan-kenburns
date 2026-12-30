# Running SlowPan inside Streamer.bot

If you already run [Streamer.bot](https://streamer.bot/), you don't need the bundled
Node server — SB hosts the overlay + images and a small C# action supplies the image
list. Verified against Streamer.bot **1.0.4**.

## 1. Enable the two servers

Both live under Streamer.bot → **Servers/Clients**. (Screenshots are from Streamer.bot 1.0.4.)

### WebSocket Server

Use **Address** `127.0.0.1` and a dedicated local port (normally `8080`).
The raw client does not implement authentication. If the server advertises an
authentication challenge, keep its protection in place and use the bundled
Node server. Never put a password in a Browser Source URL.

### HTTP Server

Enable it (default **Port** `7474`), then under **Mappings** add two Path → Folder rows:

| Path | Folder |
|---|---|
| `slowpan-media` | `…\SlowPan\collections` |
| `slowpan-overlay` | `…\SlowPan\overlay` |

`slowpan-media` must match `MEDIA_BASE` in the action; `slowpan-overlay` serves the HTML
and `panel-client-sb.js` (they live in the same folder, so the relative include resolves).

The prefixes are namespaced so SlowPan coexists with sibling Streamer.bot components
sharing the same HTTP server. Any names work — just keep the map, `MEDIA_BASE`, and the
Browser Source URL consistent. Existing installs using the older `media`/`overlay` names
keep working; to migrate, rename both maps, update `MEDIA_BASE` in the action
(re-Compile), and update the OBS source URL together.

**Filenames on 1.0.7.** Keep `STREAMERBOT_HTTP` enabled for Streamer.bot
mappings. The updated Push preserves literal plus and percent characters
through the server’s second decoding step. Older actions can select a file
with spaces instead of plus signs. For a different HTTP host that decodes
paths only once, set this flag to `false`. Test the actual picture.

![Streamer.bot HTTP Server settings — Port 7474 with Mappings (screenshot shows the older un-namespaced names media/overlay)](2HTTPServer.png)

## 2. Create the queue and action

Create one **blocking** action queue called `SlowPan` for this installation.
Assign `Kenburns Push` and any collection switch to it. This serializes scans
and switches so an earlier scan cannot finish after a switch and put the old
collection back on screen. Check existing actions too when upgrading.

In a separate Streamer.bot 1.0.7 test with Tally, overlapping runs of the
same action mixed arguments in 25 of 25 trials on the Default queue and
0 of 25 on a blocking queue. Verify your own queue off air with two sources.

Actions → Right Click on Actions list → "Add" named **exactly** `Kenburns Push` (the name matters — the overlay
does `DoAction { name: "Kenburns Push" }` on connect to pull current state).

![Streamer.bot Edit Action dialog — Name set to "Kenburns Push", Enabled](3NewAction.png)

And then, Right Click on Sub-Actions list → "Add" → **Core → C# → Execute C# Code**, paste [`../streamerbot/kenburns-push.cs`](../streamerbot/kenburns-push.cs),
edit `ROOT` and `MEDIA_BASE` at the top, then **Compile** and **Save**.
Confirm the action is enabled and assigned to the blocking queue.

![Streamer.bot Execute C# Code sub-action — the Compiling Log shows "Compiled successfully!"](5Compile.png)

Optional persisted global variables override the defaults:
`kenburns.collection`, `kenburns.durationMs`, `kenburns.transitionMs`,
`kenburns.zoomMin`, `kenburns.zoomMax`, `kenburns.order`.

## 3. Add the Browser Source

```
http://127.0.0.1:7474/slowpan-overlay/kenburns-slideshow.html?transport=sb&sbinstance=Studio%20A
```

**Required on upgrade.** Give each installation a unique instance name. Replace
`Studio%20A` with that exact name, URL-encoded. SlowPan compares it with
`Hello.info.name` before subscribing or requesting a push. Cloned installations
can share an ID. An image collection pin cannot distinguish them. If two bot
names are indistinguishable, keep their HTTP and WebSocket endpoints separate
or leave the shared setup disabled. This check provides no authentication.

- `sbport` accepts decimal digits from 1 to 65535 and uses loopback. The
  HTTP port in the page URL is separate. For a custom path set
  `window.__SB_WS_URL` to a local WS(S) URL before the transport loads.
- `window.__SB_INSTANCE` can pin the name in the local overlay file instead.
  A conflicting URL setting stops the connection.
- `Kenburns Push` is the default action. To rename it, set
  `window.__SB_SYNC_ACTION` before the transport loads. An empty string
  enables listening only. An optional `sbaction` query must match the configured
  name. A URL cannot select a different action.

Verify that the selected instance serves the page and an image. The success
reply to `DoAction` confirms that the request was queued. Check for the
`kenburns:update` broadcast and a visible image before putting the source on air.

## Switching collections live

Create an optional action called **Kenburns Set Collection**. In the same
blocking queue as Push, add **Execute C# Code**, paste this snippet, compile
and save. It reads the string argument `value` and runs Push immediately in
the current queue. No chat command or trigger is needed.

- For a fixed selection, add **Set Argument** before the C# and set `value` to
  the exact folder name. Remove that step when using a caller-supplied value.
- For a dynamic selection, send an explicit argument with `DoAction`.

```json
{"request":"DoAction","id":"change-1","action":{"name":"Kenburns Set Collection"},"args":{"value":"my-photos"}}
```

```csharp
public class CPHInline {
  public bool Execute() {
    string coll;
    if (!CPH.TryGetArg("value", out coll) || string.IsNullOrWhiteSpace(coll)) {
      CPH.LogWarn("[Kenburns Set Collection] Supply a folder name in value.");
      return false;
    }
    CPH.SetGlobalVar("kenburns.collection", coll.Trim(), true);
    return CPH.RunAction("Kenburns Push", true);
  }
}
```

Push reads a named argument first, then its persisted global, then the
default. The switch remembers the requested folder. When it is unavailable
or empty, Push logs a warning and selects a nonempty `sample` or the first
playable folder for this broadcast. Push again when the folder returns.
A missing root produces a safe error. Inspect the local log for the path.

[RunAction with immediate execution](https://docs.streamer.bot/api/csharp/methods/core/actions/run-action)
keeps the nested Push inside the current queue. Check that the broadcast
arrives and the picture changes before relying on a switch.

## Troubleshooting

Append `&sbdebug=1` to the configured URL and watch the browser console.

| Last log line | Cause | Fix |
|---|---|---|
| Offline or missing Hello | Server unavailable | Check the loopback address and `sbport` |
| Wrong instance | Another profile owns the port | Check the exact name before switching profiles |
| Subscription refused or timed out | No Custom event subscription | Confirm server permissions and reconnect |
| Action rejected or no action reply | Push missing or unavailable | Verify the enabled name, compile and save |
| Default queue | Overlapping actions may mix arguments | Use the dedicated blocking queue |
| Push queued but no update | No matching broadcast | Review the Push action log and queue |
| No decoded image | Missing or unreadable media | Match the HTTP mapping to `ROOT` and `MEDIA_BASE` |

Two Streamer.bot compile gotchas the action already works around: SB's C# host
references **neither `Newtonsoft.Json` nor `System.Uri`** — using either fails to compile
(and the action then runs but broadcasts nothing). This action hand-writes its JSON and
percent-encodes with a built-in helper, so it needs no added references.
