"""Run with python3 scripts/test_release_bridge.py. No real service or network."""
import importlib.util
import os
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('bridge', Path(__file__).with_name('release-bridge.py'))
b = importlib.util.module_from_spec(spec)
spec.loader.exec_module(b)


class Deployment(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(root)
        self.remote = root / 'remote'
        b.STATE = root / 'state'
        b.STATE.mkdir()
        b.REMOTE = {str(self.remote)}
        b.ENV.update(GIT_AUTHOR_NAME='Test', GIT_AUTHOR_EMAIL='test@example.org',
                     GIT_COMMITTER_NAME='Test', GIT_COMMITTER_EMAIL='test@example.org',
                     GIT_CONFIG_GLOBAL='/dev/null')
        b.git('init', '-b', 'codex/compact-workspace', str(self.remote))
        os.chdir(self.remote)
        Path('.gitignore').write_text('attachments/\nnode_modules/\ndata.json\n.env\n')
        Path('example').write_text('before')
        Path('package.json').write_text('{"scripts":{"test":"node example.js"}}')
        Path('example.js').write_text("if(require('fs').existsSync('data.json')) process.exit(1)")
        self.base = self.commit()
        self.live = root / 'live'
        b.git('clone', str(self.remote), str(self.live))
        os.chdir(self.live)
        b.git('switch', '-c', 'local')
        Path('local-fix').write_text('keep')
        self.old = self.commit()
        Path('data.json').write_text('{"preserve":true}')
        Path('.env').write_text('private')
        Path('attachments').mkdir()
        Path('attachments/book').write_text('page')
        Path('node_modules').mkdir()
        self.args = SimpleNamespace(unit=b.PM2, branch='local', mode='apply', baseline=self.base)
        self.events = []
        self.original_service = b.service
        self.original_check = b.check_service
        real_run = b.run
        def fake_run(*args, **kwargs):
            return '' if args[0] == 'ss' else real_run(*args, **kwargs)
        mock_run = patch.object(b, 'run', side_effect=fake_run)
        mock_run.start()
        self.addCleanup(mock_run.stop)
        for name, effect in [('service', lambda unit, action: self.events.append(action)),
                             ('healthy', lambda: False), ('check_service', lambda unit: None),
                             ('start', lambda unit: self.events.append('start'))]:
            mock = patch.object(b, name, side_effect=effect)
            mock.start()
            self.addCleanup(mock.stop)

    def commit(self):
        b.git('add', '.')
        b.git('commit', '-m', 'test')
        return b.git('rev-parse', 'HEAD')

    def release(self, path='example', content='after'):
        os.chdir(self.remote)
        Path(path).write_text(content)
        self.target = self.commit()
        b.git('branch', 'deploy/approved')
        os.chdir(self.live)

    def test_missing_channel(self):
        self.assertEqual(b.update(self.args, {}), 'No approved release')
        self.assertFalse(self.events)

    def test_dirty_checkout(self):
        self.release()
        Path('example').write_text('local edits')
        with self.assertRaisesRegex(RuntimeError, 'Local changes'):
            b.update(self.args, {})
        self.assertEqual(Path('example').read_text(), 'local edits')
        self.assertFalse(self.events)

    def test_conflict(self):
        self.release()
        Path('example').write_text('local edits')
        old = self.commit()
        with self.assertRaisesRegex(RuntimeError, 'git merge failed'):
            b.update(self.args, {})
        self.assertEqual(b.git('rev-parse', 'HEAD'), old)
        self.assertFalse(self.events)

    def test_dependency_change(self):
        self.release('package.json', '{}')
        with self.assertRaisesRegex(RuntimeError, 'git diff failed'):
            b.update(self.args, {})
        self.assertFalse(self.events)

    def test_failed_test(self):
        self.release('example.js', 'process.exit(1)')
        with self.assertRaisesRegex(RuntimeError, 'npm test failed'):
            b.update(self.args, {})
        self.assertFalse(self.events)

    def test_success(self):
        self.release()
        self.args.mode = 'check'
        self.assertIn('passed', b.update(self.args, {}))
        self.assertFalse(self.events)
        self.assertEqual(Path('example').read_text(), 'before')
        self.args.mode = 'apply'
        status = {}
        self.assertEqual(b.update(self.args, status), 'Deployed')
        self.assertEqual(Path('example').read_text(), 'after')
        self.assertEqual(Path('local-fix').read_text(), 'keep')
        self.assertEqual(Path('.env').read_text(), 'private')
        for name in ['data.json', 'attachments/book']:
            self.assertEqual((Path(status['backup']) / name).read_bytes(), Path(name).read_bytes())
        self.assertEqual(b.update(self.args, {}), 'Already included')
        self.assertEqual(self.events, ['stop', 'start'])

    def test_backup_failure(self):
        self.release()
        Path('data.json').write_text('invalid')
        with self.assertRaisesRegex(RuntimeError, 'Previous version restarted'):
            b.update(self.args, {})
        self.assertEqual(self.events, ['stop', 'start'])
        self.assertEqual(b.git('rev-parse', 'HEAD'), self.old)

    def test_failed_health(self):
        self.release()
        b.start.side_effect = [RuntimeError('failed health check'), None]
        with self.assertRaisesRegex(RuntimeError, 'Previous version restarted'):
            b.update(self.args, {})
        self.assertEqual(b.git('rev-parse', 'HEAD'), self.old)
        self.assertEqual(Path('example').read_text(), 'before')
        self.assertEqual(b.start.call_count, 2)
        with self.assertRaisesRegex(RuntimeError, 'paused'):
            b.update(self.args, {})


    def make_preview(self):
        b.git("fetch", str(self.live), "local", cwd=self.remote)
        b.git("merge", "--ff-only", "FETCH_HEAD", cwd=self.remote)
        self.release('package-lock.json', '{"lockfileVersion":3,"packages":{"":{}}}')
        self.args.mode = 'preview'
        self.args.baseline = self.old
        self.args.candidate = self.target

    def test_preview_preserves_local_work(self):
        self.make_preview()
        Path('example').write_bytes(b'\0staged')
        b.git('add', 'example')
        Path('example').write_bytes(b'\0edited')
        Path('private').write_text('local')
        before = b.git('status', '--porcelain')
        status = {}
        self.assertIn('Preview passed', b.update(self.args, status))
        folder = Path(status['preview'])
        self.assertEqual((folder / 'candidate/example').read_bytes(), b'\0edited')
        self.assertEqual((folder / 'untracked/private').read_text(), 'local')
        self.assertFalse((folder / 'candidate/private').exists())
        self.assertFalse((folder / 'candidate/.env').exists())
        self.assertEqual(b.git('status', '--porcelain'), before)
        self.assertEqual(b.git('rev-parse', 'HEAD'), self.old)
        self.assertEqual(b.git('show', ':example'), '\0staged')
        self.assertFalse(self.events)

    def test_preview_conflict(self):
        self.make_preview()
        os.chdir(self.remote)
        Path('example').write_text('remote')
        self.args.candidate = self.commit()
        os.chdir(self.live)
        Path('example').write_text('local')
        with self.assertRaisesRegex(RuntimeError, 'git apply failed'):
            b.update(self.args, {})
        self.assertEqual(Path('example').read_text(), 'local')
        self.assertFalse(self.events)

    def test_preview_collision(self):
        self.make_preview()
        Path('package-lock.json').write_text('private')
        with self.assertRaisesRegex(RuntimeError, 'overlaps release'):
            b.update(self.args, {})
        self.assertEqual(Path('package-lock.json').read_text(), 'private')
        self.assertFalse(self.events)

    def test_pm2_actions(self):
        app = dict(pm_id=4, pm2_env=dict(status='online'))
        with patch.object(b, 'service', self.original_service), patch.object(b, 'pm2_app', return_value=app), \
                patch.object(b, 'run') as command:
            b.service(b.PM2, 'stop')
            command.assert_called_once_with('pm2', 'stop', '4')
            app['pm2_env']['status'] = 'stopped'
            b.service(b.PM2, 'start')
            command.assert_called_with('pm2', 'restart', '4')

    def test_pm2_wrong_listener(self):
        app = dict(pid=42, pm2_env=dict(status='online'))
        with patch.object(b, 'pm2_app', return_value=app), patch.object(b, 'listener', return_value=43):
            with self.assertRaisesRegex(RuntimeError, 'does not match'):
                self.original_check(b.PM2)


if __name__ == '__main__':
    unittest.main()
