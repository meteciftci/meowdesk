import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createStore } from './store.ts';

test('açık oturumlar kaydedilir ve sonraki açılışta önceki olarak gelir', () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'meow-')), 'm.json');
  const first = createStore(file, 'tr');
  assert.deepEqual(first.previous, []);
  const item = { project: '/p', kind: 'claude' as const, claudeId: 'abc', lead: true, label: 'Müdür' };
  first.remember([item]);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).open, [item]);
  assert.deepEqual(createStore(file, 'tr').previous, [item]);
});
