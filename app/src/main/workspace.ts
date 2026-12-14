// Ajanları açar ve worktree'lerle eşler: nerede çalışacağı, ne zaman silineceği.
// Git işlemleri sırayla yürür; tarama yarım bir birleştirmenin üstüne gelmez.
import { randomUUID } from 'node:crypto';
import type { AgentKind, Hire, MergeError, Review, Worktree } from '../shared/types.ts';
import type { createAgents } from './agents.ts';
import { launch } from './launch.ts';
import type { prepareMcp } from './mcp.ts';
import type { createStore } from './store.ts';
import { changedFiles, createWorktree, diffWorktree, disposable, mergeWorktree, removeWorktree, targetBranch } from './worktrees.ts';

interface Options {
  store: ReturnType<typeof createStore>;
  agents: Awaited<ReturnType<typeof createAgents>>;
  root: string;
  hooks: Parameters<typeof launch>[3];
  mcp: ReturnType<typeof prepareMcp>;
  changed: () => void;
}

export function createWorkspace({ store, agents, root, hooks, mcp, changed }: Options) {
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(job: () => Promise<T>): Promise<T> => {
    const next = queue.then(job);
    queue = next.catch(() => {});
    return next;
  };
  const find = (id: string) => store.worktrees.find((w) => w.id === id);
  const alive = (tree: Worktree) => agents.sessions().some((s) => s.id === tree.session);
  const forget = (tree: Worktree) => {
    store.worktrees.splice(store.worktrees.indexOf(tree), 1);
    store.save();
  };
  const refresh = async (tree: Worktree) => {
    tree.files = await changedFiles(tree).catch(() => tree.files);
  };

  return {
    // Müdür ve düz terminal ana klasörde; ana klasör doluysa ötekiler kendi worktree'sinde.
    start: (
      project: string,
      kind: AgentKind,
      custom: string,
      cols: number,
      rows: number,
      { task = '', id = agents.newId(), choice, parent, resume, extra, reuse }: { reuse?: Worktree; task?: string; id?: string; choice?: Hire; parent?: string; resume?: { id: string; fork: boolean }; extra?: { name?: string; model?: string; effort?: string } } = {},
    ) =>
      serial(async () => {
        const live = agents.sessions().filter((s) => s.project === project && s.status !== 'exited');
        // Projede tek Müdür olur.
        if (choice && live.some((s) => s.lead)) return null;
        const lead = Boolean(choice);
        const taken = !lead && live.some((s) => s.kind !== 'shell' && !s.worktree);
        const tools = choice ? mcp.args(choice.kind, id) : [];
        // İşçi, onu açan Müdür'ün izin modunu devralır.
        const inherited = parent ? (agents.sessions().find((s) => s.id === parent)?.permission ?? '') : '';
        const worker = !choice && parent ? { model: extra?.model ?? '', effort: extra?.effort ?? '', mode: inherited } : undefined;
        const sessionId = kind === 'claude' ? randomUUID() : undefined;
        const command = launch(kind, custom, store.settings, hooks, { task, tools, choice, resume, worker, sessionId });
        if (!command) return null;
        const own =
          !reuse && store.settings.worktrees && kind !== 'shell' && taken
            ? await createWorktree(project, root, kind).catch(() => null)
            : null;
        agents.start(project, kind, command, reuse?.path ?? own?.path ?? project, cols, rows, id);
        const session = agents.sessions().find((s) => s.id === id)!;
        session.lead = lead;
        session.parent = parent;
        session.permission = choice ? choice.mode || store.settings.claudeMode : inherited;
        if (extra?.name) session.label = extra.name;
        // Kopya oturumun yeni kimliği bilinmez; sürdürülen ya da yeni oturumunki bilinir.
        if (kind === 'claude') session.claudeId = resume ? (resume.fork ? undefined : resume.id) : sessionId;
        if (reuse) {
          session.worktree = reuse.id;
          reuse.session = id;
          store.save();
        }
        if (own) {
          session.worktree = own.id;
          store.worktrees.push({ ...own, session: id, files: 0, label: `${command.name} #${session.number}` });
          store.save();
        }
        changed();
        return id;
      }),

    // Açık oturumu olmayan ve kaybedilecek işi kalmayan worktree'ler silinir.
    sweep: () =>
      serial(async () => {
        let touched = false;
        for (const tree of [...store.worktrees]) {
          const before = tree.files;
          await refresh(tree);
          touched ||= before !== tree.files;
          if (alive(tree) || !(await disposable(tree).catch(() => false))) continue;
          await removeWorktree(tree).then(
            () => {
              forget(tree);
              touched = true;
            },
            () => {},
          );
        }
        if (touched) changed();
      }),

    count: (session: string) =>
      serial(async () => {
        const tree = store.worktrees.find((w) => w.session === session);
        if (!tree) return;
        await refresh(tree);
        changed();
      }),

    review: (id: string) =>
      serial(async (): Promise<Review | null> => {
        const tree = find(id);
        if (!tree) return null;
        const files = await diffWorktree(tree);
        tree.files = files.length;
        changed();
        return { target: await targetBranch(tree.project), files };
      }),

    merge: (id: string, message: string) =>
      serial(async (): Promise<MergeError | null> => {
        const tree = find(id);
        if (!tree) return { code: 'failed', detail: '' };
        const error = await mergeWorktree(tree, message);
        if (error) return error;
        agents.close(tree.session);
        await removeWorktree(tree).then(() => forget(tree), () => {});
        changed();
        return null;
      }),

    discard: (id: string) =>
      serial(async () => {
        const tree = find(id);
        if (!tree) return;
        agents.close(tree.session);
        await removeWorktree(tree, true);
        forget(tree);
        changed();
      }),

    // Yapıştırıp Enter'a basılır. Ajan bir izin ya da güven sorusu gösterirken
    // Enter onu onaylayabilir; bu yüzden yalnız "bitti" ya da "hazır" durumunda yazılır.
    send(id: string, text: string) {
      const session = agents.sessions().find((s) => s.id === id);
      if (!session || !['claude', 'codex', 'agy'].includes(session.kind) || !['done', 'ready'].includes(session.status)) return false;
      const clean = text.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').slice(0, 8000);
      agents.input(id, `\x1b[200~${clean}\x1b[201~`);
      setTimeout(() => {
        if (['done', 'ready'].includes(session.status)) agents.input(id, '\r');
      }, 400);
      return true;
    },
  };
}
