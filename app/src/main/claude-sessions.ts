// Claude Code'un diske yazdığı oturumları listeler (salt okunur): ~/.claude/projects/<klasör>/<id>.jsonl
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs';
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

// Kayıttaki klasörler en yeniden eskiye. Kabuk alt klasöre geçmiş ya da klasör taşınmış olabilir.
export function cwds(text: string): string[] {
  const all: string[] = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith('{')) continue;
    try {
      const row = JSON.parse(line) as { cwd?: unknown };
      if (typeof row.cwd === 'string' && all.at(-1) !== row.cwd) all.push(row.cwd);
    } catch {
      // yarım satır
    }
  }
  return [...new Set(all.reverse())];
}
export const lastCwd = (text: string) => cwds(text)[0] ?? '';

// Claude masaüstü uygulamasının kendi kaydı: kullanıcının verdiği başlık ve klasör.
interface Desktop {
  title: string;
  cwd: string;
}
export function desktopSessions(home: string): Map<string, Desktop> {
  const out = new Map<string, Desktop>();
  const root = join(home, 'Library', 'Application Support', 'Claude', 'claude-code-sessions');
  try {
    for (const a of readdirSync(root)) {
      for (const b of readdirSync(join(root, a))) {
        for (const f of readdirSync(join(root, a, b))) {
          if (!f.startsWith('local_') || !f.endsWith('.json')) continue;
          try {
            const d = JSON.parse(readFileSync(join(root, a, b, f), 'utf8')) as { cliSessionId?: unknown; title?: unknown; cwd?: unknown };
            if (validId(d.cliSessionId)) out.set(d.cliSessionId, { title: typeof d.title === 'string' ? d.title : '', cwd: typeof d.cwd === 'string' ? d.cwd : '' });
          } catch {
            // bozuk kayıt
          }
        }
      }
    }
  } catch {
    // masaüstü uygulaması yok ya da başka sistem
  }
  return out;
}

export function listClaudeSessions(home: string): ClaudeSession[] {
  const root = join(home, '.claude', 'projects');
  const found: ClaudeSession[] = [];
  const desk = desktopSessions(home);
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
        const known = desk.get(f.id);
        // Klasör adıyla uyuşan ve var olan en yeni klasör seçilir; kabuk alt klasöre geçmiş olabilir.
        const cwd = [known?.cwd ?? '', ...cwds(chunk(f.file, HEAD, 'end')), first.cwd].find((c) => c && encodeDir(c) === dir && existsSync(c));
        if (!cwd) continue;
        found.push({ id: f.id, cwd, title: known?.title || first.title || f.id.slice(0, 8), updated: f.mtime });
      } catch {
        // okunamayan kayıt listeye girmez
      }
    }
  }
  return found.sort((a, b) => b.updated - a.updated).slice(0, TOTAL);
}
