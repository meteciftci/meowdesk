// Beyin kasasını yalnız okur: açık konular, son oturum, arama ve not görüntüleme.
// Yazma yok; kasayı değiştiren her şey beyin.py komutlarının ve ajanların işidir.
import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { BrainHit, BrainNote, BrainOverview } from '../shared/types.ts';
import { python } from './beyin.ts';

const exec = promisify(execFile);
const MAX_NOTE = 200_000;

// Yalnız kasanın içinde kalan, gizli olmayan Markdown dosyası; sembolik bağ çözüldükten sonra da denetlenir.
function readInside(vault: string, source: string): string | null {
  if (!vault || !source || path.isAbsolute(source) || !source.toLowerCase().endsWith('.md')) return null;
  const hidden = (p: string) => p.split(/[\\/]/).some((part) => part.startsWith('.') || part === '..');
  if (hidden(source)) return null;
  try {
    const root = realpathSync(vault);
    const file = realpathSync(path.join(root, source));
    const rel = path.relative(root, file);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || hidden(rel) || !file.toLowerCase().endsWith('.md')) return null;
    if (statSync(file).size > MAX_NOTE) return null;
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

// Companion klasörü adından değil içeriğinden bulunur (ad kasaya göre değişebilir).
export function companionDir(vault: string) {
  try {
    return readdirSync(vault, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
      .map((d) => path.join(vault, d.name))
      .find((dir) => existsSync(path.join(dir, 'Threads.md')) && existsSync(path.join(dir, 'Last-Session.md'))) ?? '';
  } catch {
    return '';
  }
}

// Başlıkla başlayan bölümü, bir sonraki aynı düzey başlığa kadar alır.
export function section(text: string, title: RegExp) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => /^##\s/.test(l) && title.test(l));
  if (start < 0) return '';
  const end = lines.findIndex((l, i) => i > start && /^##\s/.test(l));
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n').trim();
}

// Son oturum dosyasındaki en yeni iki kart.
export function latestCards(text: string, count = 2) {
  const parts = text.split(/^(?=##\s)/m).filter((p) => /^##\s/.test(p));
  return parts.slice(0, count).join('\n').trim();
}

export function brainOverview(vault: string): BrainOverview {
  const dir = vault && companionDir(vault);
  if (!dir) return { vault, threads: '', session: '' };
  const rel = (name: string) => path.join(path.relative(vault, dir), name);
  const threads = readInside(vault, rel('Threads.md')) ?? '';
  return {
    vault,
    threads: (section(threads, /Active/i) || threads).slice(0, 8000),
    session: latestCards(readInside(vault, rel('Last-Session.md')) ?? '').slice(0, 8000),
  };
}

export async function brainSearch(vault: string, query: string): Promise<BrainHit[]> {
  const q = query.trim().slice(0, 200);
  const py = vault && q ? await python() : null;
  if (!py) return [];
  try {
    const { stdout } = await exec(py[0]!, [...py.slice(1), 'beyin.py', '--vault', vault, '--json', 'context', '--no-sync', '--limit', '8', '--', q], {
      cwd: vault,
      timeout: 30_000,
      maxBuffer: 4_000_000,
    });
    const records: any[] = JSON.parse(stdout).records ?? [];
    return records
      .filter((r) => typeof r.source === 'string' && typeof r.text === 'string')
      .map((r) => ({ source: r.source, title: String(r.title ?? path.basename(r.source, '.md')), text: r.text.slice(0, 400) }));
  } catch {
    return [];
  }
}

export function brainNote(vault: string, source: string): BrainNote | null {
  const text = readInside(vault, source);
  // Dosya başındaki --- ile çevrili üst bilgi bloğu görüntüde gösterilmez.
  return text === null ? null : { source, text: text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim() };
}
