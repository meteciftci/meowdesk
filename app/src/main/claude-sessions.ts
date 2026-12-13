// Claude Code'un diske yazdığı oturumları listeler (salt okunur): ~/.claude/projects/<klasör>/<id>.jsonl
import { closeSync, existsSync, fstatSync, openSync, readSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { ClaudeSession } from '../shared/types.ts';

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEAD = 96 * 1024;
const PER_DIR = 15;
const TOTAL = 40;

export const validId = (id: unknown): id is string => typeof id === 'string' && ID.test(id);

// Kaydın ilk bölümünden çalışma klasörü ile ilk kullanıcı mesajını çıkarır.
export function readHead(text: string): { cwd: string; title: string } {
  let cwd = '';
  let title = '';
  for (const line of text.split('\n')) {
    if (!line.startsWith('{')) continue;
    let row: { cwd?: unknown; type?: unknown; isSidechain?: unknown; message?: { content?: unknown } };
    try {
      row = JSON.parse(line);
    } catch {
      continue; // 96 KB'ta kesilen son satır
    }
    if (!cwd && typeof row.cwd === 'string') cwd = row.cwd;
    if (!title && row.type === 'user' && !row.isSidechain) {
      const content = row.message?.content;
      const raw = typeof content === 'string' ? content : Array.isArray(content) ? content.map((c: { text?: unknown }) => (typeof c?.text === 'string' ? c.text : '')).join(' ') : '';
      const clean = raw.replace(/<[^>]+>[\s\S]*?<\/[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      if (clean && !clean.startsWith('Caveat:')) title = clean.slice(0, 120);
    }
    if (cwd && title) break;
  }
  return { cwd, title };
}

function chunk(file: string, size: number, from: 'start' | 'end'): string {
  const fd = openSync(file, 'r');
  try {
    const start = from === 'end' ? Math.max(0, fstatSync(fd).size - size) : 0;
    const buf = Buffer.alloc(size);
    return buf.subarray(0, readSync(fd, buf, 0, size, start)).toString('utf8');
  } finally {
    closeSync(fd);
  }
}

// Klasör adı çalışma klasörünün kodlanmış hâlidir; oturum o klasörde sürdürülebilir.
export const encodeDir = (cwd: string) => cwd.replace(/[^a-zA-Z0-9]/g, '-');

// Oturum sonradan taşınmış/yeniden adlandırılmış klasörde sürmüş olabilir: son klasör geçerlidir.
export function lastCwd(text: string): string {
  let cwd = '';
  for (const line of text.split('\n')) {
    if (!line.startsWith('{')) continue;
    try {
      const row = JSON.parse(line) as { cwd?: unknown };
      if (typeof row.cwd === 'string') cwd = row.cwd;
    } catch {
      // yarım satır
    }
  }
  return cwd;
}

export function listClaudeSessions(home: string): ClaudeSession[] {
  const root = join(home, '.claude', 'projects');
  const found: ClaudeSession[] = [];
  let dirs: string[] = [];
  try {
    dirs = readdirSync(root);
  } catch {
    return [];
  }
  for (const dir of dirs) {
    let files: { id: string; file: string; mtime: number; size: number }[] = [];
    try {
      files = readdirSync(join(root, dir))
        .filter((f) => f.endsWith('.jsonl') && validId(f.slice(0, -6)))
        .map((f) => {
          const file = join(root, dir, f);
          const st = statSync(file);
          return { id: f.slice(0, -6), file, mtime: st.mtimeMs, size: st.size };
        })
        .filter((f) => f.size > 0)
        .sort((a, b) => b.mtime - a.mtime)
        .slice(0, PER_DIR);
    } catch {
      continue;
    }
    for (const f of files) {
      try {
        const first = readHead(chunk(f.file, HEAD, 'start'));
        const title = first.title;
        // Önce son klasör, klasör adıyla uyuşan ve var olan ilk aday seçilir.
        const cwd = [lastCwd(chunk(f.file, HEAD, 'end')), first.cwd].find((c) => c && encodeDir(c) === dir && existsSync(c));
        if (!cwd || !title) continue;
        found.push({ id: f.id, cwd, title, updated: f.mtime });
      } catch {
        // okunamayan kayıt listeye girmez
      }
    }
  }
  return found.sort((a, b) => b.updated - a.updated).slice(0, TOTAL);
}
