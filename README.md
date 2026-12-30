# SlowPan

SlowPan turns folders of images into a full-screen Ken Burns slideshow for
an OBS Browser Source. Each image pans and zooms through both crossfades.
Try it with the six included [CC0 backdrops](collections/sample/README.md).

![SlowPan demo showing motion and crossfades between abstract backdrops](docs/demo.gif)

## Choose a setup

| If you want to… | Use | Change pictures with |
| --- | --- | --- |
| Preview images, adjust settings in a browser and watch a folder for changes | [A · Bundled server](#option-a--bundled-server) | Control panel or `config.json` |
| Run an existing Streamer.bot setup without Node | [B · Streamer.bot](#option-b--streamerbot) | Persisted globals, a switch action and Push |

Download and extract the source ZIP for the version you want, or run

```sh
git clone https://github.com/FlashGalatine/slowpan-kenburns.git
cd slowpan-kenburns
```

Choose one setup per source. In OBS, add a **Browser Source**, turn off
**Local file**, paste the URL for that setup and set the width and height
to your canvas size, for example 1920 × 1080. Check it in preview first.

> **Upgrading?** Back up your images, settings, source URLs and any pasted
> actions. For A, refresh dependencies before restarting. For B, update
> the instance name in every URL and re-paste the actions. In both modes
> the default interval between slide starts is now **9.5 seconds**.

## Option A — bundled server

Install [Node.js](https://nodejs.org/) **20 or later**. In the project folder run

```sh
npm ci --omit=dev
npm start
```

Keep the server running. Use its printed addresses. At the defaults, open
[the panel](http://127.0.0.1:7090/control.html) in your browser and use
`http://127.0.0.1:7090/kenburns-slideshow.html` in OBS. You should see the
`sample` collection. The panel preview is a separate player, so two sources
may be on different slides.

**Launchers.** On Windows, double-click [start.bat](start.bat). On macOS
or Linux, run `bash start.sh`. Both run `npm install` only if `node_modules`
is absent and copy the example to `config.json` if that file is missing.
The direct `npm start` command can start with built-in defaults.

**Upgrades.** Stop the server, update the project files including
`package-lock.json` and keep your local configuration and media. Run
`npm ci --omit=dev` before starting the server or launcher again.
An existing `node_modules` folder can otherwise leave an old dependency in use.

### Change the picture

Choose a collection and playback settings in the panel. **Apply** sends the
fields you changed, with both zoom limits together. Other controls follow
updates from other panels. Press **Esc** to undo the focused edit. **Rescan
folders** checks media immediately. Wait for confirmation of either operation.
A timeout after two seconds leaves the result uncertain. Check the settings
before retrying. If Copy fails, copy the selected URL manually.

![Bundled panel with a sample preview, collection picker, playback controls and source URLs on a test port](docs/control-panel.png)

### Configuration (bundled server)

To edit settings by hand, copy [config.example.json](config.example.json) to
`config.json` if needed. The server watches playback and media changes.
Restart after changing listener settings or environment variables.

| Setting | Default | Meaning |
| --- | --- | --- |
| `mediaDir` | `./collections` | Folder containing one subfolder per collection |
| `collection` | `sample` | Default folder name, matched exactly |
| `order` | `random` | Shuffled passes or `sequential` filename order |
| `durationMs` | `8000` | Hold at full opacity, 2000–30000 ms |
| `transitionMs` | `1500` | Crossfade, 200–5000 ms |
| `zoomMin` / `zoomMax` | `1` / `1.25` | Minimum 1–2, maximum from the minimum to 2.5 |
| `host` / `port` | `127.0.0.1` / `7090` | One address for HTTP and WebSocket. Use port 1–65535. |
| `allowLan` / `allowedHosts` | `false` / `[]` | Explicit opt-in and exact server names or IPs for a trusted LAN |

`SLOWPAN_CONFIG` selects another settings file. Relative paths for that
file and `mediaDir` resolve from the project folder. `SLOWPAN_HOST` and
`SLOWPAN_PORT` override the file's listener values. Keep your custom
settings file outside version control.

**Access.** Keep the server on loopback. It has no login. Anyone who can
reach it and supply accepted headers can read the media and edit playback.
The server checks HTTP `Host` and any supplied `Origin` to reject unexpected
addresses and cross-origin browser requests. Native clients can omit Origin.
A non-loopback bind, including an environment override, requires
`"allowLan": true` and a nonempty list such as `"allowedHosts": ["studio.local"]`.
Use the exact name clients put in the URL, without a scheme, port or wildcard.
Limit network access separately. See the [client rules](docs/PROTOCOL.md#bundled-server).

## Option B — Streamer.bot

Use the [Streamer.bot setup guide](docs/STREAMERBOT.md) for the full steps.
The panel, live `config.json` and file watchers belong to Option A only.

1. Confirm a unique instance name and the loopback WebSocket and HTTP
   servers. If the socket requires authentication, keep that protection
   and use Option A. This transport cannot answer a challenge.
2. Map `slowpan-media` to the collections folder and `slowpan-overlay`
   to the `overlay` folder.
3. Create a **blocking** queue named `SlowPan`. Create `Kenburns Push` in
   that queue, paste [the C#](streamerbot/kenburns-push.cs), edit `ROOT`
   and `MEDIA_BASE`, compile and save. Keep the optional
   [Kenburns Set Collection](docs/STREAMERBOT.md#switching-collections-live)
   action in the same queue so a simultaneous scan cannot undo a switch.
4. Use the URL below. Replace `Studio%20A` with the exact URL-encoded
   instance name, including on existing sources. For a different WebSocket
   port, append it to the URL, for example `&sbport=9090`.

```text
http://127.0.0.1:7474/slowpan-overlay/kenburns-slideshow.html?transport=sb&sbinstance=Studio%20A
```

Set `kenburns.collection` or another persisted `kenburns.*` global and run
**Kenburns Push** after changing settings or files. Push rescans and broadcasts
to the connected sources. A queued action still needs an update and a decoded
picture. Use different instance names for bots that share a port.

## Images and timing

Put each set in its own folder, for example `collections/my-photos/01.jpg`.
Use regular JPG, JPEG, PNG, GIF, WebP or AVIF files directly inside that
folder. Support also depends on the browser decoder. Zero-pad filenames
for sequential playback. Nested folders and individual linked files are
skipped. A collection folder can be a directory link or Windows junction.
Link only targets you intend to serve.

- **A** watches the media tree and checks for a missing or replaced root
  every five seconds. Linked collections and failed file watchers use
  ten-second polling. Rescan to check sooner.
- **B** rescans on Push. Verify the HTTP mapping can read each linked
  target. When replacing an image, a new filename avoids stale browser caches.
- **Pin one source** by appending `?collection=my-photos` in A or
  `&collection=my-photos` in B. Match the exact folder name and URL-encode
  it. Missing or empty pins use the default. If the default has no entries,
  SlowPan tries `sample`, then the first nonempty folder in sorted order.
  A collection pin and an instance name serve different purposes.

**Hold** starts when the incoming slide reaches full opacity. With 8 s Hold
and 1.5 s Crossfade, slides start 9.5 s apart and each moves for 11 s.
For the old 8 s cadence with the same fade, set Hold to 6.5 s.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Address in use or connection refused | Check the startup log, host and port overrides, then use the printed URL. |
| HTTP 403 or refused WebSocket | Open the panel from the server itself. Check the exact address, port and allowed host. |
| Apply fails after a file edit | Repair the JSON and field types. During a bad edit the server keeps the last good settings. It leaves the damaged file intact. |
| No playable collection | Check the folder structure, name and extensions. Rescan in A or run Push in B. |
| Images unavailable | Open one actual image URL. Check access, mapping and browser decoding. The player retries and keeps a usable picture during failures. |
| Action, queue or instance warning | See [Streamer.bot troubleshooting](docs/STREAMERBOT.md#troubleshooting). Verify the active bot before displaying the source. |

## Testing

For development, run `npm ci` with dev dependencies, then `npm test`.
This runs 13 smoke checks, 22 server tests and 31 browser tests. The browser
suite uses isolated loopback endpoints and a mock Streamer.bot. It needs
an installed Chromium browser. On Windows the harness looks for Edge then
Chrome. Set `SLOWPAN_BROWSER` to `msedge`, `chrome` or a full executable path
to select one. The test dependency supplies the driver only.

On 64-bit Windows with the .NET Framework 4.x compiler, also run
`npm run verify:cs` for nine checks of the pasted action and switch against
a stand-in for Streamer.bot. Run `npm audit` and `npm audit --omit=dev` to
check both dependency sets.

The oldest renderer checked here was Chromium 150.0.7871.287 in portable
OBS 33.0.3. The automated browser suite ran in Edge 159 on Windows.
See [off-air results](docs/ACCEPTANCE.md) for the separate Streamer.bot
1.0.7 trials, [protocol](docs/PROTOCOL.md) for client details and the
[remediation plan](docs/REMEDIATION-PLAN.md) for the installation checklist.

## Images and licensing

The code is [MIT licensed](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md).
Use images you have permission to display. Git ignores new personal files
under `collections/`. Replacing a tracked sample changes a tracked file,
so keep personal media in a separate collection. Review the files before
sharing any folder or archive.

## Author & support

Built by **Ashe "Flash" Galatine**.

- Email — [AsheJunius@gmail.com](mailto:AsheJunius@gmail.com)
- X — [@FlashGalatine](https://x.com/FlashGalatine) · BlueSky — [@projectgalatine.com](https://bsky.app/profile/projectgalatine.com)
- Twitch — [FlashGalatine](https://www.twitch.tv/FlashGalatine) · Discord — [Project Galatine](https://discord.gg/K6pRfSvu2Q)

If SlowPan saves you some setup time, support is genuinely appreciated:

- Patreon — [ProjectGalatine](https://www.patreon.com/ProjectGalatine)
- CashApp — [$ProjectGalatine](https://cash.app/$ProjectGalatine)
