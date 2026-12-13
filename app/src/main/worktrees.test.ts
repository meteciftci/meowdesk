import assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { createWorktree, diffWorktree, disposable, mergeWorktree, removeWorktree } from './worktrees.ts';

const root = mkdtempSync(path.join(tmpdir(), 'meow test '));
after(() => rmSync(root, { recursive: true, force: true }));

const git = (dir: string, ...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
function repo(name: string) {
  const dir = path.join(root, name);
  execFileSync('git', ['init', '-q', '-b', 'main', dir]);
  git(dir, 'config', 'user.name', 't');
  git(dir, 'config', 'user.email', 't@t');
  git(dir, 'config', 'core.autocrlf', 'false'); // Windows'ta satır sonları değişmesin
  writeFileSync(path.join(dir, 'a.txt'), 'bir\niki\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'ilk');
  return dir;
}
const trees = path.join(root, 'trees');

test('commitsiz klasörde worktree açılmaz', async () => {
  const dir = path.join(root, 'bos');
  execFileSync('git', ['init', '-q', dir]);
  assert.strictEqual(await createWorktree(dir, trees, 'claude'), null);
});

test('fark yeni dosyayı da gösterir; ana dala alınınca worktree silinebilir olur', async () => {
  const project = repo('p');
  const tree = (await createWorktree(project, trees, 'claude'))!;
  assert.ok(await disposable(tree));
  writeFileSync(path.join(tree.path, 'a.txt'), 'bir\nİKİ\n');
  writeFileSync(path.join(tree.path, 'yeni dosya.txt'), 'x\n');
  assert.ok(!(await disposable(tree)));

  const files = await diffWorktree(tree);
  assert.deepStrictEqual(files.map((f) => [f.path, f.added, f.removed]), [['a.txt', 1, 1], ['yeni dosya.txt', 1, 0]]);
  assert.deepStrictEqual(files[0]!.lines.find((l) => l.type === '+'), { type: '+', text: 'İKİ', old: undefined, new: 2 });
  assert.match(git(tree.path, 'status', '--porcelain'), /\?\? /); // gerçek index'e dokunulmadı

  assert.strictEqual(await mergeWorktree(tree, 'feat: değişiklik'), null);
  assert.strictEqual(readFileSync(path.join(project, 'a.txt'), 'utf8'), 'bir\nİKİ\n');
  assert.ok(await disposable(tree));
  await removeWorktree(tree);
  assert.ok(!existsSync(tree.path));
  assert.strictEqual(git(project, 'branch', '--list', 'meow/*').trim(), '');
});

test('çakışmada ana klasör eski haline döner ve iş korunur', async () => {
  const project = repo('c');
  const tree = (await createWorktree(project, trees, 'agy'))!;
  writeFileSync(path.join(tree.path, 'a.txt'), 'ajan\n');
  writeFileSync(path.join(project, 'a.txt'), 'ben\n');
  git(project, 'commit', '-qam', 'ben');
  assert.strictEqual((await mergeWorktree(tree, 'feat: ajan'))!.code, 'conflict');
  assert.strictEqual(git(project, 'status', '--porcelain'), '');
  assert.strictEqual(readFileSync(path.join(project, 'a.txt'), 'utf8'), 'ben\n');
  assert.ok(!(await disposable(tree)));
});
