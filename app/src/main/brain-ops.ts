// Beyin kasasının durumu, eşitleme ve hafıza sıkıştırma: web panelindeki Kokpit ve Hafıza karşılığı.
// Her şey beyin.py komutlarıyla yapılır; kasaya doğrudan dosya yazılmaz.
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import type { BrainHealth, BrainMemory, BrainSync } from '../shared/types.ts';
import { python } from './beyin.ts';

const exec = promisify(execFile);

// Ajan oturumundan başlatılmış olsak bile bu yazmalar kullanıcınındır, o oturumun düzenlemesi sayılmaz.
const SESSION = /(SESSION_ID|CONVERSATION_ID|THREAD_ID)$/i;
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !SESSION.test(k)));

// Komutlar tek tek çalışır; eşitleme ile sıkıştırma birbirine karışmaz.
let queue: Promise<unknown> = Promise.resolve();
export const alone = <T>(job: () => Promise<T>): Promise<T> => {
  const next = queue.then(job, job);
  queue = next.catch(() => undefined);
  return next;
};

async function cli(vault: string, args: string[], timeout = 90_000): Promise<any | null> {
  const py = vault ? await python() : null;
  if (!py) return null;
  try {
    const { stdout } = await exec(py[0]!, [...py.slice(1), 'beyin.py', '--vault', vault, '--json', ...args], {
      cwd: vault,
      timeout,
      // Zaman aşımında süreç SIGTERM'i yok sayarsa kuyruk takılmasın.
      killSignal: 'SIGKILL',
      maxBuffer: 8_000_000,
      env: cleanEnv(),
    });
    return JSON.parse(stdout);
  } catch (e: any) {
    // Hata durumunda da komut JSON yazabilir.
    try {
      return { error: String(JSON.parse(e?.stdout ?? '').message || 'error') };
    } catch {
      return null;
    }
  }
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const str = (v: unknown) => (typeof v === 'string' ? v.slice(0, 300) : '');

export const brainHealth = (vault: string): Promise<BrainHealth | null> =>
  alone(async () => {
    const [doctor, triage] = await Promise.all([cli(vault, ['doctor']), cli(vault, ['triage'])]);
    if (!doctor || doctor.error || !triage || triage.error) return null;
    return {
      status: str(doctor.status),
      sync: str(doctor.sync_status),
      pendingEvents: num(doctor.pending_events),
      missingReceipts: num(doctor.potential_missing_receipts),
      secretsRedacted: num(doctor.secrets_redacted),
      modelCalls: doctor.automatic_model_calls === true,
      updates: str(doctor.updates?.status),
      memoryOver: Array.isArray(doctor.companion_hygiene?.over_limit) ? doctor.companion_hygiene.over_limit.map(str) : [],
      inbox: num(triage.inbox?.count),
      openTasks: num(triage.tasks?.open_count),
      staleTasks: num(triage.tasks?.stale_count),
      openThreads: num(triage.threads?.open_count),
      staleThreads: num(triage.threads?.stale_count),
      recent: (Array.isArray(triage.digest?.items) ? triage.digest.items : [])
        .filter((i: any) => typeof i?.path === 'string')
        .slice(0, 8)
        .map((i: any) => ({ source: i.path, title: str(i.title) || path.basename(i.path, '.md') })),
      advice: (Array.isArray(triage.recommendations) ? triage.recommendations : []).map(str).filter(Boolean).slice(0, 5),
    };
  });

const files = (result: any): BrainMemory['files'] =>
  Object.entries(result?.files ?? {})
    .filter(([, e]: [string, any]) => e && typeof e === 'object')
    .map(([name, e]: [string, any]) => ({ name, chars: num(e.chars), limit: num(e.limit), moved: num(e.moved_chars), status: str(e.status) }));

export const brainMemory = (vault: string): Promise<BrainMemory | null> =>
  alone(async () => {
    const r = await cli(vault, ['companion-compact', '--dry-run']);
    return r && !r.error ? { files: files(r), applied: false, reason: str(r.reason) } : null;
  });

export const brainCompact = (vault: string): Promise<BrainMemory | null> =>
  alone(async () => {
    const r = await cli(vault, ['companion-compact']);
    return r && !r.error ? { files: files(r), applied: true, reason: str(r.reason) } : null;
  });

export const brainSync = (vault: string): Promise<BrainSync | null> =>
  alone(async () => {
    const r = await cli(vault, ['sync'], 180_000);
    if (!r || r.error) return null;
    return { status: str(r.status), indexed: num(r.indexed), warnings: Array.isArray(r.warnings) ? r.warnings.length : 0, conflicts: Array.isArray(r.conflicts) ? r.conflicts.length : 0 };
  });
