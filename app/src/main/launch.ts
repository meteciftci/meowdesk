// Ayarlardan her ajanın komut satırı.
import type { AgentKind, Hire, Settings } from '../shared/types.ts';
import { binary } from './tools.ts';

// Müdür Claude'a eklenen yönerge: yardımcılar yalnız Meowdesk'in aracıyla açılırsa ofiste ve Ajanlar listesinde görünür.
// Sürdürülen eski oturumlar kendi alışkanlıklarıyla yerleşik Agent aracını kullandığı için ayrıca belirtilir.
export const LEAD_PROMPT =
  'You are the manager in Meowdesk. You only orchestrate and coordinate: you do not write or edit code yourself. Give every piece of work to a worker started with the mcp__meowdesk__open_agent tool (kinds: claude, codex, agy), follow them with wait_agents, review them with read_agent and read_diff, and report to the user. Do not use the built-in Agent tool, and do not start codex, claude or other agent CLIs through Bash: the user cannot see those in Meowdesk.';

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
    const lead = choice ? ['--append-system-prompt', LEAD_PROMPT] : [];
    const remote = settings.claudeRemote ? ['--remote-control'] : [];
    const again = resume ? ['--resume', resume.id, ...(resume.fork ? ['--fork-session'] : [])] : [];
    return { name: 'Claude', file, args: [...hooks.claude, ...tools, ...lead, ...remote, ...again, ...model('--model', picked), ...model('--effort', effort), ...mode, ...first] };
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
