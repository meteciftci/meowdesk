// Ayarlardan her ajanın komut satırı.
import type { AgentKind, Hire, Settings } from '../shared/types.ts';
import { binary } from './tools.ts';

export interface Launch {
  name: string;
  file: string;
  args: string[];
}

const WIN = process.platform === 'win32';
const shell = () => (WIN ? 'powershell.exe' : process.env.SHELL || '/bin/zsh');
export const inShell = (command: string) => ({ file: shell(), args: WIN ? ['-Command', command] : ['-ilc', command] });

export function launch(
  kind: AgentKind,
  custom: string,
  settings: Settings,
  hooks: Record<'claude' | 'codex' | 'agy', string[]>,
  { tools = [], task = '', choice, resume }: { tools?: string[]; task?: string; choice?: Hire; resume?: { id: string; fork: boolean } } = {},
): Launch | null {
  // İlk görev argüman olarak verilir; terminale yazılsaydı bir güven sorusunu yanıtlayabilirdi.
  const first = task ? ['--', task] : [];
  const model = (flag: string, value: string) => (value ? [flag, value] : []);
  if (kind === 'shell') return { name: '', file: shell(), args: WIN ? [] : ['-l'] };
  if (kind === 'custom') {
    const tool = settings.custom.find((c) => c.id === custom);
    return tool ? { name: tool.name, ...inShell(tool.command) } : null;
  }
  const file = binary(kind, settings.paths);
  const picked = choice?.model || (kind === 'claude' || kind === 'codex' || kind === 'agy' ? settings.models[kind] : '');
  const effort = choice?.effort ?? '';
  if (kind === 'claude') {
    const permission = choice?.mode || settings.claudeMode;
    const mode = permission ? ['--permission-mode', permission] : [];
    // İçe aktarılan oturum kendi modeliyle sürer; kimlik biçimi çağıran tarafta doğrulanır.
    const remote = settings.claudeRemote ? ['--remote-control'] : [];
    const again = resume ? ['--resume', resume.id, ...(resume.fork ? ['--fork-session'] : [])] : [];
    return { name: 'Claude', file, args: [...hooks.claude, ...tools, ...remote, ...again, ...model('--model', picked), ...model('--effort', effort), ...mode, ...first] };
  }
  if (kind === 'codex') {
    const level = effort ? ['-c', `model_reasoning_effort="${effort}"`] : [];
    return { name: 'Codex', file, args: [...hooks.codex, ...tools, ...model('-m', picked), ...level, ...first] };
  }
  if (kind === 'agy') {
    // Listeden seçilen modelin eforu adının sonuna eklenir.
    const level = choice?.model && effort ? ['--model', `${choice.model}-${effort}`] : [...model('--model', picked), ...model('--effort', effort)];
    return { name: 'Antigravity', file, args: [...hooks.agy, ...tools, ...level, ...(task ? ['--prompt-interactive', task] : [])] };
  }
  return null;
}
