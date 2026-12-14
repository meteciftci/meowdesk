import { existsSync } from 'node:fs';
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Notification, Tray } from 'electron';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import en from '../renderer/locales/en.json';
import tr from '../renderer/locales/tr.json';
import { AGENT_KINDS, type Remembered, type AgentKind, type Decision, type Session, type Settings, type State, type ToolId, type Hire } from '../shared/types.ts';
import { createAgents } from './agents.ts';
import { fixPath, refreshPath } from './env.ts';
import { gitInfo } from './git.ts';
import { prepareHooks } from './hooks.ts';
import { inShell } from './launch.ts';
import { listModels } from './models.ts';
import { hire as hireChoice } from './settings.ts';
import { createManager } from './manager.ts';
import { handle as answerMcp, prepareMcp } from './mcp.ts';
import { createStore } from './store.ts';
import { createLimits } from './limits.ts';
import { createWorkspace } from './workspace.ts';
import { TOOL_IDS, checkTools, setupCommand } from './tools.ts';
import { brainStatus, findVault, installBrain } from './beyin.ts';
import { encodeDir, listClaudeSessions, validId } from './claude-sessions.ts';
import { alone, brainCompact, brainHealth, brainMemory, brainSync } from './brain-ops.ts';
import { brainNote, brainOverview, brainSearch } from './brain-read.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 880,
    minWidth: 900,
    minHeight: 560,
    title: 'Meowdesk',
    backgroundColor: '#0e0f13',
    // macOS'ta başlık çubuğu arayüzün içine katlanır; trafik ışıkları kenar çubuğunda durur.
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 16, y: 15 } } : {}),
    webPreferences: { preload: path.join(HERE, '../preload/index.cjs'), contextIsolation: true, sandbox: true },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  // Kapatınca ajanlar sürsün: pencere gizlenir, uygulama tepside kalır.
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win?.hide();
  });
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(path.join(HERE, '../renderer/index.html'));
}

const show = () => {
  win?.show();
  win?.focus();
};

if (!app.requestSingleInstanceLock()) app.quit();
else
  void app.whenReady().then(async () => {
    await fixPath();
    const data = app.getPath('userData');
    const store = createStore(path.join(data, 'meowdesk.json'), app.getLocale().startsWith('tr') ? 'tr' : 'en');
    const texts = () => (store.settings.language === 'tr' ? tr : en);

    const send = (channel: string, ...args: unknown[]) => {
      if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
    };
    const state = (): State => ({
      projects: store.projects,
      sessions: agents.sessions(),
      approvals: agents.approvals(),
      worktrees: store.worktrees,
      autoApprove: store.autoApprove,
      settings: store.settings,
    });
    let restoring = store.settings.restoreSessions && store.previous.length > 0;
    // Açılışta yeniden başlatılacak ajanlar: Müdür, düz Claude oturumları ve yarım kalmış işçiler.
    const remembered = (): Remembered[] => {
      const all = agents.sessions().filter((s) => s.project && s.status !== 'exited' && s.kind !== 'shell' && s.kind !== 'custom');
      return all.flatMap((s) => {
        const parent = all.find((p) => p.id === s.parent);
        if (s.parent && !parent?.claudeId) return [];
        // Biten işçi geri getirilmez.
        if (s.parent && s.status === 'done') return [];
        if (!s.parent && s.kind !== 'claude') return [];
        return [{ project: s.project, kind: s.kind, claudeId: s.claudeId, lead: Boolean(s.lead), label: s.label, title: s.label || `${s.name} #${s.number}`, permission: s.permission, parent: parent?.claudeId, worktree: s.worktree }];
      });
    };
    const changed = () => {
      send('state', state());
      // Kapanırken oturumlar tek tek sonlanır; o durumda liste boşalmasın.
      if (!quitting && !restoring) store.remember(remembered());
      const waiting = agents.approvals().length;
      tray?.setTitle(waiting ? `🐱 ${waiting}` : '🐱');
      tray?.setToolTip(waiting ? `Meowdesk · ${waiting}` : 'Meowdesk');
    };

    const hooks = prepareHooks(path.join(data, 'hooks'), path.join(app.getAppPath(), 'resources', 'hook.sh'));
    const notify = (title: string, body: string) => {
      if (win?.isFocused()) return;
      const note = new Notification({ title, body: body.slice(0, 200) });
      note.on('click', show);
      note.show();
    };
    const agents = await createAgents({
      mcp: (session, message) => answerMcp(message, manager.server(session)),
      exited: (id) => {
        mcp.forget(id);
        void workspace.sweep();
      },
      finished: (session: Session) => {
        void workspace.count(session.id);
        if (store.settings.notifyDone) notify(`${texts().finished}: ${path.basename(session.project)}`, `${session.name} #${session.number}`);
      },
      gateAgy: () => store.settings.gateAgy,
      changed,
      data: (id, chunk) => send('data', id, chunk),
      asked: (session, approval) => {
        if (store.settings.notifyApproval) notify(`${texts().approvalNeeded}: ${path.basename(session.project)}`, `${approval.app ? `${approval.tool === 'dismiss_agent' ? texts().dismissAgent : texts().openAgent}:` : approval.tool} ${approval.detail}`);
      },
    });

    const mcp = prepareMcp(path.join(data, 'manager'), agents.url, agents.token);
    const workspace = createWorkspace({ store, agents, hooks, mcp, root: path.join(homedir(), '.meowdesk', 'worktrees'), changed });
    // Eş zamanlı ajan sınırı; "pending" henüz açılmamış istekleri sayar.
    const room = (pending = 0) =>
      agents.sessions().filter((s) => s.project && s.kind !== 'shell' && s.status !== 'exited').length + pending < store.settings.maxAgents;
    const manager = createManager({
      sessions: agents.sessions,
      newId: agents.newId,
      room,
      autoApprove: (project) => store.autoApprove.includes(project),
      ask: agents.ask,
      open: async (project, kind, task, id, parent, extra) => {
        if (!room() || !(await workspace.start(project, kind, '', 100, 30, { task, id, parent, extra }))) throw new Error('could not start');
      },
      defaultKind: () => store.settings.workerKind,
      close: (id) => {
        agents.close(id);
        void workspace.sweep();
      },
      diff: async (worktree) => (await workspace.review(worktree))?.files ?? null,
      send: workspace.send,
      changed,
    });
    setInterval(() => void (!restoring && workspace.sweep()), 30_000);

    // Yalnız kendi penceremizden gelen istekler.
    const ours = (sender: Electron.WebContents) => sender === win?.webContents;
    const handle = (channel: string, fn: (...args: any[]) => unknown) =>
      ipcMain.handle(channel, (e, ...args) => (ours(e.sender) ? fn(...args) : null));
    const on = (channel: string, fn: (...args: any[]) => void) =>
      ipcMain.on(channel, (e, ...args) => {
        if (ours(e.sender)) fn(...args);
      });

    handle('getState', state);
    handle('addProject', async () => {
      const result = await dialog.showOpenDialog(win!, {
        title: texts().addProject,
        message: texts().addProject,
        buttonLabel: texts().add,
        properties: ['openDirectory', 'createDirectory'],
        defaultPath: store.settings.projectRoot || undefined,
      });
      const [dir] = result.filePaths;
      if (!dir) return null;
      store.add(dir);
      changed();
      return dir;
    });
    handle('removeProject', (project: string) => {
      for (const s of agents.sessions()) if (s.project === project) agents.close(s.id);
      store.remove(project);
      changed();
    });
    handle('startSession', async (project: string, kind: AgentKind, custom: string, cols: number, rows: number) => {
      if (!store.projects.includes(project) || !AGENT_KINDS.includes(kind)) return null;
      if (kind !== 'shell' && !room()) return null;
      return workspace.start(project, kind, String(custom), cols, rows);
    });
    handle('hire', async (project: string, choice: unknown, cols: number, rows: number) => {
      if (!store.projects.includes(project) || !room()) return null;
      const picked = hireChoice(choice, store.settings.manager);
      store.update({ manager: picked });
      changed();
      return workspace.start(project, picked.kind, '', cols, rows, { choice: picked });
    });
    const limits = createLimits(() => store.settings.paths, () => {});
    handle('limits', (refresh?: boolean) => limits(refresh === true));
    handle('renameSession', (id: string, label: string) => {
      const session = agents.sessions().find((s) => s.id === id);
      if (!session || typeof label !== 'string') return;
      const clean = label.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 40);
      session.label = clean || undefined;
      changed();
    });
    handle('claudeSessions', () => listClaudeSessions(homedir()));
    // Kimlikten çalışma klasörü ana süreçte yeniden bulunur; arayüz klasör veremez.
    handle('importSession', async (id: unknown, fork: unknown, cols: number, rows: number) => {
      if (!validId(id) || !room()) return null;
      const found = listClaudeSessions(homedir()).find((s) => s.id === id);
      if (!found) return null;
      const keep = store.settings.manager;
      const choice: Hire = { kind: 'claude', model: '', effort: '', mode: keep.mode };
      store.add(found.cwd);
      const started = await workspace.start(found.cwd, 'claude', '', cols, rows, { choice, resume: { id, fork: fork === true } });
      changed();
      return started;
    });
    handle('models', (kind: Hire['kind']) => (['claude', 'codex', 'agy'].includes(kind) ? listModels(kind, store.settings.paths) : []));
    handle('checkTools', async () => {
      await refreshPath();
      return checkTools(store.settings.paths);
    });
    handle('brainStatus', () => brainStatus(store.settings.brainVault));
    handle('brainChoose', async () => {
      const result = await dialog.showOpenDialog(win!, {
        title: texts().brainChoose,
        message: texts().brainChoose,
        buttonLabel: texts().brainChooseButton,
        properties: ['openDirectory', 'createDirectory'],
        defaultPath: store.settings.brainVault || homedir(),
      });
      const [dir] = result.filePaths;
      if (!dir) return null;
      store.update({ brainVault: dir });
      changed();
      return dir;
    });
    handle('brainOverview', () => brainOverview(findVault(store.settings.brainVault)));
    handle('brainSearch', (query: string) => brainSearch(findVault(store.settings.brainVault), String(query)));
    handle('brainHealth', () => brainHealth(findVault(store.settings.brainVault)));
    handle('brainMemory', () => brainMemory(findVault(store.settings.brainVault)));
    handle('brainCompact', () => brainCompact(findVault(store.settings.brainVault)));
    handle('brainSync', () => brainSync(findVault(store.settings.brainVault)));
    handle('brainNote', (source: string) => brainNote(findVault(store.settings.brainVault), String(source)));
    // Kurulu kasa varsa o güncellenir; yoksa seçilen klasöre kurulur.
    let brainBusy = false;
    handle('brainInstall', async () => {
      const vault = findVault(store.settings.brainVault) || store.settings.brainVault;
      if (!vault) return { ok: false, code: 'vault', detail: '' };
      if (brainBusy) return { ok: false, code: 'install', detail: 'busy' };
      brainBusy = true;
      try {
        const send = (step: string) => win && !win.isDestroyed() && win.webContents.send('brainStep', step);
        // Eşitleme ve sıkıştırmayla aynı kuyrukta: kasaya aynı anda iki yazıcı girmez.
        return await alone(() => installBrain(vault, send));
      } finally {
        brainBusy = false;
        if (win && !win.isDestroyed()) win.webContents.send('brainStep', '');
      }
    });
    handle('runSetup', (tool: ToolId, action: 'install' | 'login' | 'update', cols: number, rows: number) => {
      if (!TOOL_IDS.includes(tool) || (action !== 'install' && action !== 'login' && action !== 'update')) return null;
      const command = setupCommand(tool, action, store.settings.paths);
      return command ? agents.start('', 'shell', { name: tool, ...inShell(command) }, homedir(), cols, rows) : null;
    });
    handle('closeSession', (id: string) => agents.close(id));
    handle('review', (id: string) => workspace.review(id));
    handle('merge', (id: string, message: string) => workspace.merge(id, String(message)));
    handle('discard', (id: string) => workspace.discard(id));
    handle('send', (id: string, text: string) => workspace.send(id, String(text)));
    handle('git', (project: string) => (store.projects.includes(project) ? gitInfo(project) : null));
    on('input', (id: string, text: string) => agents.input(id, text));
    on('resize', (id: string, cols: number, rows: number) => agents.resize(id, cols, rows));
    on('answer', (id: string, decision: Decision) =>
      agents.answer(id, decision === 'allow' || decision === 'deny' ? decision : null),
    );
    on('setAutoApprove', (project: string, enabled: boolean) => {
      if (!store.projects.includes(project)) return;
      store.setAutoApprove(project, enabled === true);
      changed();
    });
    on('setSettings', (change: Partial<Settings>) => {
      // Kasa klasörü yalnız sistem klasör seçicisinden (brainChoose) gelir; burada beyin.py çalıştırılacak yer seçilemez.
      const { brainVault: _ignored, ...safe } = change ?? {};
      store.update(safe);
      buildMenu();
      buildTray();
      changed();
    });

    // Varsayılan menü İngilizcedir; seçilen dilde kurulur.
    function buildMenu() {
      const t = texts();
      const mac = process.platform === 'darwin';
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          ...(mac
            ? [{
                label: 'Meowdesk',
                submenu: [
                  { role: 'about' as const, label: t.menuAbout },
                  { type: 'separator' as const },
                  { role: 'hide' as const, label: t.menuHide },
                  { role: 'hideOthers' as const, label: t.menuHideOthers },
                  { role: 'unhide' as const, label: t.menuUnhide },
                  { type: 'separator' as const },
                  { role: 'quit' as const, label: t.quit },
                ],
              }]
            : []),
          {
            label: t.menuEdit,
            submenu: [
              { role: 'undo', label: t.menuUndo },
              { role: 'redo', label: t.menuRedo },
              { type: 'separator' },
              { role: 'cut', label: t.menuCut },
              { role: 'copy', label: t.menuCopy },
              { role: 'paste', label: t.menuPaste },
              { role: 'selectAll', label: t.menuSelectAll },
            ],
          },
          {
            label: t.menuView,
            submenu: [
              { role: 'zoomIn', label: t.menuZoomIn },
              { role: 'zoomOut', label: t.menuZoomOut },
              { role: 'resetZoom', label: t.menuZoomReset },
              { type: 'separator' },
              { role: 'togglefullscreen', label: t.menuFullscreen },
            ],
          },
          {
            label: t.menuWindow,
            submenu: [
              { role: 'minimize', label: t.menuMinimize },
              { role: 'zoom', label: t.menuZoom },
              { role: 'close', label: t.menuClose },
            ],
          },
        ]),
      );
    }

    function buildTray() {
      // macOS menü çubuğunda emoji başlık yeter; Windows ve Linux'ta gerçek simge gerekir (boş simge görünmez).
      const icon = process.platform === 'darwin' ? nativeImage.createEmpty() : nativeImage.createFromPath(path.join(app.getAppPath(), 'resources', 'tray.png'));
      if (!tray) {
        tray = new Tray(icon);
        // Windows'ta simgeye tıklamak pencereyi açar.
        if (process.platform !== 'darwin') tray.on('click', show);
      }
      if (process.platform === 'darwin') tray.setTitle('🐱');
      tray.setToolTip('Meowdesk');
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: texts().show, click: show },
          { label: texts().quit, click: () => app.quit() },
        ]),
      );
    }

    let disposed = false;
    app.on('before-quit', (e) => {
      quitting = true;
      if (disposed) return;
      e.preventDefault();
      void agents.dispose().then(() => {
        disposed = true;
        app.quit();
      });
    });
    // Önceki çalışmada açık olan Claude oturumları sürdürülür (Müdür yine Müdür olarak), yarım kalan işçileri de.
    void (async () => {
      const lost: string[] = [];
      const brought: string[] = [];
      const leads = new Map<string, string>(); // eski Müdür Claude kimliği -> yeni oturum
      const saved = (o: Remembered) => Boolean(o.claudeId) && existsSync(path.join(homedir(), '.claude', 'projects', encodeDir(o.worktree ? (store.worktrees.find((w) => w.id === o.worktree)?.path ?? '') : o.project), `${o.claudeId}.jsonl`));
      try {
        if (store.settings.restoreSessions) {
          const order = [...store.previous.filter((o) => !o.parent), ...store.previous.filter((o) => o.parent)];
          for (const o of order) {
            if (!existsSync(o.project)) continue;
            const tree = o.worktree ? store.worktrees.find((w) => w.id === o.worktree && !w.session) : undefined;
            const parent = o.parent ? leads.get(o.parent) : undefined;
            const resumable = o.kind === 'claude' && validId(o.claudeId) && (!o.worktree || (tree && existsSync(tree.path)));
            if (o.parent && (!parent || !resumable || !room())) {
              lost.push(`${o.title ?? o.kind} (${o.kind})`);
              continue;
            }
            if (!o.parent && (!resumable || !room())) continue;
            const choice: Hire | undefined = o.lead ? { kind: 'claude', model: '', effort: '', mode: o.permission ?? store.settings.manager.mode } : undefined;
            // Hiç mesaj yazılmamış oturumun kaydı olmaz; --resume çalışmaz, yeni oturum açılır (işçide kaydı olmayan lost sayılır).
            const resume = saved(o) ? { id: o.claudeId!, fork: false } : undefined;
            if (o.parent && !resume) {
              lost.push(`${o.title ?? o.kind} (${o.kind})`);
              continue;
            }
            const started = await workspace.start(o.project, 'claude', '', 100, 30, { choice, resume, parent, reuse: tree, extra: { name: o.label } });
            if (!started) continue;
            const session = agents.sessions().find((x) => x.id === started)!;
            if (o.lead && o.claudeId) leads.set(o.claudeId, started);
            if (o.parent) brought.push(`${session.label || o.title} (id ${started})`);
          }
        }
      } finally {
        restoring = false;
        void workspace.sweep();
        changed();
      }
      // Müdür'e olanları anlat; hazır olunca (bekleme durumunda) yazılır.
      if (!brought.length && !lost.length) return;
      for (const lead of leads.values()) {
        const text = [
          'Meowdesk was restarted.',
          brought.length ? `Workers resumed in their own worktrees (continue following them with list_agents / wait_agents): ${brought.join('; ')}.` : '',
          lost.length ? `Workers that were still running but could not be resumed: ${lost.join('; ')}. Re-assign their tasks if the work is not finished.` : '',
        ].filter(Boolean).join(' ');
        for (let i = 0; i < 45; i++) {
          if (workspace.send(lead, text)) break;
          await new Promise((r) => setTimeout(r, 2000));
        }
        break;
      }
    })();
    app.on('activate', show);
    app.on('second-instance', show);

    createWindow();
    buildMenu();
    buildTray();
  });
