# Running SlowPan inside Streamer.bot

[Streamer.bot](https://streamer.bot/) serves the page and images. A C# action
scans the folders and sends playback settings. This mode uses persisted
globals and Push. The Node control panel, `config.json` and file watchers
are unavailable here. Use the [bundled server](../README.md#option-a--bundled-server)
if you want those controls.

The [off-air checks](ACCEPTANCE.md) used two isolated Streamer.bot **1.0.7**
copies. The **1.0.4** screenshots below show older dialogs. Follow the text
for current mapping names, actions and queue settings.

**On upgrade**, save copies of your old mappings, actions, queue assignments,
globals and Browser Source settings. Update the overlay files, re-paste Push
and the optional switch, compile and save both, then add the instance name
to existing URLs. Test each installation independently before using it on air.

## 1. Enable the two servers

In **Servers/Clients**, check the addresses and ports before starting
either server. Use loopback for both. Only map folders intended for serving.

### WebSocket Server

Use **Address** `127.0.0.1`, a dedicated local port (normally `8080`)
and endpoint `/`. Check the exact instance name you will use below.
Authentication was off by default in the clean 1.0.7 test copies.
Local clients on an unprotected socket can request other actions too.
The SlowPan client cannot answer an authentication challenge. Keep existing
protection in place and use the bundled server if a challenge is present.
Never put a password in a Browser Source URL.

### HTTP Server

Use **Address** `127.0.0.1` and **Port** `7474` or another free HTTP port.
Under **Mappings** add these two rows.

| Path | Folder |
|---|---|
| `slowpan-media` | `…\SlowPan\collections` |
| `slowpan-overlay` | `…\SlowPan\overlay` |

Start the servers. Open `/slowpan-overlay/kenburns-slideshow.html`,
`/slowpan-overlay/panel-client-sb.js` and `/slowpan-media/sample/01-slate.jpg`
on the HTTP server. Check for the expected page, JavaScript and picture.
The page needs the instance parameter in step 3 for playback. Keep the
overlay files together. The media mapping and `ROOT` must refer to the same
directory. Avoid mapping the entire project or settings directory.

If you already use the short names `media` and `overlay` in the old screenshot,
keep them consistent with `MEDIA_BASE` and the source URL. When renaming,
change the mappings, recompile the action and update the URL together.

**Filenames on 1.0.7.** Keep `STREAMERBOT_HTTP` enabled for Streamer.bot
mappings. The updated Push preserves literal plus and percent characters
through the server’s second decoding step. Older actions can select a file
with spaces instead of plus signs. For a different HTTP host that decodes
paths only once, set this flag to `false`. Test the actual picture.

![Older HTTP Server dialog with redacted paths and the historical media and overlay mappings](2HTTPServer.png)

## 2. Create the queue and action

Create one **blocking** action queue called `SlowPan` for this installation.
Assign `Kenburns Push` and any collection switch to it. This serializes scans
and switches so an earlier scan cannot finish after a switch and put the old
collection back on screen. Check existing actions too when upgrading.

1. In **Actions & Queues → Actions**, add an enabled action named exactly
   `Kenburns Push`. Select `SlowPan` as its queue and leave **Concurrent** off.
2. Under **Sub-Actions**, add **Core → C# → Execute C# Code** and paste the
   entire [Push source](../streamerbot/kenburns-push.cs).
3. Change `ROOT` to the absolute path of the folder that contains the
   collections. Set `MEDIA_BASE` to the media URL with the correct port
   and mapping, for example `http://127.0.0.1:7474/slowpan-media`.
   Omit the trailing slash.
4. **Compile** and check the log for success. **Save** the sub-action and
   action, then save the Streamer.bot configuration. No added assembly
   references or chat triggers are needed.

![Older Execute C# Code dialog showing the Compile and Save controls and a successful compile log](5Compile.png)

Optional persisted string globals override the defaults. Use
`kenburns.collection`, `kenburns.durationMs`, `kenburns.transitionMs`,
`kenburns.zoomMin`, `kenburns.zoomMax` and `kenburns.order`.
Use plain integers for milliseconds (`8000`), a decimal point for zoom
(`1.25`) and `random` or `sequential` for order. The
[playback ranges](PROTOCOL.md#commands-and-replies) match the Node server.
Invalid numbers log a warning and use defaults. Run **Kenburns Push**
after editing a global or changing files. Keep Hold at `8000` for
9.5 seconds between slide starts with a 1.5-second fade.

## 3. Add the Browser Source

In OBS, leave **Local file** off and set the Browser Source size to match
the canvas. Start with the HTTP URL below.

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
  name. A URL cannot select a different action. If you rename Push, update
  the switch's `RunAction` call too.
- For a separate source, append `&collection=my-photos` to pin an exact
  folder. Use URL encoding for spaces and special characters. A missing or
  empty pin falls back to the effective default.

Verify that the selected instance owns both endpoints. After checking Hello,
the client subscribes to `General.Custom` and waits for acceptance before
requesting Push. A successful `DoAction` reply confirms queueing. Check for a
`kenburns:update` broadcast and a visible image before putting the source
on air.

### Switching instances on shared ports

Keep a separate Browser Source URL for each instance. Stop the first bot
before starting the next. When the socket closes, SlowPan immediately clears
both image layers, even during a fade. A visible source shows a status hint
while it reconnects. If the new server misses the five-second Hello deadline,
SlowPan retries automatically.

Only the source matching the active bot can resume. The other shows a
wrong-instance hint and sends no requests. Check the matching source in
preview before taking it on air. To rehearse, keep both sources visible in
preview, switch bots and switch back without refreshing either source.

## Switching collections live

Create an optional action called **Kenburns Set Collection**. In the same
blocking queue as Push, add **Execute C# Code**, paste this snippet, compile
and save. It reads the string argument `value` and runs Push immediately in
the current queue. No chat command or trigger is needed.

- For a fixed selection, add [Set Argument](https://docs.streamer.bot/api/sub-actions/core/arguments/set-argument)
  before the C#. Use `value` as the variable name, without percent signs.
  Set its value to the exact folder name and turn off **Auto Type** to keep
  it as text. Remove this step when using a caller-supplied value.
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
Use the Streamer.bot action log for folder paths and field warnings.

| Symptom | Likely cause | Fix |
|---|---|---|
| Offline or missing Hello | Server starting or unavailable | SlowPan retries automatically. If it persists, check the loopback address and `sbport`. |
| Wrong instance | Another profile owns the port | Check the exact name before switching profiles |
| Authentication requires another transport | The server offered a challenge | Keep authentication in place and use the bundled Node option. |
| Subscription refused or timed out | No Custom event subscription | Confirm server permissions and reconnect |
| Action rejected or no action reply | Push missing or unavailable | Verify the enabled name, compile and save |
| Default queue | Overlapping actions may mix arguments | Use the dedicated blocking queue |
| Push queued but no update | No matching broadcast | Review the Push action log and queue |
| No decoded image | Missing or unreadable media | Match the HTTP mapping to `ROOT` and `MEDIA_BASE` |
| Images unavailable | Missing files or bad mapping | Open an image directly. Check the actual pixels for similar names. The player retries automatically. |
| Check the slideshow action and media folder | Push reported `kenburns:error` | Check the local log, restore the root and run Push again. |
| No playable collection | All lists are empty | Add a supported file directly inside a collection and run Push. |
| No change after switching | A source is pinned, `value` is missing or the folder is empty | Check the URL, argument, saved selection and Push log. |

For a rehearsal, connect two sources, switch collections and reconnect.
Confirm the unpinned source follows the final switch and the pinned one
keeps its own selection. If a check fails, restore the saved files, mappings,
actions, globals, queue and source settings together before the next show.
