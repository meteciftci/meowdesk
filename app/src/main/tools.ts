// Gerekli araçlar kurulu mu, giriş yapılmış mı? Kurulum ve giriş komutları sabittir
// ve yalnız kullanıcı düğmeye basınca görünür bir terminalde çalışır.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Settings, ToolId, ToolStatus } from '../shared/types.ts';
import { newer } from './beyin.ts';

const exec = promisify(execFile);
const WIN = process.platform === 'win32';

// Resmi kurulum sayfalarından (2026-12).
const INSTALL: Record<ToolId, string> = {
  claude: WIN ? 'irm https://claude.ai/install.ps1 | iex' : 'curl -fsSL https://claude.ai/install.sh | bash',
  codex: WIN
    ? 'powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 | iex"'
    : 'curl -fsSL https://chatgpt.com/codex/install.sh | sh',
  agy: WIN ? 'irm https://antigravity.google/cli/install.ps1 | iex' : 'curl -fsSL https://antigravity.google/cli/install.sh | bash',
  git: WIN ? 'winget install --id Git.Git -e' : 'xcode-select --install',
};
const LOGIN: Partial<Record<ToolId, string[]>> = { claude: ['auth', 'login'], codex: ['login'], agy: [] };
// Üçünün de kendi `update` komutu var; görünür terminalde çalışır.
const UPDATE: Partial<Record<ToolId, string[]>> = { claude: ['update'], codex: ['update'], agy: ['update'] };

export const TOOL_IDS: ToolId[] = ['claude', 'codex', 'agy', 'git'];

export const binary = (id: ToolId, paths: Settings['paths']) => (id !== 'git' && paths[id]) || id;

const quote = (s: string) => (/^[\w./-]+$/.test(s) ? s : WIN ? `"${s}"` : `'${s.replaceAll("'", "'\\''")}'`);

export function setupCommand(id: ToolId, action: 'install' | 'login' | 'update', paths: Settings['paths']) {
  if (action === 'install') return INSTALL[id];
  const args = action === 'update' ? UPDATE[id] : LOGIN[id];
  return args && [quote(binary(id, paths)), ...args].join(' ');
}

export const versionOf = (text: string) => text.match(/\d+\.\d+\.\d+/)?.[0] ?? '';

// Yayımlanmış son sürümler: Claude ve Codex npm kaydından, Antigravity kendi güncelleme manifestinden.
const SOURCES: Partial<Record<ToolId, () => string>> = {
  claude: () => 'https://registry.npmjs.org/@anthropic-ai/claude-code/latest',
  codex: () => 'https://registry.npmjs.org/@openai/codex/latest',
  agy: () => {
    const os = process.platform === 'darwin' ? 'darwin' : WIN ? 'windows' : 'linux';
    return `https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/${os}_${process.arch === 'arm64' ? 'arm64' : 'amd64'}.json`;
  },
};
const seen = new Map<ToolId, { at: number; version: string }>();

export async function latestVersion(id: ToolId): Promise<string | null> {
  const source = SOURCES[id];
  if (!source) return null;
  const hit = seen.get(id);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.version;
  try {
    const res = await fetch(source(), { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    const version = versionOf(String(((await res.json()) as { version?: unknown }).version ?? ''));
    if (!version) return null;
    seen.set(id, { at: Date.now(), version });
    return version;
  } catch {
    return null; // çevrimdışı: güncelleme sorusu sessizce atlanır
  }
}

async function run(file: string, args: string[]) {
  try {
    // Windows'ta .cmd dosyaları için kabuk gerekir.
    const { stdout } = await exec(file, args, { timeout: 30_000, shell: WIN });
    return { ok: true, out: stdout };
  } catch {
    return { ok: false, out: '' };
  }
}

async function check(id: ToolId, paths: Settings['paths']): Promise<ToolStatus> {
  const file = binary(id, paths);
  const [version, latest] = await Promise.all([run(file, ['--version']), latestVersion(id)]);
  const current = versionOf(version.out);
  let loggedIn: boolean | null = null;
  if (version.ok && id === 'claude') {
    try {
      loggedIn = JSON.parse((await run(file, ['auth', 'status'])).out).loggedIn === true;
    } catch {
      loggedIn = false;
    }
  }
  if (version.ok && id === 'codex') loggedIn = (await run(file, ['login', 'status'])).ok;
  if (version.ok && id === 'agy') loggedIn = (await run(file, ['-p', '/usage', '--output-format', 'json'])).out.includes('"groups"');
  return {
    id,
    installed: version.ok,
    version: version.out.trim().split('\n')[0]?.slice(0, 60) ?? '',
    loggedIn,
    install: INSTALL[id],
    login: setupCommand(id, 'login', paths) ?? null,
    latest,
    outdated: !!(version.ok && current && latest && newer(latest, current)),
  };
}

export const checkTools = (paths: Settings['paths']) => Promise.all(TOOL_IDS.map((id) => check(id, paths)));
