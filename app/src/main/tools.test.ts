import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULTS } from './settings.ts';
import { setupCommand, versionOf } from './tools.ts';

test('sürüm yazısından numara okunur', () => {
  assert.equal(versionOf('2.1.346 (Claude Code)'), '2.1.346');
  assert.equal(versionOf('codex-cli 0.177.4\n'), '0.177.4');
  assert.equal(versionOf('1.5.30'), '1.5.30');
  assert.equal(versionOf('bilinmiyor'), '');
});

test('güncelleme komutu araçların kendi update komutudur; git için yoktur', () => {
  assert.equal(setupCommand('claude', 'update', DEFAULTS.paths), 'claude update');
  assert.equal(setupCommand('codex', 'update', DEFAULTS.paths), 'codex update');
  assert.equal(setupCommand('agy', 'update', DEFAULTS.paths), 'agy update');
  assert.equal(setupCommand('git', 'update', DEFAULTS.paths), undefined);
});
