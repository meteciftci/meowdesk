import assert from 'node:assert';
import { test } from 'node:test';
import { launch } from './launch.ts';
import { DEFAULTS, merge } from './settings.ts';
import { setupCommand } from './tools.ts';

const hooks = { claude: ['--settings', 's.json'], codex: ['-c', 'x'], agy: ['--add-dir', 'd'] };

test('bozuk ve tanınmayan ayar alınmaz', () => {
  const s = merge(DEFAULTS, { claudeMode: 'bypassPermissions', maxAgents: 999, theme: 'pembe', custom: [{ id: 'a', name: '', command: 'x' }], extra: 1 });
  assert.deepStrictEqual(s, DEFAULTS);
  assert.strictEqual(merge(DEFAULTS, { models: { claude: ' opus ' } }).models.claude, 'opus');
});

test('ayarlar komut satırına geçer', () => {
  const s = merge(DEFAULTS, { models: { claude: 'opus' }, claudeMode: 'plan', paths: { codex: '/x/codex' }, custom: [{ id: 'o', name: 'Open', command: 'opencode' }] });
  assert.deepStrictEqual(launch('claude', '', s, hooks)!.args, ['--settings', 's.json', '--model', 'opus', '--permission-mode', 'plan']);
  assert.strictEqual(launch('codex', '', s, hooks)!.file, '/x/codex');
  assert.ok(launch('custom', 'o', s, hooks)!.args.includes('opencode'));
  assert.strictEqual(launch('custom', 'yok', s, hooks), null);
});

test('giriş komutu elle verilen yolu tırnaklar', () => {
  assert.strictEqual(setupCommand('claude', 'login', DEFAULTS.paths), 'claude auth login');
  assert.strictEqual(setupCommand('codex', 'login', { ...DEFAULTS.paths, codex: "/a b/codex" }), process.platform === 'win32' ? '"/a b/codex" login' : "'/a b/codex' login");
  assert.strictEqual(setupCommand('git', 'login', DEFAULTS.paths), undefined);
});
