# Changelog

All notable changes to **SlowPan** are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); the patch number
tracks the repository's commit count at release time.

Nothing was tagged between the initial release and 1.0.13, so that release
collects every change in between. Commit hashes and landing dates are noted for
traceability.

## [1.0.49] — 2026-12-31

### Fixed

- Clear both sides of a crossfade when Streamer.bot disconnects. A visible
  source no longer holds the old picture while another instance starts.
- Retry a missing Streamer.bot Hello without refreshing OBS. The client
  checks the instance name on every attempt before requesting a slideshow.

## [1.0.35] — 2026-12-30

### Setup and off-air acceptance

- Separate Node controls and watching from Streamer.bot globals and Push.
  Document instance selection, upgrade steps, message limits and recovery.
- Record clean-folder trials with Streamer.bot 1.0.7 and six full-size
  Browser Sources in portable OBS 33.0.3. Production profiles were unchanged.
- Keep personal media and local backups out of Git. Retire screenshots
  showing obsolete settings and clarify runtime and test dependencies.
- Streamer.bot authentication remains deferred. Use the bundled server
  if the WebSocket server sends an authentication challenge.

## [1.0.33] — 2026-12-30

### Streamer.bot actions

- Re-paste Push and the optional switch, compile and save both in the same
  blocking queue. Pass a nonempty `value` to switch collections.
- Skip broken folders, keep paths in the log and use a playable fallback.
  Invalid numbers produce a warning and finite defaults.
- Preserve literal plus and percent characters in Streamer.bot 1.0.7 HTTP
  mappings. Five similar filenames returned distinct, correct images in two
  isolated trials. The previous Push still works with ordinary media names.

## [1.0.31] — 2026-12-30

### Streamer.bot source URL change

- **Required on upgrade.** Add `sbinstance` with the exact URL-encoded
  instance name or set `window.__SB_INSTANCE`. Names must distinguish
  profiles sharing ports. An ID or collection alone is insufficient.
- Wait for a subscription and a confirmed push with a decoded picture.
  Limit port and action overrides. Clear media on a profile mismatch.
- Stagger reconnects, retire stale callbacks and report connection errors.
  Authentication is still deferred. Leave protected servers protected.

## [1.0.29] — 2026-12-30

### Control panel

- Confirm Apply and Rescan only after matching server replies. Report timeouts
  and offline state. Keep edits until the corresponding save succeeds.
- Send just the changed settings, with both zoom limits together. Press Esc to
  undo the focused change. Other fields update from connected panels.
- Leave URLs selectable on clipboard errors and prevent previews or sockets
  from a local, mapped or unrelated copy of the panel.

## [1.0.27] — 2026-12-30

### Image recovery

- Use a playable fallback for unknown pins and empty defaults. Validate
  playback ranges, collection lists and HTTP(S) image origins.
- Reuse decoded layers and retry failed passes with a 2–30 second backoff.
  Keep setup hints off working output. Never display a raw action error.
- Use explicit CSS edges. Headless Edge 159 is the oldest tested browser.

## [1.0.25] — 2026-12-30

### Playback timing and framing

- Default slide starts are now 9.5 seconds apart. Hold begins at full opacity.
  Use 6.5 seconds Hold and 1.5 seconds Crossfade to retain an 8-second cadence.
- Preserve position on reconnect, duplicate state and timing changes. Wait for
  the outgoing fade before replacing a layer. Avoid consecutive shuffle repeats.
- Keep the image over the stage at extreme pan and zoom settings.

## [1.0.23] — 2026-12-30

### Playback settings and media

- Require Node 20 or later. Save edits atomically, preserve malformed files and
  return matching results to the requesting panel.
- Broadcast changed state once. Revalidate replaced images even under the same
  name. Use a playable collection and keep zoom bounds in order.
- Recover missing or changed roots. Poll linked collections and use polling
  if native watching fails. Ignore broken links and image-shaped directories.

## [1.0.21] — 2026-12-30

### Standalone server

- Keep loopback as the default. LAN listeners require `allowLan` and exact
  `allowedHosts`. Browser origins must match. There is no login.
- Limit incoming messages to 64 KiB and changes to six playback fields.
  Reject malformed requests without interrupting other clients.
- Stream supported images with cache validators and report the address and
  effective settings on a port conflict.

## [1.0.19] — 2026-12-30

### Verification

- Use `npm ci` with Node 20+ and an installed Chromium browser for development.
  `npm test` checks the server, rendered pages and a mock Streamer.bot.
  `npm run verify:cs` checks both C# snippets on Windows.
- The first run passed 13 smoke, 3 server, 3 browser and 3 C# checks.
  A missing browser and a broken image each failed as intended. Tests also
  reject occupied ports and stop the child when the runner disappears.
- `SLOWPAN_CONFIG` selects an alternate config path. Existing installations
  keep using `config.json` unless they set it.

## [1.0.17] — 2026-12-30

### Security and setup

- Update the bundled server to `ws` 8.23.4. Stop it, run `npm ci --omit=dev`
  in the updated folder, then restart. Both launchers reuse existing dependencies.
  Keep the server on loopback.
- Place `Kenburns Push` and collection switches in one blocking queue.
  Check for a broadcast and a decoded image after the queue receipt.

## [1.0.13] — 2026-07-29

### Added

- **Web control panel** (`overlay/control.html`, served at `/control` and
  `/control.html`): pick a collection, tune hold / crossfade / zoom / order,
  watch a live output preview, and copy the OBS Browser Source URLs. It drives
  the server's `setConfig` / `rescan` over WebSocket; changes persist to
  `config.json` and push live. The smoke test covers it (connect + collection
  list). (`52d19ff`, 2026-07-07)
- **On-screen empty-state hint.** When no images can play, the overlay explains
  why — a missing, typo'd or empty `?collection=`, or no default — and lists the
  available collection names, instead of showing a silent black screen.
  (`c2d8ffa`, 2026-07-10)

### Changed

- **SB HTTP prefixes namespaced to `slowpan-media` / `slowpan-overlay`.**
  Sibling Streamer.bot components share one `:7474` prefix namespace and the
  generic `media` / `overlay` names collide when components stack. Existing
  installs keep working on the old names; migrating means renaming both maps,
  updating the `MEDIA_BASE` constant (and re-compiling), and updating the OBS
  source URL together. (`7193984`, 2026-07-10)
- **Transport auto-detection.** With no `?transport=`, a root-level `http(s)`
  path is treated as the bundled Node server (`panel-core.js`) and any other
  origin or path — SB's `/slowpan-overlay/` mapping, `file://` — as
  Streamer.bot (`panel-client-sb.js`). This fixes the black screen when the
  SB-served URL omitted `?transport=sb` and the overlay tried `ws://` against
  SB's HTTP port. Explicit `?transport=node|sb` still forces one.
  (`c2d8ffa`, 2026-07-10)
- npm package renamed to `slowpan-kenburns`. (`92d8d2d`, 2026-07-07)

### Documentation

- README: clone / Download-ZIP as the first setup step. (`e1f3328`, 2026-07-21)
- Support links point at the personal Discord server. (`ad49ad1`, 2026-07-20)
- README states the overlay is a plain local web page — nothing OBS-specific —
  broadening the tagline to OBS / Streamlabs / XSplit with a compatibility
  bullet (Chromium ≥ 80 floor, old-XSplit caveat). (`5196d73`, 2026-07-09)
- Streamer.bot setup screenshots (WebSocket Server, HTTP Server mappings,
  action creation, "Compiled successfully!") embedded into `STREAMERBOT.md`;
  control-panel screenshot and an animated Ken Burns demo GIF added to the
  README. (`fb26c19` / `da658f4` / `912ba48`, 2026-07-07)
- Attribution set to Ashe "Flash" Galatine across LICENSE, package author and
  the README credit. (`9934797`, 2026-07-07)

## [0.1.0] — 2026-07-07

Initial release — a theme-agnostic slow pan/zoom slideshow background for OBS
browser sources. (`2b779c5`)

### Added

- Point it at a folder of images and it produces a randomized Ken Burns
  zoom-and-pan slideshow with crossfades.
- **Dual mode**: runs standalone on a bundled single-port Node server, or
  inside Streamer.bot (C# action + WebSocket).
- Ships CC0 procedurally-generated sample backdrops so it works on first run.
- MIT licensed.

[1.0.13]: https://github.com/FlashGalatine/slowpan-kenburns/compare/2b779c5...main
