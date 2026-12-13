import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { cwds, encodeDir, lastCwd, listClaudeSessions, readHead, validId } from './claude-sessions.ts';

const ID = '50e50cf4-ba46-49a8-802f-e4d943918a38';

test('validId yalnız oturum kimliği biçimini kabul eder', () => {
  assert.equal(validId(ID), true);
  assert.equal(validId('../../etc/passwd'), false);
  assert.equal(validId('--dangerous'), false);
  assert.equal(validId(5), false);
});

test('readHead klasörü ve ilk kullanıcı mesajını bulur, etiketleri ve yan zinciri atlar', () => {
  const text = [
    JSON.stringify({ type: 'summary' }),
    JSON.stringify({ type: 'user', isSidechain: true, cwd: '/a', message: { content: 'yan zincir' } }),
    JSON.stringify({ type: 'user', cwd: '/a', message: { content: '<system-reminder>x</system-reminder> Merhaba   dünya' } }),
    '{"kesik',
  ].join('\n');
  assert.deepEqual(readHead(text), { cwd: '/a', title: 'Merhaba dünya' });
});

test('listClaudeSessions var olan klasörleri en yeni başta listeler', () => {
  const home = mkdtempSync(join(tmpdir(), 'md-home-'));
  const work = mkdtempSync(join(tmpdir(), 'md-work-'));
  const dir = join(home, '.claude', 'projects', encodeDir(work));
  mkdirSync(dir, { recursive: true });
  const row = (cwd: string) => JSON.stringify({ type: 'user', cwd, message: { content: 'selam' } }) + '\n';
  writeFileSync(join(dir, `${ID}.jsonl`), row(work));
  writeFileSync(join(dir, '11111111-1111-1111-1111-111111111111.jsonl'), row('/yok/boyle/klasor'));
  writeFileSync(join(dir, 'notes.jsonl'), row(work));
  const list = listClaudeSessions(home);
  assert.equal(list.length, 1);
  assert.equal(list[0]!.id, ID);
  assert.equal(list[0]!.cwd, work);
  assert.deepEqual(listClaudeSessions(join(home, 'yok')), []);
});

test('lastCwd son satırdaki klasörü verir; kesik satırı yok sayar', () => {
  const text = ['{"cwd":"/eski"}', '{"cwd":"/yeni"}', '{"cwd'].join('\n');
  assert.equal(lastCwd(text), '/yeni');
});

test('klasör adıyla uyuşmayan kayıt listelenmez', () => {
  const home = mkdtempSync(join(tmpdir(), 'md-home-'));
  const work = mkdtempSync(join(tmpdir(), 'md-work-'));
  const dir = join(home, '.claude', 'projects', 'baska-klasor');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${ID}.jsonl`), JSON.stringify({ type: 'user', cwd: work, message: { content: 'selam' } }) + '\n');
  assert.deepEqual(listClaudeSessions(home), []);
});

test('cwds en yeniden eskiye benzersiz klasörleri verir', () => {
  assert.deepEqual(cwds(['{"cwd":"/a"}', '{"cwd":"/b"}', '{"cwd":"/a"}'].join('\n')), ['/a', '/b']);
});

test('başlıksız ya da alt klasöre geçmiş oturum da listelenir; masaüstü başlığı öncelikli', () => {
  const home = mkdtempSync(join(tmpdir(), 'md-home-'));
  const work = mkdtempSync(join(tmpdir(), 'md-work-'));
  const dir = join(home, '.claude', 'projects', encodeDir(work));
  mkdirSync(dir, { recursive: true });
  const rows = [{ type: 'user', cwd: '/eski/ad', message: { content: [] } }, { type: 'x', cwd: work }, { type: 'x', cwd: join(work, 'alt') }];
  writeFileSync(join(dir, `${ID}.jsonl`), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  assert.equal(listClaudeSessions(home)[0]!.cwd, work);
  assert.equal(listClaudeSessions(home)[0]!.title, ID.slice(0, 8));
  const desk = join(home, 'Library', 'Application Support', 'Claude', 'claude-code-sessions', 'a', 'b');
  mkdirSync(desk, { recursive: true });
  writeFileSync(join(desk, 'local_1.json'), JSON.stringify({ cliSessionId: ID, title: 'Benim adım', cwd: work }));
  assert.equal(listClaudeSessions(home)[0]!.title, 'Benim adım');
});
