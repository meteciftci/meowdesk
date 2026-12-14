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
  { tools = [], task = '', choice, resume, worker, sessionId }: { tools?: string[]; task?: string; choice?: Hire; resume?: { id: string; fork: boolean }; worker?: Omit<Hire, 'kind'>; sessionId?: string } = {},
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
  // Müdür'ün işçisinde model, efor ve izin modu Müdür'den gelir; Müdür kendi seçimini kullanır.
  const sel = choice ?? worker;
  const picked = sel?.model || (kind === 'claude' || kind === 'codex' || kind === 'agy' ? settings.models[kind] : '');
  const effort = sel?.effort ?? '';
  const perm = sel?.mode ?? '';
  if (kind === 'claude') {
    const permission = perm || settings.claudeMode;
    const mode = permission ? ['--permission-mode', permission] : [];
    // İçe aktarılan oturum kendi modeliyle sürer; kimlik biçimi çağıran tarafta doğrulanır.
    const lead = choice ? ['--append-system-prompt', LEAD_PROMPT] : [];
    const remote = settings.claudeRemote ? ['--remote-control'] : [];
    const fresh = !resume && sessionId ? ['--session-id', sessionId] : [];
    const again = resume ? ['--resume', resume.id, ...(resume.fork ? ['--fork-session'] : [])] : [];
    return { name: 'Claude', file, args: [...hooks.claude, ...tools, ...lead, ...remote, ...fresh, ...again, ...model('--model', picked), ...model('--effort', effort), ...mode, ...first] };
  }
  if (kind === 'codex') {
    const level = effort ? ['-c', `model_reasoning_effort="${effort}"`] : [];
    // Claude izin modunun Codex karşılığı: plan salt okunur, düzenleme çalışma alanına yazar, otomatik onayı otomatik değerlendirmeye bırakır.
    const access = perm === 'plan' ? ['-s', 'read-only'] : perm === 'acceptEdits' ? ['-s', 'workspace-write', '-a', 'on-request'] : perm === 'auto' ? ['--approve-for-me'] : [];
    return { name: 'Codex', file, args: [...hooks.codex, ...tools, ...model('-m', picked), ...level, ...access, ...first] };
  }
  if (kind === 'agy') {
    // Listeden seçilen modelin eforu adının sonuna eklenir.
    const level = choice?.model && effort ? ['--model', `${choice.model}-${effort}`] : [...model('--model', picked), ...model('--effort', effort)];
    // agy'nin --mode değerleri Claude'unkilerle aynı anlamda.
    const access = perm === 'plan' ? ['--mode', 'plan'] : perm === 'acceptEdits' ? ['--mode', 'accept-edits'] : perm === 'auto' ? ['--mode', 'auto'] : [];
    return { name: 'Antigravity', file, args: [...hooks.agy, ...tools, ...level, ...access, ...(task ? ['--prompt-interactive', task] : [])] };
  }
  return null;
}
