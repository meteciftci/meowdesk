// Finder'dan açılan uygulama terminalin PATH'ini görmez: giriş kabuğundan alınır.
import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

// Dock'tan açılan uygulamada LANG yoktur; terminaldeki araçlar (ör. pbcopy) metni MacRoman sanıp Türkçe karakterleri bozar.
export function withUtf8(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const set = env.LC_ALL || env.LC_CTYPE || env.LANG || '';
  return /utf-?8/i.test(set) ? env : { ...env, LANG: 'en_US.UTF-8', LC_CTYPE: 'en_US.UTF-8' };
}

// Araç kurulumundan sonra yeni PATH'i görmek için yeniden okunur (uygulamayı kapatıp açmak gerekmesin).
export async function refreshPath() {
  if (process.platform !== 'win32') return fixPath();
  try {
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-Command', '[Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [Environment]::GetEnvironmentVariable("Path","User")'], { timeout: 8000 });
    const fresh = stdout.trim().split(';').filter(Boolean);
    process.env.PATH = [...new Set([...(process.env.PATH ?? '').split(';'), ...fresh])].filter(Boolean).join(';');
  } catch {}
}

export async function fixPath() {
  if (process.platform === 'win32') return;
  let fromShell = '';
  try {
    // İşaret satırları, kabuk açılışında yazılan başka çıktıyı ayıklar.
    const { stdout } = await run(process.env.SHELL || '/bin/zsh', ['-ilc', 'printf "\\n__MEOW__%s__MEOW__" "$PATH"'], { timeout: 8000 });
    fromShell = stdout.split('__MEOW__')[1] ?? '';
  } catch {}
  const extra = [path.join(homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin'];
  Object.assign(process.env, withUtf8(process.env));
  process.env.PATH = [...new Set([...fromShell.split(':'), ...(process.env.PATH ?? '').split(':'), ...extra])].filter(Boolean).join(':');
}
