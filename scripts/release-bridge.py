"""Opt-in Linux user-service updater. Run without arguments for read-only checks."""
import argparse
import datetime
import fcntl
import http.client
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time

CHANNEL = 'refs/heads/deploy/approved'
SOURCE = 'refs/heads/codex/compact-workspace'
STATE = Path.home() / '.local/state/ultranote-release'
REMOTE = {'git@github.com:tvpian/Ultranote_Lite.git',
          'https://github.com/tvpian/Ultranote_Lite.git'}
ENV = dict(os.environ, GIT_TERMINAL_PROMPT='0', GIT_OPTIONAL_LOCKS='0',
           GIT_SSH_COMMAND='ssh -oBatchMode=yes -oStrictHostKeyChecking=yes')


def run(*args, cwd=None, allowed=(0,), timeout=90):
    p = subprocess.run(args, cwd=cwd, env=ENV, stdin=subprocess.DEVNULL,
                       capture_output=True, text=True, errors='replace', timeout=timeout)
    if p.returncode not in allowed:
        raise RuntimeError(' '.join(args[:2]) + ' failed (exit %d)' % p.returncode)
    return p.stdout.strip()


def git(*args, **kwargs):
    return run('git', *args, **kwargs)


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def healthy():
    client = http.client.HTTPConnection('127.0.0.1', 3366, timeout=3)
    try:
        client.request('GET', '/login')
        response = client.getresponse()
        return response.status == 200 and b'UltraNote' in response.read(65536)
    except (OSError, http.client.HTTPException):
        return False
    finally:
        client.close()


def service(unit, action):
    run('systemctl', '--user', action, unit)


def listener():
    sockets = run('ss', '-H', '-ltnp', 'sport = :3366')
    pids = set(re.findall(r'pid=(\d+)', sockets))
    require(len(pids) == 1, 'Could not identify one listener on 3366')
    return int(pids.pop())


def check_service(unit):
    require(re.fullmatch(r'[a-zA-Z0-9][\w@.-]*\.service', unit), 'Invalid user service')
    service(unit, 'is-active')
    pid = int(run('systemctl', '--user', 'show', '-p', 'MainPID', '--value', unit))
    require(pid > 1 and listener() == pid and Path('/proc/%d/cwd' % pid).samefile('.'),
            'Service working directory does not match checkout')
    require(Path('/proc/%d/exe' % pid).samefile(shutil.which('node')),
            'Service must run the same Node executable directly')
    require(healthy(), 'UltraNote login check failed on port 3366')


def doctor(unit):
    checks = {
        'Checkout': lambda: git('rev-parse', '--show-toplevel'),
        'Branch': lambda: git('branch', '--show-current'),
        'HEAD': lambda: git('rev-parse', 'HEAD'),
        'Behind / ahead': lambda: git('rev-list', '--left-right', '--count', '@{u}...HEAD'),
        'Changed or untracked paths': lambda: len(git('status', '--porcelain').splitlines()),
        'Node (use 24 LTS)': lambda: run('node', '-v'),
        'npm': lambda: run('npm', '-v'),
        'Database present': lambda: Path('data.json').is_file(),
        'Attachments present': lambda: Path('attachments').is_dir(),
        'Local backup checkout present': lambda: (Path.home() / '.local/share/ultranote-data/.git').exists(),
        'Listener PID': listener,
        'Listener working directory': lambda: Path('/proc/%d/cwd' % listener()).resolve(strict=True),
        'Listener executable': lambda: Path('/proc/%d/exe' % listener()).resolve(strict=True),
        'Login responds on 3366': healthy,
        'User systemd accessible': lambda: run('systemctl', '--user', 'list-units', '--no-pager') is not None,
        'GitHub access': lambda: git('remote', 'get-url', 'origin') in REMOTE and
                                bool(git('ls-remote', 'origin', 'HEAD', timeout=20)),
    }
    if unit:
        checks['Service matches checkout'] = lambda: check_service(unit) is None
    for label, check in checks.items():
        try:
            print(label, '=', check())
        except Exception as exc:
            print(label, '=', 'unverified', type(exc).__name__)


def clean(branch, head):
    require(git('branch', '--show-current') == branch and git('rev-parse', 'HEAD') == head,
            'Branch or HEAD changed')
    require(not git('status', '--porcelain', '--untracked-files=all'), 'Local changes. Review manually')
    for marker in ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply']:
        require(not Path(git('rev-parse', '--git-path', marker)).exists(), 'Git operation in progress')


def backup(folder):
    folder.mkdir(mode=0o700)
    for item in ['data.json', 'attachments']:
        run('cp', '-a', '--reflink=auto', '--', item, str(folder), timeout=1800)
    with (folder / 'data.json').open() as file:
        json.load(file)


def start(unit):
    service(unit, 'start')
    for _ in range(20):
        if healthy():
            check_service(unit)
            return
        time.sleep(1)
    raise RuntimeError('Login did not recover')


def activate(unit, branch, old, new, folder):
    clean(branch, old)
    check_service(unit)
    service(unit, 'stop')
    try:
        require(not run('ss', '-H', '-ltn', 'sport = :3366') and not healthy(), 'Another process is serving UltraNote')
        backup(folder)
        clean(branch, old)
        git('merge', '--ff-only', '--no-overwrite-ignore', new)
        start(unit)
    except Exception as error:
        current = git('rev-parse', 'HEAD')
        if current == new:
            service(unit, 'stop')
            clean(branch, new)
            git('reset', '--keep', old)
        else:
            require(current == old, 'Unexpected HEAD. Inspect manually')
        start(unit)
        raise RuntimeError('Previous version restarted. ' + str(error)) from error


def update(args, status):
    old = git('rev-parse', 'HEAD')
    status['before'] = old
    require(Path(git('rev-parse', '--show-toplevel')).samefile('.'), 'Run at checkout root')
    require(git('remote', 'get-url', 'origin') in REMOTE, 'Unexpected origin')
    require(git('rev-parse', '--is-shallow-repository') == 'false', 'Full Git history required')
    clean(args.branch, old)
    require(run('node', '-v').startswith('v24.'), 'Use Node 24 LTS')
    check_service(args.unit)
    require(Path('data.json').is_file() and Path('attachments').is_dir() and
            Path('node_modules').is_dir(), 'Missing runtime files')
    require(not any(Path(p).is_symlink() for p in ('data.json', 'attachments', 'node_modules')),
            'Review symlinked runtime paths manually')
    release = git('ls-remote', '--refs', 'origin', CHANNEL)
    if not release:
        return 'No approved release'
    target = release.split()[0]
    status['release'] = target
    git('fetch', '--no-tags', '--no-write-fetch-head', 'origin',
        CHANNEL + ':refs/ultranote/approved', SOURCE + ':refs/ultranote/source')
    require(git('rev-parse', 'refs/ultranote/approved') == target, 'Release moved during fetch')
    git('merge-base', '--is-ancestor', target, 'refs/ultranote/source')
    git('merge-base', '--is-ancestor', args.baseline, target)
    git('merge-base', '--is-ancestor', args.baseline, old)
    last = STATE / 'last-success'
    if last.exists():
        prior = last.read_text().strip()
        git('merge-base', '--is-ancestor', prior, target)
        git('merge-base', '--is-ancestor', prior, old)
    if git('merge-base', old, target) == target:
        return 'Already included'
    blocked = STATE / 'failed-release'
    require(not blocked.exists() or blocked.read_text().strip() != target,
            'Failed release paused for review')
    with tempfile.TemporaryDirectory(dir=STATE) as tmp:
        stage = Path(tmp) / 'stage'
        git('worktree', 'add', '--detach', str(stage), old)
        try:
            git('merge', '--no-edit', '--no-gpg-sign', target, cwd=stage)
            new = git('rev-parse', 'HEAD', cwd=stage)
            git('diff', '--quiet', old, new, '--', 'package*.json', 'npm-shrinkwrap.json',
                '.npmrc', '.env*', 'data.json*', 'attachments', 'node_modules', '.session*',
                'backups', '.snapshots', 'backup.sh', 'ecosystem.config.js', '.gitmodules')
            run('cp', '-a', '--reflink=auto', 'node_modules', str(stage), timeout=600)
            run('npm', 'test', cwd=stage, timeout=900)
            require(git('rev-parse', 'HEAD', cwd=stage) == new and not
                    git('status', '--porcelain', '-uno', cwd=stage), 'Tests changed staged code')
            if args.mode == 'check':
                return 'Candidate passed. No deployment'
            folder = STATE / ('backup-%d-%s' % (time.time_ns(), old[:12]))
            status['backup'] = str(folder)
            blocked.write_text(target)
            activate(args.unit, args.branch, old, new, folder)
            last.write_text(target)
            blocked.unlink()
            return 'Deployed'
        finally:
            git('worktree', 'remove', '--force', str(stage))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=['doctor', 'check', 'apply'], default='doctor', nargs='?')
    parser.add_argument('--unit', default='')
    parser.add_argument('--branch', default='codex/workspace-search-sync')
    parser.add_argument('--baseline', default='7f75da15571addfcd732db58ffa1b952ac00a98a')
    args = parser.parse_args()
    if args.mode == 'doctor':
        doctor(args.unit)
        return 0
    require(args.unit and re.fullmatch('[a-f0-9]{40}', args.baseline), 'Provide unit and baseline')
    os.umask(0o077)
    STATE.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (STATE / 'lock').open('w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        status = dict(mode=args.mode, time=datetime.datetime.now(datetime.timezone.utc).isoformat())
        try:
            status['result'] = update(args, status)
            code = 0
        except Exception as exc:
            status['result'] = 'Stopped. ' + str(exc)
            code = 1
        report = json.dumps(status, indent=2)
        (STATE / 'status.tmp').write_text(report)
        (STATE / 'status.tmp').replace(STATE / 'status.json')
        print(report)
        return code


if __name__ == '__main__':
    sys.exit(main())
