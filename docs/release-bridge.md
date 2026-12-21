# Linux release bridge

This opt-in updater polls GitHub from the Linux host. It opens no inbound port and sends no notes, status or prompts to chat. It does not connect two Codex sessions.

## First verify the host

Use the account that owns the running installation. Run the following from the real host terminal. The doctor command can also run from an independent copy of the script. It reads the current checkout and probes GitHub and the local login page.

```sh
cd /absolute/path/to/UltraNote
python3 scripts/release-bridge.py doctor
```

If the listener directory differs, locate the actual installation before proceeding. Confirm the existing backup schedule and restore path. Check the listener's systemd unit via its PID and /proc/PID/cgroup. This implementation supports a user systemd unit running Node 24 directly or the PM2 configuration below, with the same node executable on PATH, local login on 127.0.0.1 port 3366, standard data paths, GNU cp, ss, Git, Python 3.9+ and npm. A shell wrapper, Docker or other system service requires separate integration. Do not replace the live service to fit this script.

Before onboarding, preserve the local branch, staged and unstaged diffs, untracked files and configuration in a private backup outside the checkout. Verify a consistent data.json and attachments backup. Review local edits and reconcile them privately with the source branch in an isolated copy. Never push local fixes containing secrets or user data. Review and test that integration before any live changes. The updater requires a clean full checkout on codex/workspace-search-sync containing 7f75da15571addfcd732db58ffa1b952ac00a98a or a reviewed common baseline supplied with --baseline. No automatic stashing or conflict resolution.

## Existing PM2 installations

Use `--pm2` in place of `--unit UNIT.service` for every command and in ExecStart. Run as the existing PM2 owner. Put the Node installation's bin directory first in PATH. Set PM2_HOME to the existing daemon directory, normally $HOME/.pm2. The bridge verifies the active system unit pm2-USERNAME.service against the PM2 PID file and owner, the unique fork-mode ultranote app, server.js, working directory, Node executable and port 3366 listener. Disablement of PM2 watch must already be in effect. If these checks fail, investigate without changing the live service. The bridge targets the app by numeric PM2 ID. It never restarts the daemon or runs pm2 save.

Node 25.7.0 is accepted for this existing PM2 deployment. Plan an independent move to a supported Node LTS release. Never print pm2 jlist or process environments in a report.

## Preview a pinned initial upgrade

This one-time mode allows a dirty checkout, changed dependency manifests and a missing approval branch. It cannot activate code. Verify the script, review the candidate including dependencies and test scripts, and run from the live repository root with a separate copy of the script. Use full SHA values independently confirmed on the host. Only use an audited candidate that contains the current live HEAD. Keep the state directory outside the checkout.

```sh
python3 "$BRIDGE" doctor --pm2
python3 "$BRIDGE" preview --pm2 --baseline "$LIVE_SHA" --candidate "$REVIEWED_SHA"
```

The private preview directory in the status report contains a verified Git bundle of the live branch, separate binary-capable patches of staged, unstaged and combined tracked edits, untracked file copies, and a detached candidate clone with no push remote. Keep all of it private. Avoid editing the checkout during the snapshot. Ignored data and configuration stay on the host and need independent backups. Confirm backup coverage before making any live changes.

The script attempts to apply the combined tracked edits with a three-way merge in the clone. Untracked files stay separate and require manual review. Conflicts stop the preview. Resolve them only in the private candidate, review the staged diff and any missing untracked code, then run `npm ci --ignore-scripts --no-audit --no-fund` and `npm test` there. Do not copy production data into tests. The clone isolates files, not account permissions. Test commands run as your user.

A passing preview is evidence for a separately reviewed first deployment. It does not authorize a release or change what the timer accepts. The initial dependency upgrade, configuration backup and reconciliation of local edits require a separate supervised rollout. For subsequent automatic checks use a clean live branch containing the integrated candidate, an approved release ref and the safeguards below. Never schedule preview as a timer.


## Approval and trust

Protect deploy/approved on GitHub before enabling updates. Restrict creation and pushes to trusted release maintainers, require review, and disable force pushes and deletion. A maintainer advances this branch only to an explicitly approved commit already on codex/compact-workspace. Ordinary development pushes alone do nothing. A missing approval branch is idle. Anyone controlling both branches can run code as the service account, including via npm test in check mode. A worktree isolates files, not permissions. Use read-only GitHub credentials on the host, verify the SSH host key and test unattended access from the user manager. Do not approve data migrations or dependency changes for automatic rollout.

## One-time setup after verification

Copy the reviewed script outside the app so releases cannot accidentally change the updater. Replace UNIT.service with the verified existing unit throughout. Set PATH in the service below to include the actual node and npm directory first.

```sh
install -Dm700 scripts/release-bridge.py "$HOME/.local/lib/ultranote/release-bridge.py"
python3 "$HOME/.local/lib/ultranote/release-bridge.py" doctor --unit UNIT.service
python3 "$HOME/.local/lib/ultranote/release-bridge.py" check --unit UNIT.service
```

Check mode fetches into private Git refs, tests an isolated merge using a copy of installed dependencies and records status. It never switches the live checkout or restarts the app. A missing approval branch skips staging and tests. Verify the first approved candidate in check mode before enabling apply.

Create ~/.config/systemd/user/ultranote-release.service with the following contents.

```ini
[Unit]
Description=Check approved UltraNote releases

[Service]
Type=oneshot
WorkingDirectory=/absolute/path/to/UltraNote
Environment=PATH=/usr/local/bin:/usr/bin:/bin
ExecStart=/usr/bin/python3 %h/.local/lib/ultranote/release-bridge.py check --unit UNIT.service
UMask=0077
TimeoutStartSec=infinity
```

Create ~/.config/systemd/user/ultranote-release.timer with the following contents.

```ini
[Unit]
Description=Poll for approved UltraNote releases

[Timer]
OnStartupSec=5min
OnUnitInactiveSec=30min

[Install]
WantedBy=timers.target
```

```sh
systemctl --user daemon-reload
systemctl --user start ultranote-release.service
cat "$HOME/.local/state/ultranote-release/status.json"
```

Only after authorization for unattended updates and a successful staged test, change check to apply in ExecStart. Then run the following.

```sh
systemctl --user daemon-reload
systemctl --user enable --now ultranote-release.timer
systemctl --user list-timers ultranote-release.timer
```

The timer runs while the user manager is active. Pause with `systemctl --user disable --now ultranote-release.timer`. Let any active update finish. Keep edits and other backup jobs away from deployment windows.

## Operation and recovery

Read ~/.local/state/ultranote-release/status.json and `journalctl --user -u ultranote-release.service`. During apply the service stops for the backup, fast-forward and restart. Captures may fail during downtime, especially on large attachment collections. Check free space first. Private backup folders accumulate until manually archived or removed. Continue independent nightly backups.

The updater rejects changes to package manifests, lockfile and selected runtime paths. Failed staging leaves the running app alone. After a failed activation it attempts to restart the prior code, checks the listener and login and blocks another attempt at that release. It never automatically restores data over newer writes. If interrupted or rollback fails, pause the timer, inspect HEAD, Git status, the before commit, backup and service logs before recovering manually. Clear failed-release in the state directory only after investigating. A login check cannot verify saved captures, authentication or model inference. Smoke-test these independently after initial deployment.

Run isolated updater tests with `python3 -B scripts/test_release_bridge.py` under Node 24.
