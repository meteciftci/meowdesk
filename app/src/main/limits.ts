// Kullanım limitleri: her aracın kendisine sorulur, model çağrılmaz.
import { spawn } from 'node:child_process';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Limit, LimitInfo, Settings } from '../shared/types.ts';
import { binary } from './tools.ts';

const exec = promisify(execFile);
const EVERY_MS = 5 * 60_000;
const WIN = process.platform === 'win32';

type Quota = Pick<LimitInfo, 'short' | 'week'>;

// Windows'ta codex ve agy .cmd olabildiği için kabukla açılır (argümanlar sabittir).
const open = (command: string, args: string[]) =>
  WIN ? spawn([command, ...args].join(' '), { shell: true, windowsHide: true }) : spawn(command, args);

// Satırları okur; `pick` bir sonuç döndürünce süreç kapatılır.
function ask<T>(child: ReturnType<typeof open>, input: string | null, pick: (m: any) => T | undefined, ms = 20_000): Promise<T | undefined> {
  return new Promise((resolve) => {
    let rest = '';
    const done = (value?: T) => {
      clearTimeout(timer);
      child.stdin?.end();
      child.kill();
      resolve(value);
    };
    const timer = setTimeout(() => done(), ms);
    child.on('error', () => done());
    child.on('close', () => done());
    child.stdin?.on('error', () => {});
    child.stdout?.on('data', (chunk) => {
      const lines = (rest + chunk).split('\n');
      rest = lines.pop() ?? '';
      for (const line of lines) {
        let value: T | undefined;
        try {
          value = pick(JSON.parse(line));
        } catch {
          continue;
        }
        if (value) return done(value);
      }
    });
    if (input) child.stdin?.write(input);
    else child.stdin?.end();
  });
}

interface Window {
  minutes: number;
  used?: number;
  resetsAt?: string;
}
const quota = (list: Window[]): Quota | undefined => {
  const find = (minutes: number): Limit | undefined => {
    const x = list.find((w) => w.minutes === minutes && typeof w.used === 'number');
    return x && { used: Math.max(0, Math.min(100, Math.round(x.used!))), resetsAt: x.resetsAt };
  };
  const [short, week] = [find(300), find(10080)];
  return short || week ? { short, week } : undefined;
};

async function claude(file: string): Promise<Quota | undefined> {
  // SDK, kullanıcının kendi Claude Code'unu kullanır; kendi ikilisi pakete konmaz.
  const { query } = await import('@anthropic-ai/claude-agent-sdk');
  const executable = (await exec(WIN ? 'where' : 'which', [file]).then((r) => r.stdout.split(/\r?\n/)[0]!.trim()).catch(() => '')) || file;
  let release: () => void = () => {};
  const silent = (async function* (): AsyncGenerator<never> {
    await new Promise<void>((r) => (release = r));
  })();
  const q: any = query({ prompt: silent as any, options: { pathToClaudeCodeExecutable: executable, settingSources: [], persistSession: false } as any });
  let timer: NodeJS.Timeout | undefined;
  try {
    const usage = await Promise.race([
      q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET(),
      new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('timeout')), 20_000))),
    ]);
    const r = usage.rate_limits ?? {};
    return quota(
      [[300, r.five_hour], [10080, r.seven_day]].map(([minutes, w]: any) => ({ minutes, used: w?.utilization ?? undefined, resetsAt: w?.resets_at ?? undefined })),
    );
  } finally {
    clearTimeout(timer);
    release();
    q.close?.();
  }
}

function codex(file: string): Promise<Quota | undefined> {
  const requests = [
    { id: 1, method: 'initialize', params: { clientInfo: { name: 'meowdesk', version: '1' } } },
    { method: 'initialized', params: {} },
    { id: 2, method: 'account/rateLimits/read', params: {} },
  ];
  const child = open(file, ['-s', 'read-only', '-a', 'never', 'app-server']);
  return ask(child, requests.map((r) => `${JSON.stringify(r)}\n`).join(''), (m) => {
    const found = m.id === 2 && m.result?.rateLimits;
    if (!found) return;
    return quota(
      [found.primary, found.secondary].map((w: any) => ({
        minutes: Number(w?.windowDurationMins),
        used: w?.usedPercent,
        resetsAt: w?.resetsAt ? new Date(w.resetsAt * 1000).toISOString() : undefined,
      })),
    );
  });
}

function gemini(file: string): Promise<Quota | undefined> {
  const child = open(file, ['-p', '/usage', '--output-format', 'json']);
  return ask(child, null, (m) => {
    const group = m.command?.data?.groups?.find((g: any) => /^gemini/i.test(g.name ?? ''));
    if (!group) return;
    return quota(
      (group.buckets ?? []).map((b: any) => ({
        minutes: ({ '5h': 300, weekly: 10080 } as Record<string, number>)[b.window] ?? 0,
        used: typeof b.remaining_fraction === 'number' ? 100 - b.remaining_fraction * 100 : undefined,
        // Hiç kullanılmamış pencerenin sıfırlanma zamanı 1970 gelir.
        resetsAt: Date.parse(b.reset_time) > 0 ? b.reset_time : undefined,
      })),
    );
  });
}

const SOURCES = { claude, codex, agy: gemini } as const;

// Son bilinen değeri hemen döner, bayatladıysa arkada yeniler.
export function createLimits(paths: () => Settings['paths'], onChange: () => void) {
  const found: Partial<Record<keyof typeof SOURCES, Quota>> = {};
  let askedAt = 0;
  let pending = 0;
  return function limits(force = false): LimitInfo[] & { loading?: boolean } {
    if (!pending && (force || Date.now() - askedAt > EVERY_MS)) {
      askedAt = Date.now();
      for (const [id, source] of Object.entries(SOURCES) as [keyof typeof SOURCES, (f: string) => Promise<Quota | undefined>][]) {
        pending++;
        Promise.resolve()
          .then(() => source(binary(id, paths())))
          .catch(() => undefined)
          .then((value) => {
            pending--;
            if (value) found[id] = value;
            else delete found[id];
            onChange();
          });
      }
    }
    return (Object.keys(SOURCES) as (keyof typeof SOURCES)[]).filter((id) => found[id]).map((id) => ({ id, ...found[id]! }));
  };
}
