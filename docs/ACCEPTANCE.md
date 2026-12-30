# SlowPan off-air results · 30 December 2026

**Result.** Both modes played in a portable OBS copy at 1920 × 1080.
NFC and Galatine have separate test results below. Neither production
setup had a current SlowPan installation. No live source, scene, queue,
action, mapping, account, profile or authentication setting was changed.

The integration trials used fresh [v1.0.33](https://github.com/FlashGalatine/slowpan-kenburns/tree/v1.0.33)
archives, public samples and synthetic media. Sprint 10 retains that runtime
and switch snippet. It makes the loopback defaults explicit in the example
and corrects the setup comments in Push.

## Automated checks

Windows x64, Node 22.24.0, npm 11.7.0, `ws` 8.23.4, `playwright-core` 1.65.0
and headless Edge 159.0.4402.78. Both npm audits returned zero advisories
at the time of testing. All 75 checks passed without skips.

| Command | Passed | Coverage |
| --- | ---: | --- |
| `npm run smoke` | 13 | HTTP, WebSocket state, decoded image and panel connection |
| `npm run verify` | 22 | Request policy, streaming, persistence, scans and recovery |
| `npm run verify:render` | 31 | Playback, panel, browser rendering and simulated transport failures and handoffs |
| `npm run verify:cs` | 9 | Real Push and switch code against a Windows C# stand-in, including Node manifest comparisons |

`npm test` runs the first three rows. The browser tests restrict requests to
test endpoints. They include 168 framing samples across eight combinations,
200 two-image shuffle wraps, long fades, interrupted switches and two panels.
The following checks used the actual applications separately.

## A · Bundled server

A production-only `npm ci --omit=dev` installed only `ws`. The server
started with `npm start` using a separate settings file and explicit host
and port overrides. A separate Windows [launcher](../start.bat) run installed
dependencies and created `config.json` in a clean folder. Adding a collection,
selecting it in the panel and applying the change produced the expected image.

- Initial `sync` listed six samples. One panel edit produced one update and
  an unchanged rescan returned confirmation without a replay.
- A replacement within a linked collection changed its URL, bytes and
  displayed image. A broken JSON file survived a rejected edit. Repairing
  the file restored live changes.
- Temporarily removing the media root produced a failed rescan and preserved
  the previous picture. Returning the root recovered without a restart.
- Restarting the server retained the saved order, Hold and fade. Both Node
  sources in OBS kept their pages, reconnected and resumed playback.

## B · Streamer.bot

Each trial used the corresponding installation's **1.0.7 application files**
in a fresh folder with synthetic settings. No accounts, chat triggers or
production action data were copied. Both trials used the same test endpoints
and synthetic instance ID, distinct names and different image colors behind
identical URLs. The HTML and client script matched the archive byte for byte.

| Trial | Actions and queue | OBS Browser Sources |
| --- | --- | --- |
| NFC copy | Push and the switch compiled and ran. All five four-request bursts finished in order. | Unpinned blue and pinned red matched the expected pixels. Both cleared when Galatine took over. |
| Galatine copy | Push and the switch compiled and ran independently. All five four-request bursts finished in order. | Unpinned orange and pinned dark blue matched the expected pixels, cleared on departure and returned on reconnect. |

Each burst sent switch A, Push, switch B, Push in quick succession on one
connection. The blocking `SlowPan` queue returned A, A, B, B. The nested
immediate Push completed. Tests checked a successful `General.Custom`
subscription, the queue receipt, the broadcast and the decoded picture.
A native **Set Argument** step with `value` as text and a WebSocket
`DoAction` both drove the switch. An absent argument left the selection
alone. Test settings were prepared as files, without automating the editor UI.

Both copies skipped a dead junction, served a working one and selected a
playable fallback for an empty choice. The earlier Push still displayed
ordinary sample names. The updated action handled five lookalike names with
spaces, literal plus signs and percent sequences. Each returned the intended
bytes. With the test media root missing, Push sent a path-free error.
Restoring the root and running Push again reproduced the prior snapshot.

With authentication enabled in the disposable copies, Streamer.bot sent
a challenge both with enforcement off (NFC trial) and on (Galatine trial).
In each case the page displayed a setup hint, sent zero WebSocket requests
and loaded no images. This verifies refusal only. The client cannot log in.

| Mapped resource | Observed HTTP content type | Result |
| --- | --- | --- |
| Slideshow page and transport | `text/html` and `application/x-javascript` | Both loaded |
| JPG, JPEG, PNG and GIF | `image/jpeg`, `image/png` and `image/gif` | Edge decoded each |
| WebP and AVIF | `application/octet-stream` | Edge and OBS Chromium decoded both |
| Linked PNG and Unicode filenames with spaces, `+` and `#` | `image/png` | Edge decoded both. The linked collection also played in OBS. |

## OBS and remaining checks

Portable **OBS 33.0.3** used obs-browser 2.27.6 with Chromium
**150.0.7871.287**, the oldest renderer tested. Six 1920 × 1080 Browser Sources
at 30 fps ran in an isolated scene collection. There were two Node sources
and two per bot, one pinned and one unpinned in each pair.

- The cold start, a portable OBS restart and a scene change away and back
  worked. During Galatine → NFC → Galatine the same six browser pages
  remained loaded. A wrong instance left no image URLs in its two sources.
- Sampled image bounds covered the stage throughout the measured fades.
  An initial 7.2-second Node run sampled 175 frames including 24 with both
  layers visible. No visible layer lacked decoded pixels. These checks used
  source geometry, layer opacity and decoded pixels inside OBS.
- Production OBS reported idle outputs and unchanged profile, collection,
  program, preview and input identities before and after testing.

**Limits.** The production layout and final composited output still need a
visual review if either installation is selected. Linux, macOS, other browser
hosts and long-running NTFS behavior were not tested. Windows reported
system-managed last-access updates enabled. Timestamp-only checks verify
unchanged scans, without establishing the rate of filesystem events.

Authentication remains [deferred](REMEDIATION-PLAN.md#sprint-ownership).
Use the [installation checklist](REMEDIATION-PLAN.md#off-air-checklist)
for each deployment. Preserve the prior files, dependencies, settings,
actions, queue, mappings, globals and source URLs so they can be restored
together if a check fails.
