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

test('işçi Müdür izin modunu ve seçtiği modeli devralır', () => {
  const run = (kind: 'claude' | 'codex' | 'agy', mode: string) => launch(kind, '', DEFAULTS, hooks, { task: 't', worker: { model: 'm1', effort: 'high', mode: mode as 'plan' } })!.args.join(' ');
  assert.match(run('claude', 'acceptEdits'), /--permission-mode acceptEdits/);
  assert.match(run('claude', ''), /--model m1/);
  assert.match(run('codex', 'plan'), /-s read-only/);
  assert.match(run('codex', 'auto'), /--approve-for-me/);
  assert.match(run('agy', 'acceptEdits'), /--mode accept-edits/);
  assert.doesNotMatch(run('agy', ''), /--mode /);
});

test('yeni Claude oturumu bilinen kimlikle açılır, sürdürülen oturuma kimlik eklenmez', () => {
  const run = (resume?: { id: string; fork: boolean }) => launch('claude', '', DEFAULTS, hooks, { sessionId: 'abc', resume })!.args;
  assert.deepEqual(run().filter((a) => a === '--session-id' || a === 'abc'), ['--session-id', 'abc']);
  assert.ok(!run({ id: '50e50cf4-ba46-49a8-802f-e4d943918a38', fork: false }).includes('--session-id'));
});
