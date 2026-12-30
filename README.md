# SlowPan

A theme-agnostic **Ken Burns slideshow** background for OBS, Streamlabs Desktop,
XSplit — any streaming app with a browser source. Point it at a folder of images and it
plays them full-screen with a slow, randomized documentary-style zoom-and-pan plus
crossfades — the effect OBS's built-in Image Slide Show source doesn't do.

![SlowPan playing a full-screen slideshow with the slow Ken Burns zoom-and-pan and crossfades between images](docs/demo.gif)

- **Bring your own images.** Drop image folders in; nothing is baked in.
- **Two ways to run it** — a tiny bundled server, or inside [Streamer.bot](https://streamer.bot/).
  The overlay is identical; only the data feed differs.
- **Browser support.** The oldest browser tested with this revision is headless
  Microsoft Edge 159.0.4402.78 on Windows. Check your own streaming app in
  preview before going live. A browser engine version alone does not verify playback.
- **No accounts, no upstream APIs, no telemetry.** Local only.
- MIT licensed. Ships with a handful of CC0 sample backdrops so it works on first run.

> The name is a working title — rename it freely; it appears only in `package.json`,
> this README, and the browser-source URL path.

---

## First: get the code

Either

```
git clone https://github.com/FlashGalatine/slowpan-kenburns.git
```

or click **<> Code → Download ZIP** on the repo page and extract it. Both
options below run from that folder.

> Before going on air, review the [known issues and off-air checks](docs/REMEDIATION-PLAN.md).
> Keep the bundled server on loopback. If you switch Streamer.bot profiles, verify
> which instance serves the source and its images before showing it in OBS.

## Option A — bundled server (no Streamer.bot needed)

Requires [Node.js](https://nodejs.org/) 20 or later.

```
npm ci --omit=dev
npm start
```

Then add a **Browser Source** (OBS/Streamlabs; XSplit: *Webpage*) pointing at the URL it prints (default
`http://127.0.0.1:7090/kenburns-slideshow.html`), sized to your canvas (e.g.
1920×1080). That's it — you'll see the bundled `sample` collection panning.

**Tune it live** at the control panel URL printed by the bundled server
(normally `http://127.0.0.1:7090/control.html`). Apply sends your edited fields
only. The zoom limits travel together. Other controls reflect live edits from
other panels. Press Esc to undo the focused change. Wait for confirmation
before assuming a save or rescan worked. If confirmation times out, check the
settings before retrying. If Copy fails, copy the selected text manually.
The panel and live preview require the bundled server.

![The SlowPan control panel — live output preview, collection picker with image counts, Random/Sequential toggle, hold / crossfade / zoom sliders, and copyable OBS Browser Source URLs](docs/control-panel.png)

**Windows:** double-click [`start.bat`](start.bat) instead (it installs deps and
copies the config on first run). macOS/Linux: [`start.sh`](start.sh).

**Upgrading an existing copy** requires a dependency refresh. Stop the server,
keep your `config.json` and images, and update the project files including
`package-lock.json`. Run `npm ci --omit=dev` in that folder before restarting.
Both launchers skip installation if `node_modules` already exists. Use `npm ci`
instead when developing or running the full tests.

### Add your own images

Create a sub-folder under `collections/` and drop images in:

```
collections/
  sample/        <- bundled CC0 backdrops
  my-photos/     <- your folder (jpg / png / webp / gif / avif)
```

Set `"collection": "my-photos"` in `config.json` (see below), or point one source at
it with `?collection=my-photos` on the URL. The server watches the folder — new images
appear live, no restart.

---

## Option B — Streamer.bot

If you already run Streamer.bot, you don't need the bundled server at all. Streamer.bot
hosts the overlay + images and a small C# action supplies the image list. Full steps in
**[docs/STREAMERBOT.md](docs/STREAMERBOT.md)** — in short:

1. Check the instance name and its loopback **WebSocket Server** (`:8080`)
   and **HTTP Server** (`:7474`). If the socket requires authentication,
   keep it protected and use the bundled server instead.
2. Map two HTTP paths: `slowpan-media` → your `collections` folder, `slowpan-overlay` →
   the `overlay` folder. (Namespaced so SlowPan coexists with sibling Streamer.bot
   components on the same HTTP server; any prefix works if you keep `MEDIA_BASE` and
   the source URL consistent.)
3. Create a **blocking** action queue named `SlowPan`. Create `Kenburns Push` in
   that queue, paste [the C#](streamerbot/kenburns-push.cs), edit `ROOT` and
   `MEDIA_BASE`, then compile and save. Use the same queue for collection switches
   so a simultaneous sync cannot overwrite the switch with an older selection.
   Verify the resulting picture. A successful `DoAction` reply confirms queueing only.
4. **Update existing source URLs too.** Replace `Studio%20A` with the exact,
   URL-encoded instance name in
   `http://127.0.0.1:7474/slowpan-overlay/kenburns-slideshow.html?transport=sb&sbinstance=Studio%20A`.
   An unpinned source does not request an action. Use a different instance
   name for every profile that can listen on the same port.

---

## Configuration

Copy `config.example.json` to `config.json` (the launchers do this for you) and edit.
Editing `config.json` while the server runs updates playback and the media
directory live. Restart after changing listener settings. If the file becomes
invalid, repair it before applying changes. SlowPan keeps the last valid
settings in memory and leaves the damaged file intact.

SlowPan checks for a missing or replaced media root every five seconds.
It polls linked collection folders every ten seconds and uses the same
interval when a file watcher fails. Link only folders meant to be served.

| Key | Default | Meaning |
|---|---|---|
| `port` | `7090` | HTTP + WebSocket port |
| `host` | `127.0.0.1` | Keep this on loopback. The bundled server has no login. Anyone who can reach it may change playback or read served media. |
| `allowLan` | `false` | A non-loopback `host` or `SLOWPAN_HOST` requires explicit `true` and a list of accepted names. Trust every client on that network. |
| `allowedHosts` | `[]` | When LAN access is enabled, list exact server names or IP addresses without schemes, ports or wildcards. For example, `["studio.local"]`. |
| `mediaDir` | `./collections` | Folder holding collection sub-folders |
| `collection` | `sample` | Default collection to play |
| `durationMs` | `8000` | Hold time at full opacity |
| `transitionMs` | `1500` | Crossfade duration |
| `zoomMin` / `zoomMax` | `1.0` / `1.25` | Ken Burns zoom range |
| `order` | `random` | `random` or `sequential` |

**Timing change.** The default interval between slide starts increased from
8 seconds to 9.5 seconds. Each image fades in for 1.5 seconds, holds for 8
seconds and fades out for 1.5 seconds while the next image appears. Motion
continues through both fades. To keep 8 seconds between starts with a
1.5-second fade, set Hold to 6.5 seconds.

**Per-source override:** add `?collection=<name>` to a Browser Source URL so two scenes
can show different image sets at once.

---

## Images & licensing

The code is MIT (see [LICENSE](LICENSE)). The only runtime dependency is `ws` (MIT);
see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

The bundled `collections/sample/` backdrops were generated procedurally for this
project and are **CC0 / public domain** — use or delete them freely. SlowPan ships with
**no** third-party photos or game art: any images you add are yours, stay local (they're
git-ignored), and are never redistributed by this repo. Please only point it at images
you have the right to use.

## How it works

`docs/PROTOCOL.md` documents the wire format. In brief: the overlay
(`overlay/kenburns-slideshow.html`) is a pure renderer that reacts to a `svc:message`
event carrying `{ config, collections, manifests }`. A transport client feeds it —
`overlay/panel-core.js` (bundled server, same-origin WebSocket) or
`overlay/panel-client-sb.js` (Streamer.bot). Swapping transports is the only difference
between the two run modes.

## Author & support

Built by **Ashe "Flash" Galatine**.

- Email — [AsheJunius@gmail.com](mailto:AsheJunius@gmail.com)
- X — [@FlashGalatine](https://x.com/FlashGalatine) · BlueSky — [@projectgalatine.com](https://bsky.app/profile/projectgalatine.com)
- Twitch — [FlashGalatine](https://www.twitch.tv/FlashGalatine) · Discord — [Project Galatine](https://discord.gg/K6pRfSvu2Q)

If SlowPan saves you some setup time, support is genuinely appreciated:

- Patreon — [ProjectGalatine](https://www.patreon.com/ProjectGalatine)
- CashApp — [$ProjectGalatine](https://cash.app/$ProjectGalatine)
