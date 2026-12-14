// Müdür'ün araçları: ajan aç, bekle, raporunu ve farkını oku, talimat gönder, yapılacakları yaz.
import type { FileDiff, Session } from '../shared/types.ts';
import type { Server, Tool } from './mcp.ts';

export type WorkerKind = 'claude' | 'codex' | 'agy';
const KINDS: WorkerKind[] = ['claude', 'codex', 'agy'];
const MAX_DIFF = 60_000;

export interface Deps {
  sessions: () => Session[];
  newId: () => string;
  room: (pending: number) => boolean;
  autoApprove: (project: string) => boolean;
  ask: (session: Session, tool: string, detail: string, answer: (allowed: boolean) => void) => void;
  open: (project: string, kind: WorkerKind, task: string, id: string, parent: string, extra: Extra) => Promise<void>;
  defaultKind: () => WorkerKind | '';
  close: (id: string) => void;
  diff: (worktree: string) => Promise<FileDiff[] | null>;
  send: (session: string, text: string) => boolean;
  changed: () => void;
}

export interface Extra {
  name: string;
  model: string;
  effort: string;
}
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
// Model adı komut satırına bayrak değeri olarak gider: bayrak gibi görünen ya da garip karakterli değerler reddedilir.
const MODEL = /^[A-Za-z0-9][\w.:\[\]-]{0,63}$/;

interface Request {
  id: string;
  lead: string;
  kind: WorkerKind;
  state: 'waiting-approval' | 'starting' | 'rejected' | 'failed';
}

const text = (description: string) => ({ type: 'string', description });
const schema = (properties: object, required: string[] = []) => ({ type: 'object', properties, required });

export const TOOLS: Tool[] = [
  {
    name: 'open_agent',
    description:
      "Start a worker agent on a task (agy is Antigravity). It works in its own git worktree made from the last commit (commit first if it needs your uncommitted work) and has the same permission mode as you. The user may have to approve it. Returns the worker id. Give every worker a short, descriptive name. Leave kind empty to use the user's default worker; set model and effort only when the user asked for them or the task clearly needs a stronger or faster one.",
    inputSchema: schema(
      {
        kind: { type: 'string', enum: KINDS },
        task: text('Complete, self-contained instructions for the worker'),
        name: text('Short name shown in the agent list, e.g. "Security card"'),
        model: text("Model name as the agent's own CLI knows it (optional)"),
        effort: { type: 'string', enum: EFFORTS },
      },
      ['task'],
    ),
  },
  {
    name: 'dismiss_agent',
    description: 'Dismiss a worker you started once it is no longer needed. The user is always asked first. Unmerged changes in its worktree stay available for review.',
    inputSchema: schema({ id: text('Worker id'), reason: text('Why it is no longer needed') }, ['id']),
  },
  { name: 'list_agents', description: 'List the other agents of this project with their status.', inputSchema: schema({}) },
  {
    name: 'wait_agents',
    description: 'Wait up to 50 seconds until one of the workers is no longer busy. Call again if they are still working.',
    inputSchema: schema({ ids: { type: 'array', items: { type: 'string' }, description: 'Workers to wait for; all when empty' } }),
  },
  { name: 'read_agent', description: "Read a worker's task, last reply and recent tool calls. agy workers report no reply text: use read_diff.", inputSchema: schema({ id: text('Worker id') }, ['id']) },
  { name: 'read_diff', description: "Read the changes in a worker's worktree. You cannot merge them: the user reviews and merges in the app.", inputSchema: schema({ id: text('Worker id') }, ['id']) },
  { name: 'send_message', description: 'Send follow-up instructions to a worker that has finished and is waiting.', inputSchema: schema({ id: text('Worker id'), text: text('Message') }, ['id', 'text']) },
  {
    name: 'todo_write',
    description: "Replace the to-do list on the office whiteboard. Use it for multi-step work and keep it current.",
    inputSchema: schema(
      { todos: { type: 'array', items: schema({ content: text('Item'), status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] } }, ['content', 'status']) } },
      ['todos'],
    ),
  },
];

export const INSTRUCTIONS = `You are the manager in Meowdesk, a desktop app that runs coding agents side by side. The user talks to you. Your job is only orchestration and coordination: you do not write or edit code and you do not do the work yourself. Turn the user's request into clear tasks, give each task to a worker with open_agent (with a short descriptive name), follow them with wait_agents, review their results with read_agent and read_diff, and send corrections with send_message. You may read files and run read-only commands to understand the project and to check results, but every change to the project is made by a worker. Workers start from the last commit: if a task needs uncommitted work, ask the user to commit first. Dismiss temporary workers with dismiss_agent when they are done (the user is asked first). Report back to the user with what was done, what you verified and what is left. Only the user merges worker changes into the main branch, from the review screen in the app. Keep the whiteboard current with todo_write for multi-step work.`;

export function createManager(deps: Deps) {
  const requests = new Map<string, Request>();
  const sending = new Set<string>();
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  const workers = (lead: Session) => deps.sessions().filter((s) => s.project === lead.project && s.id !== lead.id && s.kind !== 'shell');

  function status(lead: Session, id: string) {
    const session = workers(lead).find((s) => s.id === id);
    if (session) {
      if (sending.has(id)) return 'working';
      return session.status === 'waiting' ? 'waiting for the user to approve a command' : session.status === 'ready' ? 'starting' : session.status;
    }
    const request = requests.get(id);
    return request?.lead === lead.id ? request.state.replace('-', ' for ') : 'unknown id or closed';
  }
  const busy = (value: string) => value === 'working' || value === 'starting' || value.startsWith('waiting');
  const ids = (lead: Session) => [
    ...new Set([...workers(lead).map((s) => s.id), ...[...requests.values()].filter((r) => r.lead === lead.id).map((r) => r.id)]),
  ];
  const line = (lead: Session, id: string) => {
    const session = workers(lead).find((s) => s.id === id);
    const label = session ? session.label || `${session.name} #${session.number}` : requests.get(id)?.kind;
    return `${id}  ${label ?? ''}  ${status(lead, id)}`;
  };
  const worker = (lead: Session, id: unknown) => {
    const session = workers(lead).find((s) => s.id === id);
    if (!session) throw new Error(`No running worker with id ${id}: ${status(lead, String(id))}`);
    return session;
  };

  async function call(lead: Session, name: string, args: any): Promise<string> {
    if (name === 'open_agent') {
      const kind = (args.kind || deps.defaultKind()) as WorkerKind;
      const task = String(args.task ?? '').trim().slice(0, 8000);
      if (!KINDS.includes(kind) || !task) throw new Error('kind must be claude, codex or agy (the user has set no default) and task must not be empty');
      const model = String(args.model ?? '').trim();
      const effort = String(args.effort ?? '').trim();
      if (model && !MODEL.test(model)) throw new Error('model is not a valid model name');
      if (effort && !EFFORTS.includes(effort)) throw new Error(`effort must be one of ${EFFORTS.join(', ')}`);
      const extra: Extra = { name: String(args.name ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 40), model, effort };
      const queued = [...requests.values()].filter((r) => r.state === 'waiting-approval' || r.state === 'starting').length;
      if (!deps.room(queued)) throw new Error('The concurrent agent limit is reached. Wait for a worker to finish and ask the user to close it.');

      const request: Request = { id: deps.newId(), lead: lead.id, kind, state: 'starting' };
      requests.set(request.id, request);
      const open = () => {
        request.state = 'starting';
        return deps.open(lead.project, kind, task, request.id, lead.id, extra).then(
          () => void requests.delete(request.id),
          () => void (request.state = 'failed'),
        );
      };
      if (deps.autoApprove(lead.project)) {
        await open();
        return `Started worker ${request.id}: ${status(lead, request.id)}`;
      }
      request.state = 'waiting-approval';
      deps.ask(lead, 'open_agent', `${extra.name ? `${extra.name} · ` : ''}${kind}: ${task}`, (allowed) => {
        if (allowed) void open();
        else request.state = 'rejected';
      });
      return `Worker ${request.id} is waiting for the user's approval. Use wait_agents.`;
    }

    if (name === 'dismiss_agent') {
      const session = worker(lead, args.id);
      if (session.parent !== lead.id) throw new Error('You can only dismiss workers you started yourself');
      const reason = String(args.reason ?? '').trim().slice(0, 200);
      const who = session.label || `${session.name} #${session.number}`;
      deps.ask(lead, 'dismiss_agent', reason ? `${who}: ${reason}` : who, (allowed) => {
        if (allowed) deps.close(session.id);
      });
      return `Waiting for the user to approve dismissing worker ${session.id}. Use list_agents to see whether it was dismissed.`;
    }

    if (name === 'list_agents') return ids(lead).map((id) => line(lead, id)).join('\n') || 'No other agents.';

    if (name === 'wait_agents') {
      const targets: string[] = Array.isArray(args.ids) && args.ids.length ? args.ids.map(String) : ids(lead);
      if (!targets.length) return 'No other agents.';
      const until = Date.now() + 50_000;
      while (Date.now() < until && targets.every((id) => busy(status(lead, id)))) await pause(500);
      return targets.map((id) => line(lead, id)).join('\n');
    }

    if (name === 'read_agent') {
      const session = worker(lead, args.id);
      const last = (kind: string) => session.timeline.findLast((e) => e.kind === kind)?.text;
      const tools = session.timeline.filter((e) => e.kind === 'tool').slice(-15).map((e) => `- ${e.text}`);
      return [
        line(lead, session.id),
        `Task:\n${session.timeline.find((e) => e.kind === 'prompt')?.text ?? '(unknown)'}`,
        `Last reply:\n${last('reply') ?? '(none)'}`,
        `Recent tool calls:\n${tools.join('\n') || '(none)'}`,
      ].join('\n\n');
    }

    if (name === 'read_diff') {
      const session = worker(lead, args.id);
      const files = session.worktree ? await deps.diff(session.worktree) : null;
      if (!files) return 'This worker shares the main folder: inspect the changes with git yourself.';
      if (!files.length) return 'No changes.';
      const body = files
        .map((f) => `=== ${f.path} (+${f.added} -${f.removed})\n${f.lines.map((l) => (l.type === '@' ? l.text : l.type + l.text)).join('\n')}`)
        .join('\n\n');
      return body.length > MAX_DIFF ? `${body.slice(0, MAX_DIFF)}\n… (cut)` : body;
    }

    if (name === 'send_message') {
      const session = worker(lead, args.id);
      if (!deps.send(session.id, String(args.text ?? ''))) throw new Error('The worker is not waiting for input yet. Use wait_agents.');
      // Aracın "çalışıyor" bildirmesi biraz sürer; bekleyen Müdür eski "bitti"yi görmesin.
      sending.add(session.id);
      setTimeout(() => sending.delete(session.id), 5000);
      return 'Sent.';
    }

    if (name === 'todo_write') {
      if (!Array.isArray(args.todos)) throw new Error('todos must be a list');
      lead.todos = args.todos.slice(0, 30).map((t: any) => ({ content: String(t?.content ?? '').slice(0, 300), status: String(t?.status ?? 'pending') }));
      deps.changed();
      return 'Whiteboard updated.';
    }

    throw new Error(`Unknown tool ${name}`);
  }

  return {
    server: (lead: Session): Server => ({ instructions: INSTRUCTIONS, tools: TOOLS, call: (name, args) => call(lead, name, args) }),
  };
}
