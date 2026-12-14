// Ayarların varsayılanları ve doğrulaması: tanınmayan ya da bozuk değer alınmaz.
import type { Settings } from '../shared/types.ts';

export const DEFAULTS: Settings = {
  language: 'en',
  theme: 'dark',
  onboarded: false,
  gateAgy: true,
  manager: { kind: 'claude', model: '', effort: '', mode: '' },
  models: { claude: '', codex: '', agy: '' },
  claudeMode: '',
  claudeRemote: false,
  workerKind: '',
  restoreSessions: true,
  maxAgents: 8,
  worktrees: true,
  projectRoot: '',
  notifyApproval: true,
  notifyDone: true,
  paths: { claude: '', codex: '', agy: '' },
  custom: [],
  brainVault: '',
};

const text = (v: unknown, fallback: string) => (typeof v === 'string' ? v.trim().slice(0, 500) : fallback);
const flag = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const oneOf = <T>(v: unknown, list: readonly T[], fallback: T) => (list.includes(v as T) ? (v as T) : fallback);

// Bilerek bypassPermissions yok.
const MODES = ['', 'default', 'acceptEdits', 'auto', 'plan'] as const;

export const hire = (v: any, base: Settings['manager']): Settings['manager'] => ({
  kind: oneOf(v?.kind, ['claude', 'codex', 'agy'] as const, base.kind),
  model: text(v?.model, base.model),
  effort: oneOf(v?.effort, ['', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'], base.effort),
  mode: oneOf(v?.mode, MODES, base.mode),
});

const tools = (v: any, base: Settings['models']) => ({
  claude: text(v?.claude, base.claude),
  codex: text(v?.codex, base.codex),
  agy: text(v?.agy, base.agy),
});

export function merge(base: Partial<Settings>, change: any): Settings {
  const b = { ...DEFAULTS, ...base };
  const max = Math.round(Number(change.maxAgents));
  return {
    language: oneOf(change.language, ['tr', 'en'] as const, b.language),
    theme: oneOf(change.theme, ['dark', 'light', 'system'] as const, b.theme),
    onboarded: flag(change.onboarded, b.onboarded),
    gateAgy: flag(change.gateAgy, b.gateAgy),
    models: tools(change.models, b.models),
    manager: hire(change.manager, b.manager),
    claudeMode: oneOf(change.claudeMode, MODES, b.claudeMode),
    claudeRemote: flag(change.claudeRemote, b.claudeRemote),
    restoreSessions: flag(change.restoreSessions, b.restoreSessions),
    workerKind: oneOf(change.workerKind, ['', 'claude', 'codex', 'agy'] as const, b.workerKind),
    maxAgents: max >= 1 && max <= 32 ? max : b.maxAgents,
    worktrees: flag(change.worktrees, b.worktrees),
    projectRoot: text(change.projectRoot, b.projectRoot),
    notifyApproval: flag(change.notifyApproval, b.notifyApproval),
    notifyDone: flag(change.notifyDone, b.notifyDone),
    paths: tools(change.paths, b.paths),
    brainVault: text(change.brainVault, b.brainVault),
    custom: Array.isArray(change.custom)
      ? change.custom
          .map((c: any) => ({ id: text(c?.id, ''), name: text(c?.name, ''), command: text(c?.command, '') }))
          .filter((c: Settings['custom'][number]) => c.id && c.name && c.command)
          .slice(0, 12)
      : b.custom,
  };
}
