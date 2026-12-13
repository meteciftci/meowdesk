// İkinci Beyin: kasa bulunur, sürümü okunur; yoksa resmi sürüm paketinden kurulur ya da güncellenir.
// Adımlar avenox.io/beyin.md rehberindeki gibidir: paket yalnız avenoxai/avenoxbeyin sürümünden
// indirilir, SHA-256 doğrulanır, güvenli açılır, resmi kurucu çalıştırılır.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { BrainResult, BrainStatus, BrainStep } from '../shared/types.ts';

const exec = promisify(execFile);
const WIN = process.platform === 'win32';
const REPO = 'avenoxai/avenoxbeyin';
const VERSION_FILE = '.beyin-version';
const TAG = /^v(\d+\.\d+\.\d+)$/;

// Mac'te bu klasörlere bakmak sistemin izin sorusunu açar; kasa buralardaysa "Klasör seç" kullanılır.
const SKIP = new Set(['Desktop', 'Documents', 'Downloads', 'Library', 'Movies', 'Music', 'Pictures', 'Public', 'Applications']);

export const newer = (latest: string, current: string) => {
  const a = latest.split('.').map(Number);
  const b = current.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return d > 0;
  }
  return false;
};

export function readVersion(dir: string) {
  try {
    const v = readFileSync(path.join(dir, VERSION_FILE), 'utf8').trim();
    return /^\d+\.\d+\.\d+$/.test(v) ? v : '';
  } catch {
    return '';
  }
}

// Önce kayıtlı klasör, sonra ev dizininin doğrudan altındakiler.
export function findVault(saved: string, home = homedir()) {
  let near: string[] = [];
  try {
    near = readdirSync(home, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.') && !SKIP.has(d.name))
      .map((d) => path.join(home, d.name));
  } catch {}
  return [saved, ...near].find((dir) => dir && readVersion(dir)) ?? '';
}

const CHECK = 'import sys\nsys.exit(0 if sys.version_info >= (3, 11) else 1)';
export async function python() {
  for (const cmd of WIN ? [['py', '-3'], ['python']] : [['python3'], ['python']]) {
    try {
      await exec(cmd[0]!, [...cmd.slice(1), '-c', CHECK], { timeout: 15_000 });
      return cmd;
    } catch {}
  }
  return null;
}

let cached: { at: number; tag: string } | null = null;
async function latestTag() {
  if (cached && Date.now() - cached.at < 10 * 60_000) return cached.tag;
  let tag = '';
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'meowdesk' },
      signal: AbortSignal.timeout(8000),
    });
    const json: any = await res.json();
    if (res.ok && !json.draft && !json.prerelease && TAG.test(json.tag_name)) tag = json.tag_name;
  } catch {}
  // Başarısız okuma önbelleğe alınmaz; bağlantı gelince hemen yeniden denenir.
  if (tag) cached = { at: Date.now(), tag };
  return tag;
}

export async function brainStatus(saved: string): Promise<BrainStatus> {
  const [py, tag] = await Promise.all([python(), latestTag()]);
  const vault = findVault(saved);
  const version = vault ? readVersion(vault) : '';
  const latest = tag.replace(/^v/, '');
  return { vault, version, latest, update: !!(version && latest && newer(latest, version)), python: !!py };
}

// Zip içinden dışarı yazan yol ya da sembolik bağ varsa hiçbir şey açılmaz.
const UNPACK = [
  'import os, sys, zipfile',
  'z = zipfile.ZipFile(sys.argv[1])',
  'dest = os.path.realpath(sys.argv[2])',
  'for i in z.infolist():',
  '    if (i.external_attr >> 16) & 0o170000 == 0o120000: sys.exit("symlink: " + i.filename)',
  '    t = os.path.realpath(os.path.join(dest, i.filename))',
  '    if t != dest and not t.startswith(dest + os.sep): sys.exit("outside: " + i.filename)',
  'z.extractall(dest)',
].join('\n');

const tail = (e: any) => String(e?.stderr || e?.stdout || e?.message || e).trim().slice(-500);

async function download(url: string, file: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(180_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

export async function installBrain(vault: string, step: (name: BrainStep) => void): Promise<BrainResult> {
  const fail = (code: Exclude<BrainResult['code'], 'installed' | 'updated'>, detail = ''): BrainResult => ({ ok: false, code, detail });
  const py = await python();
  if (!py) return fail('python');
  const update = !!readVersion(vault);
  const tag = await latestTag();
  if (!tag) return fail('network');
  const ver = tag.replace(/^v/, '');
  const tmp = mkdtempSync(path.join(tmpdir(), 'meow-beyin-'));
  try {
    step('download');
    const zip = path.join(tmp, `beyin-v3-${ver}.zip`);
    const base = `https://github.com/${REPO}/releases/download/${tag}/beyin-v3-${ver}.zip`;
    try {
      await download(base, zip);
      await download(`${base}.sha256`, `${zip}.sha256`);
    } catch (e) {
      return fail('network', tail(e));
    }

    step('verify');
    const expected = readFileSync(`${zip}.sha256`, 'utf8').trim().split(/\s+/)[0]?.toLowerCase();
    if (!expected || createHash('sha256').update(readFileSync(zip)).digest('hex') !== expected) return fail('checksum');

    let result: { stdout: string };
    if (update) {
      step('install');
      try {
        result = await exec(py[0]!, [...py.slice(1), 'beyin.py', 'update', '--package', zip], { cwd: vault, timeout: 300_000 });
      } catch (e) {
        return fail('install', tail(e));
      }
    } else {
      step('unpack');
      const pkg = path.join(tmp, 'pkg');
      try {
        await exec(py[0]!, [...py.slice(1), '-I', '-c', UNPACK, zip, pkg], { timeout: 60_000 });
      } catch (e) {
        return fail('unpack', tail(e));
      }
      const root = [pkg, ...readdirSync(pkg).map((n) => path.join(pkg, n))].find((d) => existsSync(path.join(d, 'scripts', 'install_v3.py')));
      if (!root) return fail('unpack', 'install_v3.py');
      step('install');
      try {
        result = await exec(py[0]!, [...py.slice(1), 'scripts/install_v3.py', '--vault', vault], { cwd: root, timeout: 300_000 });
      } catch (e) {
        return fail('install', tail(e));
      }
    }

    step('check');
    if (!readVersion(vault)) return fail('install', tail(result));
    let report = '';
    try {
      report = (await exec(py[0]!, [...py.slice(1), 'beyin.py', 'doctor', '--human'], { cwd: vault, timeout: 60_000 })).stdout;
    } catch (e: any) {
      report = e?.stdout ?? '';
    }
    return { ok: true, code: update ? 'updated' : 'installed', detail: report.trim().slice(-600) };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
