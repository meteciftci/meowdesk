import assert from 'node:assert';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { findVault, newer, readVersion } from './beyin.ts';

test('sürümler sayıyla karşılaştırılır', () => {
  assert.ok(newer('3.25.2', '3.23.0'));
  assert.ok(newer('3.10.0', '3.9.9'));
  assert.ok(!newer('3.23.0', '3.23.0'));
  assert.ok(!newer('3.22.9', '3.23.0'));
});

test('kasa kayıtlı klasörde ya da ev dizininin altında bulunur', () => {
  const home = mkdtempSync(path.join(tmpdir(), 'meow-home-'));
  const vault = path.join(home, 'Beynim');
  mkdirSync(vault);
  mkdirSync(path.join(home, 'Documents'));
  writeFileSync(path.join(home, 'Documents', '.beyin-version'), '9.9.9');
  assert.strictEqual(findVault('', home), '');
  writeFileSync(path.join(vault, '.beyin-version'), '3.23.0\n');
  assert.strictEqual(readVersion(vault), '3.23.0');
  assert.strictEqual(findVault('', home), vault);
  assert.strictEqual(findVault('/yok/klasor', home), vault);
});

test('bozuk sürüm dosyası kurulu sayılmaz', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'meow-v-'));
  writeFileSync(path.join(dir, '.beyin-version'), 'merhaba');
  assert.strictEqual(readVersion(dir), '');
});
