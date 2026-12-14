import assert from 'node:assert/strict';
import { test } from 'node:test';
import { launch } from './launch.ts';
import { DEFAULTS } from './settings.ts';

const hooks = { claude: [], codex: [], agy: [] };
const args = (remote: boolean, resume?: { id: string; fork: boolean }) => launch('claude', '', { ...DEFAULTS, claudeRemote: remote }, hooks, { resume })!.args;

test('Uzaktan Kontrol yalnız ayar açıkken eklenir', () => {
  assert.ok(!args(false).includes('--remote-control'));
  assert.ok(args(true).includes('--remote-control'));
});

test('içe aktarılan oturum kimlikle sürdürülür, istenirse kopyalanır', () => {
  const id = '50e50cf4-ba46-49a8-802f-e4d943918a38';
  assert.deepEqual(args(false, { id, fork: false }).filter((a) => a === '--resume' || a === id || a === '--fork-session'), ['--resume', id]);
  assert.ok(args(false, { id, fork: true }).includes('--fork-session'));
});

test('Müdür Claude açılışına Meowdesk yönergesi eklenir, düz oturuma eklenmez', () => {
  const lead = launch('claude', '', DEFAULTS, hooks, { choice: DEFAULTS.manager })!.args;
  const i = lead.indexOf('--append-system-prompt');
  assert.ok(i >= 0 && lead[i + 1]!.includes('open_agent'));
  assert.ok(!launch('claude', '', DEFAULTS, hooks)!.args.includes('--append-system-prompt'));
});
