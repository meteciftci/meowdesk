import assert from 'node:assert';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { brainNote, brainOverview, latestCards, section } from './brain-read.ts';

const vault = () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'meow-vault-'));
  mkdirSync(path.join(dir, 'Companion'));
  mkdirSync(path.join(dir, 'notes'));
  writeFileSync(path.join(dir, 'Companion', 'Threads.md'), '# Threads\n\n## Active Threads\n### A\n- açık\n\n## Closed Threads\n- bitti\n');
  writeFileSync(path.join(dir, 'Companion', 'Last-Session.md'), '# Son oturum\n\n## yeni\n- bir\n\n## orta\n- iki\n\n## eski\n- üç\n');
  writeFileSync(path.join(dir, 'notes', 'a.md'), '# A');
  writeFileSync(path.join(dir, 'notes', 'b.md'), '---\n{}\n---\n# B');
  writeFileSync(path.join(dir, 'secret.txt'), 'gizli');
  return dir;
};

test('açık konular ve son iki kart okunur', () => {
  const o = brainOverview(vault());
  assert.ok(o.threads.includes('### A') && !o.threads.includes('bitti'));
  assert.ok(o.session.includes('## yeni') && o.session.includes('## orta') && !o.session.includes('eski'));
  assert.deepStrictEqual(brainOverview(mkdtempSync(path.join(tmpdir(), 'meow-empty-'))).threads, '');
  assert.strictEqual(section('## X\nm', /Y/), '');
  assert.strictEqual(latestCards('# t\n'), '');
});

test('not okuma kasanın dışına ve gizli yollara çıkmaz', () => {
  const dir = vault();
  assert.strictEqual(brainNote(dir, 'notes/a.md')?.text, '# A');
  assert.strictEqual(brainNote(dir, 'notes/b.md')?.text, '# B');
  for (const bad of ['../x.md', '/etc/passwd.md', 'secret.txt', '.beyin-runtime.md', 'notes/../../x.md', '']) assert.strictEqual(brainNote(dir, bad), null, bad);
  const outside = mkdtempSync(path.join(tmpdir(), 'meow-out-'));
  writeFileSync(path.join(outside, 'dis.md'), 'dışarıda');
  symlinkSync(path.join(outside, 'dis.md'), path.join(dir, 'notes', 'bag.md'));
  assert.strictEqual(brainNote(dir, 'notes/bag.md'), null);
  // Kasa içinde ama gizli klasördeki dosyaya işaret eden bağ da reddedilir.
  mkdirSync(path.join(dir, '.obsidian'));
  writeFileSync(path.join(dir, '.obsidian', 'gizli.md'), 'gizli');
  symlinkSync(path.join(dir, '.obsidian', 'gizli.md'), path.join(dir, 'notes', 'gizliye.md'));
  assert.strictEqual(brainNote(dir, 'notes/gizliye.md'), null);
  // Threads.md kasa dışına bağlıysa özet boş döner.
  const linked = vault();
  writeFileSync(path.join(outside, 'T.md'), '## Active\nsızdı');
  rmSync(path.join(linked, 'Companion', 'Threads.md'));
  symlinkSync(path.join(outside, 'T.md'), path.join(linked, 'Companion', 'Threads.md'));
  assert.ok(!brainOverview(linked).threads.includes('sızdı'));
});
