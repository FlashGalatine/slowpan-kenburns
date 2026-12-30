# SlowPan remediation plan

Reviewed **30 December 2026** against [main at 26a9a0e](https://github.com/FlashGalatine/slowpan-kenburns/commit/26a9a0e0801a07714b5efeb09ac4dea79cd81270), package 1.0.13. The inventory, counts and measurements below describe the audit baseline.

**Latest status.** Sprints 0–8 and 10 cover the 39 active items. See the
[off-air results](ACCEPTANCE.md) for verification and limits. Neither NFC
nor Galatine had a current SlowPan installation to upgrade. Choose a mode,
media and OBS placement before rolling out to either one. The trials used
separate copies and synthetic scenes.

## Implementation record

- **Sprint 0** raises the `ws` floor and lock to 8.23.4 and documents dependency refresh, loopback and the shared blocking queue. Queue configuration and broadcast verification remain per-installation checks.
- **Sprint 1** adds isolated server, browser, mock transport and Windows C# checks. The initial suite covers 13 smoke checks, three server tests, three browser tests and three C# tests. The browser checks include the mapped overlay and a guard against unintended connections.
- **Sprint 2** limits HTTP and WebSocket callers and playback edits, caps messages at 64 KiB and streams supported images with cache revalidation. The server reports bind conflicts at the selected address. LAN access still requires a trusted network.
- **Sprint 3** requires Node 20+, serializes saves and scans and replies to each control request. It skips unchanged broadcasts and broken links, versions images by content and recovers after a media root change. Windows directory junctions and watcher failure handling have automated checks.
- **Sprint 4** keeps playlist position across equivalent updates, starts Hold at full opacity and waits for a hidden layer before switching its image. The default interval is now 9.5 seconds. In Edge the frame coverage check samples 21 positions for each of eight crop and zoom combinations, including 1920 × 1080.
- **Sprint 5** validates playback settings and media origins, chooses a playable list and preserves the last good picture during a media failure. It retries failed passes at 2–30 second intervals and clears the setup hint only after decoding succeeds. The four full-frame elements use explicit edges.
- **Sprint 6** requires a matching response before confirming a save or rescan. It keeps unsaved fields, sends only edits, preserves both zoom limits and allows a focused edit to be reverted with Esc. A local or mapped panel stays disconnected, and clipboard failures leave the URL selected.
- **Sprint 7** requires an exact Streamer.bot instance name on every connection. Use `sbinstance` or `window.__SB_INSTANCE` in existing setups. Matching the ID alone is insufficient for clones. Tests use two names sharing an ID, check refusal and recovery, and wait for the decoded picture after queueing.
- **Sprint 8** updates Push and the optional switch. Re-paste both snippets together. Two account-free portable 1.0.7 trials compiled and exercised the actions in a blocking queue. The mapped HTTP tests exposed double decoding of literal plus and percent characters. The updated action delivered the intended bytes for each look-alike name.
- **Sprint 9** remains deferred. SLP-07 belongs to the shared authentication work across the plugin family. Keep existing authentication enabled. Use the Node option if the WebSocket server sends a challenge.
- **Sprint 10** updates both setup guides, the protocol, notices and archive exclusions. A clean Node install and two portable Streamer.bot trials ran with six OBS Browser Sources. The same pages survived both directions of a profile handoff.

## Audit priorities at the baseline

The immediate standalone priority was to update the bundled server’s WebSocket dependency and verify the safeguards in Sprints 0–3. Both modes also replayed A after an unchanged update following B. The regression test now requires C next, even when another OBS source connects.

The [sprint table](#sprint-ownership) assigns fixes. Use the [off-air checklist](#off-air-checklist) for each intended installation.

## NFC and Galatine integration review

| Surface | Observed on 30 December | Still to verify |
| --- | --- | --- |
| NFC Streamer.bot 1.0.7 | The running and saved action lists had no SlowPan action. No matching queue, command, HTTP mapping or settings were found. Neither the standard page nor the sample image was served. | Compile and test the actions, mappings, queue and actual image delivery off air if this profile will use Streamer.bot. |
| Galatine Streamer.bot 1.0.7 | Closed during the review. Saved actions, embedded code, queues, commands and mappings showed no installation. Neither bot’s saved database copy contained any of the six expected settings. | Check Galatine at runtime separately. An NFC pass cannot certify Galatine. |
| NFC in OBS 33.0.3 | No SlowPan match among 33 browser inputs in the open collection or among the active browser targets. The native slideshow is separate. | Review a temporary full-size Browser Source in preview. Preserve existing compositions. |
| Galatine in OBS | No matching reference in the saved Galatine profile settings. Neither saved collection contained SlowPan. The second collection had eight browser sources. | Confirm the intended profile and collection together. No Galatine profile was activated or assigned a collection during this review. |
| Historical source | An older NFC backup contains a 1920 × 1080 source pinned to `?collection=sf6`, hidden in both standby scenes in November. Neither current collection has that pin. | Treat any future placement as a new decision. Do not restore an old collection or replace the native slideshow. |
| Standalone server | No listener on the default port 7090 and no local `config.json` in the main checkout. | A separate copy or a different port remains possible. Confirm the intended mode and media root per profile. |

Both bots use the same local endpoint settings. A mock handoff showed that a reconnecting page could request and play the replacement profile’s pictures. Only NFC was running during the inventory. The later read-only identity check found that the saved instances share an ID but have distinct names. No action, scene switch, source refresh or installation change was made in the production profiles.

## What the original audit established

- **Dependency.** On Windows with Node 22.24.0 and npm 11.7.0, full and production-only npm audits each reported one [high-severity advisory](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) for the locked `ws` 8.21.0. A disposable trial of [8.23.0](https://github.com/websockets/ws/releases/tag/8.23.0) cleared both.
- **Smoke tests.** The stock suite passed 11 checks and skipped both browser checks without `playwright-core`. Supplying 1.65.0 separately produced 13/13 on both dependency versions.
- **Playback.** A real Node rescan with identical state and a second source joining a mock Streamer.bot both restarted the first source. A pinned source also restarted on rescan. Single-image and two-image sequential lists continued cycling in Edge 159.
- **Fades and framing.** With 2 s Hold and 5 s Crossfade, the highest sampled layer opacity was 0.34. At 3 s and 4 s it was 0.89, and a layer was reused above zero opacity. At a deterministic extreme of the default pan range, the image left about 30 px uncovered on the left and 17 px at the top of a 960 × 540 stage. These are headless Edge measurements. OBS visual review is pending.
- **Panel and persistence.** One Apply broadcast two matching updates 250 ms apart. The first panel selected another collection and set Hold to 13 s. Changing only the order in a second panel restored the old collection and 8 s. An invalid file reverted playback to defaults and the next Apply overwrote the file. Offline Apply and Rescan still reported success.
- **Streamer.bot.** The C# action and switch example compiled against a stand-in for `CPH`. File ordering, Unicode URL encoding and argument precedence worked. Missing and empty selections persisted in the output. A bad duration fell back silently, a non-finite zoom produced invalid JSON and one broken junction aborted the push. A mock subscription refusal still triggered a sync request. No real queue, broadcast or OBS playback was exercised.

## Finding register

The November plan carried **33** findings from 42 audit records. SLP-33 belongs to SLP-13, SLP-39 to SLP-38 and SLP-42 to SLP-41. SLP-01, SLP-21 and SLP-29 through SLP-31 were clean. SLP-03 was refuted. The duplicate playback result strengthens an existing finding.

| Inventory | High | Medium | Low | Informational | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Carried forward | 1 | 4 | 21 | 7 | 33 |
| December additions | 1 | 2 | 4 | 0 | 7 |
| Total | 2 | 6 | 25 | 7 | 40 |

**39 items were active at review.** SLP-07 remains deferred. Counts include documentation and test work. The December ratings describe priorities at the time of the audit.

| New ID | Severity | Finding |
| --- | --- | --- |
| SLP-43 | High | The lockfile selects an affected version of the server’s WebSocket dependency. Both launchers skip installation when `node_modules` already exists. |
| SLP-44 | Medium | On a shared endpoint, a page for one profile can reconnect to the other and display its media. Reproduced with two simulated profiles. |
| SLP-45 | Low | The transport treats a failed subscription as success and leaves a new source blank after a rejected action. |
| SLP-46 | Medium | A scaled translation can uncover the stage at valid zoom and pan settings. |
| SLP-47 | Low | Node counted an image-suffixed directory as a seventh image alongside six files. The C# scan excluded it. |
| SLP-48 | Low | With only `zoomMin` set to 1.8, Node sent a maximum of 1.25. C# sent 1.8. |
| SLP-49 | Low | A simulated clipboard rejection still produced “Copied” for an OBS source URL. |

## Decisions retained from 18 November

1. Keep loopback as the default. Require explicit `allowLan` and configured `allowedHosts` for LAN use, with a startup warning. No new token. Anyone with access to an allowed endpoint must be trusted.
2. Hold means time at full opacity. Start slides `durationMs + transitionMs` apart and keep motion running through the outgoing fade. Announce the change from 8 s to 9.5 s between starts at defaults.
3. When the default is missing, use a playable `sample` or the first nonempty collection. An unknown URL pin falls back to the default. Log the reason and keep setup text off a playing picture.
4. Document `Kenburns Set Collection` as a snippet with an explicit `value` from Set Argument or WebSocket `DoAction`. Keep it with `Kenburns Push` in one blocking queue. No chat trigger.
5. Replace CSS `inset` with the four edges. Publish the oldest browser actually tested. An OBS engine inventory alone does not establish support.
6. Raise the Node minimum to 20 and retain polling when recursive watching fails.

## Sprint ownership

Each finding has one owner. The acceptance checks below can span multiple sprints. The planning PR does not count as Sprint 0.

| Sprint | Work | Owning IDs | Needs |
| --- | --- | --- | --- |
| 0 | Dependency and setup guidance | SLP-02, SLP-43 | — |
| 1 | Isolated verification | SLP-28 | 0 |
| 2 | Standalone server safeguards | SLP-04, SLP-05, SLP-06, SLP-10, SLP-11, SLP-15 | 1 |
| 3 | Settings, scans and watchers | SLP-14, SLP-34, SLP-35, SLP-36, SLP-37, SLP-41, SLP-47, SLP-48 | 2 |
| 4 | Playback and framing | SLP-13, SLP-20, SLP-38, SLP-40, SLP-46 | 1 |
| 5 | Validation and recovery | SLP-09, SLP-12, SLP-17, SLP-23 | 4 |
| 6 | Control panel | SLP-18, SLP-19, SLP-49 | 3 |
| 7 | Transport and profile handoff | SLP-24, SLP-44, SLP-45 | 1, 5 |
| 8 | Action and switch example | SLP-08, SLP-16, SLP-22 | 5, 7 |
| 9 | Streamer.bot authentication | SLP-07 | Deferred across the plugin family |
| 10 | Documentation and acceptance | SLP-25, SLP-26, SLP-27, SLP-32 | 0–8 |

### 0–1 · Make verification repeatable

- **0.** Raise the `ws` minimum to at least 8.23.0 and lock a reviewed 8.x version. Verify both a clean `npm ci` and an upgrade over an existing install. Include dependency refresh and restart instructions for both launchers. Require clean `npm audit` and `npm audit --omit=dev` results and all 13 `npm run smoke` checks with the browser dependency supplied.
- Add loopback guidance and explain the blocking queue in both setup guides. Earlier Tally trials on 1.0.7 saw same-action argument mixing in 25/25 default-queue trials and 0/25 blocking trials. Verify SlowPan independently in Sprint 8.
- **1.** Pin the browser test dependency. Isolate configuration and media in temporary folders, reserve side ports and clean up owned children. Check for occupied ports. Add required render and mock transport tests plus a Windows C# harness. Fail required runs on browser launch errors, missing images or skipped checks. Block requests to real bots, including the panel preview. Record suite counts and prove each suite can detect a deliberate failure.

### 2–3 · Make standalone changes predictable

- **2.** Test the allowed callers, playback fields and image types against the documented policy. Reject disallowed changes without altering saved settings. Require bounded input, handled client errors, accurate bind diagnostics and a healthy server after rejected requests. Stream images, revalidate unchanged files and confirm a replacement under the same filename appears.
- **3.** Serialize and atomically save valid edits. Keep the last good state while a file is invalid, preserve its bytes and tell the sender why Apply failed. Return a matching `setConfig:result` or `rescan:result` to the sender. Broadcast once per change and never for a timestamp-only event or unchanged rescan. A new client still receives a full `sync`.
- Recover when the media root disappears, returns or moves. Bound debounce time, re-arm watchers and poll on unsupported platforms and linked folders. Skip broken links and directories masquerading as images. Compare Node and C# manifests, fallback selections and finite zoom ranges on the same fixtures.

### 4–5 · Keep the picture on screen

- **4.** Restart only for a changed effective collection, ordered image list or order, or when idle. Repeat A → B → C with duplicate state after B, a second source, reconnect, a pinned collection, timing-only edits and an unrelated folder change. Keep sequential position and avoid immediate repeats at shuffle boundaries.
- Require full opacity before Hold, zero outgoing opacity before layer reuse and uninterrupted motion for `durationMs + 2 × transitionMs`. Test a switch mid-fade, both long-fade cases above, one and two images, and extreme pan endpoints and intermediate frames at multiple aspect ratios. No uncovered edge is acceptable.
- **5.** Validate finite settings, collection membership and media URLs. Use a playable fallback for an empty default when other images exist. Show a safe hint only when nothing can play. Require successful image decoding, bounded retries after a failed pass and automatic recovery. Exercise missing media, bad mappings, `kenburns:error` and restored images. Keep machine paths in local logs.

### 6–8 · Verify controls and Streamer.bot

- **6.** Wait for the matching result before reporting success. Cover offline, timeout, write failure and denied clipboard access. Preserve unsaved edits, refresh untouched fields and send only changed settings, keeping zoom bounds together. Repeat the two-panel test and retain the 13 s setting. Outside the bundled server, the panel must open neither a socket nor its preview.
- **7.** Validate the local `sbport` override and document supported action selection. Send no action until the subscription succeeds. On refusal or timeout, explain the failure to the operator. Clear old timers and stagger reconnects. A successful `DoAction` receipt confirms queueing only. Require a matching update and a decoded image before calling sync successful.
- For shared endpoints, verify the expected instance before requesting state or accepting updates. If the profile cannot be distinguished, isolate the endpoints or keep that configuration disabled. Simulate A → B → A, late replies, failure and recovery. Require no wrong-profile request or picture. A collection pin alone cannot identify a bot.
- **8.** Deliver one compatible C# update. Validate numbers and defaults, isolate bad folders and handle a missing root safely. Retest the switch example, escaped names, links and argument precedence. Compile in each intended bot off air. Check that a nested `RunAction` finishes in the blocking queue and concurrent switches and syncs leave the intended collection on screen.

### 9–10 · Check the installation and release

**9 stays deferred.** Document authentication limits without asking operators to weaken an existing setup. A profile check does not authenticate a client.

**10.** Walk both modes from clean folders. Correct the [README](../README.md), [protocol](PROTOCOL.md) and [Streamer.bot guide](STREAMERBOT.md) for setup, version support, testing, reconnects, troubleshooting and deployment. Update ignore rules and notices. Record results for each chosen profile and mode separately.

Use one tagged release per implementation sprint, stacked PRs and maintainer merge commits. The patch number is the commit count before the release commit. Keep old pasted actions compatible until the scheduled update. A merged PR still requires a separate installation check.

## Off-air checklist

1. **Before testing**, confirm outputs are idle, save the previous settings and record the intended profile, collection, media root and version. Use distinct test pictures and a temporary preview. Keep program output unchanged.
2. **Option A** uses the bundled server, `control.html`, live config and folder watching. Verify initial `sync` and subsequent `kenburns:update` delivery. Test a pinned and an unpinned source, restart, rescan, failed save and media recovery.
3. **Option B** maps `slowpan-overlay` to `overlay/` and `slowpan-media` to the chosen collections. Match `ROOT` and `MEDIA_BASE`, compile and save the actions, and verify the queue. Check the mapped page with `?transport=sb&sbinstance=Studio%20A` (replace the example with the exact encoded instance name), its script and actual image decoding, including WebP and AVIF. Verify the `General.Custom` subscription, Push broadcast of `kenburns:update`, collection switch, second source, reconnect and profile handoff.
4. **In OBS**, review a full-canvas Browser Source at output size. Check cropping, fades, recovery and per-source pins. Remove trial sources and restore the original state. On failure, revert affected files, mappings, actions and settings together, then verify the previous output.
