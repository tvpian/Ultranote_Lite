# UltraNote Lite workspace review

Reviewed from commit `717e2d7`. The review covered navigation, the command palette, editor state during sync, server persistence, asset delivery and the offline worker. Browser tests used synthetic records. Live data, scheduled backups, the Chrome extension, research imports and multi-device conflicts were outside the test run.

## Follow-up

The next revision removed the hard-coded LAN exception and fallback password,
added save failure reporting and retry, and registered a dedicated offline
draft editor. See [Linux setup](linux-ai.md) for current behavior. The
observations below describe the original baseline.

## Initial recommendations

1. **Check publication of database snapshots.** Git tracks a 1.67 MB file matching `data.json.pre-*.bak` in this public repository. Its contents were not inspected. Review it privately. If sensitive, restrict access, rotate any exposed credentials and coordinate removal from history and existing copies. The new ignore rule only affects untracked files. The server now limits static delivery to browser assets, fonts, top-level Markdown prompts and the OpenAPI schema.
2. **Review deployment defaults before network access.** The server has a fallback password and a hard-coded non-loopback trusted address. Set an installation-specific password and migrate trusted addresses to explicit deployment configuration. Test existing LAN clients before changing their access. No password or trust settings changed in this pass.
3. **Test save failure recovery.** In app.js, persistDB updates the last-sync timestamp even after a failed request. Move that update into the success path and test failed writes, retry and recovery before using it as a freshness indicator.
4. **Measure larger databases.** Auto-sync now skips unchanged collections and uses ID maps for updates. Polling still transfers the full database and compares serialized collections. Measure network and serialization costs before adding revision-based polling. Keep the server's atomic replacement and note shrink checks when changing persistence.
5. **Decide how offline mode should work.** No worker registration appeared in the checked-in app scripts. The worker was registered explicitly in an isolated browser test. Its activation preserved a separate cache and installed 12 shell assets. Test offline startup and reconnection before advertising offline editing.

## Regression coverage

See README for commands. Browser checks cover 600 notes and 600 tasks, narrow and desktop viewports, filter changes, empty results, keyboard and touch selection, focus return, routing, a single manual sync request and newer versus stale save responses. The Node test covers deletion, reference stability, settings and unchanged refreshes.

A local Node 24 comparison ran five manual syncs against an in-memory response with 5,000 unchanged synthetic notes. Median time was 154 ms on the baseline and 6 ms after the change. This excludes network, disk, rendering and editing latency.
