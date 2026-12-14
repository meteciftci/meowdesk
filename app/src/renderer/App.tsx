import { Limits } from './Limits.tsx';
import { Fragment, useEffect, useRef, useState } from 'react';
import { type AgentKind, type ClaudeSession, type Hire, type Language, type Session, type State } from '../shared/types.ts';
import { Icon, Mark, SleepyCat, type IconName } from './Icons.tsx';
import { Logo } from './Logos.tsx';
import { Confirm } from './Confirm.tsx';
import { HireDialog } from './HireDialog.tsx';
import { ImportDialog } from './ImportDialog.tsx';
import en from './locales/en.json';
import tr from './locales/tr.json';
import { Office } from './office/Office.tsx';
import { Pane } from './Pane.tsx';
import { BrainPanel } from './BrainPanel.tsx';
import { ReviewView } from './Review.tsx';
import { SettingsDialog } from './SettingsDialog.tsx';
import { Setup } from './Setup.tsx';
import { drop, setTerminalTheme, view } from './terminals.ts';

export type Texts = typeof en;
const TEXTS: Record<Language, Texts> = { en, tr };
const LAYOUTS: [number, IconName][] = [[1, 'layout1'], [2, 'layout2'], [4, 'layout4']];

const baseName = (dir: string) => dir.split(/[\\/]/).filter(Boolean).at(-1) ?? dir;
const parentPath = (dir: string) => dir.slice(0, Math.max(0, dir.length - baseName(dir).length)).replace(/[\\/]+$/, '');

// Pencere başlığı macOS'ta gizli; trafik ışıklarına yer açılır.
if (navigator.userAgent.includes('Mac')) document.documentElement.classList.add('mac');

interface Panes {
  slots: (string | null)[];
  focus: number;
}
const EMPTY: Panes = { slots: [null, null, null, null], focus: 0 };

export function Status({ status, t }: { status: Session['status']; t: Texts }) {
  return <span className={`status ${status}`}>{t[status]}</span>;
}

export function App() {
  const [state, setState] = useState<State | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  // Yerleşim proje başına tutulur.
  const [layouts, setLayouts] = useState<Record<string, number>>(() => {
    try {
      return JSON.parse(localStorage.getItem('layouts') || '{}');
    } catch {
      return {};
    }
  });
  const [renaming, setRenaming] = useState<string | null>(null);
  const [mode, setMode] = useState(() => (localStorage.getItem('mode') === 'office' ? 'office' : 'terminal'));
  const [cat, setCat] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [brainOpen, setBrainOpen] = useState(false);
  const [hiring, setHiring] = useState(false);
  const [importing, setImporting] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [panes, setPanes] = useState<Record<string, Panes>>({});

  useEffect(() => {
    const off = window.meow.onState((next) => setState(next));
    void window.meow.getState().then(setState);
    return off;
  }, []);

  const theme = state?.settings.theme;
  useEffect(() => {
    if (!theme) return;
    const media = matchMedia('(prefers-color-scheme: light)');
    const apply = () => {
      const resolved = theme === 'system' ? (media.matches ? 'light' : 'dark') : theme;
      document.documentElement.dataset.theme = resolved;
      setTerminalTheme(resolved);
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);

  useEffect(() => {
    if (state) drop(new Set(state.sessions.map((s) => s.id)));
  }, [state]);

  // Yeni görünen oturum (örn. açılışta sürdürülen Müdür) projenin boş bölmesine konur.
  const seen = useRef(new Set<string>());
  useEffect(() => {
    if (!state) return;
    const fresh = state.sessions.filter((s) => s.project && !seen.current.has(s.id));
    for (const s of state.sessions) seen.current.add(s.id);
    if (!fresh.length) return;
    setPanes((all) => {
      let next = all;
      for (const s of fresh) {
        const now = next[s.project] ?? EMPTY;
        const n = [1, 2, 4].includes(layouts[s.project] ?? 0) ? layouts[s.project]! : 1;
        const slot = now.slots.slice(0, n).findIndex((id) => !id || !state.sessions.some((x) => x.id === id));
        if (slot >= 0 && !now.slots.includes(s.id)) {
          const slots = [...now.slots];
          slots[slot] = s.id;
          next = { ...next, [s.project]: { slots, focus: slot } };
        }
      }
      return next;
    });
  }, [state]);

  if (!state) return null;
  const t = TEXTS[state.settings.language];
  const project = selected && state.projects.includes(selected) ? selected : (state.projects[0] ?? null);
  const sessions = state.sessions.filter((s) => s.project === project);
  const current = (project && panes[project]) || EMPTY;
  const layout = project && [1, 2, 4].includes(layouts[project] ?? 0) ? layouts[project]! : 1;
  const setLayout = (n: number) =>
    project &&
    setLayouts((all) => {
      const next = { ...all, [project]: n };
      localStorage.setItem('layouts', JSON.stringify(next));
      return next;
    });
  const rename = (id: string, value: string) => {
    setRenaming(null);
    void window.meow.renameSession(id, value);
  };
  const focus = Math.min(current.focus, layout - 1);
  const title = (s: Session) => s.label || `${s.name || t.shell} #${s.number}`;
  // Müdür'ün açtığı ajanlar onun hemen altında sıralanır.
  const isChild = (s: Session) => sessions.some((p) => p.id === s.parent);
  const ordered = sessions.filter((s) => !isChild(s)).flatMap((s) => [s, ...sessions.filter((c) => c.parent === s.id)]);
  const waiting = (dir: string) => state.approvals.some((a) => state.sessions.find((s) => s.id === a.session)?.project === dir);
  const running = (dir: string) => state.sessions.filter((s) => s.project === dir).length;

  // Oturumu odaktaki bölmeye koyar; başka bölmedeyse oradan alır.
  const place = (dir: string, id: string, slot: number) =>
    setPanes((all) => {
      const slots = (all[dir] ?? EMPTY).slots.map((s) => (s === id ? null : s));
      slots[slot] = id;
      return { ...all, [dir]: { slots, focus: slot } };
    });

  const show = (id: string) => {
    setReviewing(null);
    const at = current.slots.indexOf(id);
    if (at >= 0 && at < layout) setPanes((all) => ({ ...all, [project!]: { ...current, focus: at } }));
    else place(project!, id, focus);
    view(id).term.focus();
  };

  const switchMode = (next: string) => {
    setReviewing(null);
    localStorage.setItem('mode', next);
    setMode(next);
  };
  const openTerminal = (id: string) => {
    switchMode('terminal');
    show(id);
  };

  // Yeni oturumu boş bölmeye, yoksa odaktakine koyar.
  const open = async (started: Promise<string | null>) => {
    const free = current.slots.slice(0, layout).findIndex((id) => !sessions.some((s) => s.id === id));
    const id = await started;
    setNotice(id ? '' : t.limitReached);
    if (id) place(project!, id, free >= 0 ? free : focus);
  };
  const start = (kind: AgentKind, custom = '') => open(window.meow.startSession(project!, kind, custom, 80, 24));
  const hire = (choice: Hire) => {
    setHiring(false);
    void open(window.meow.hire(project!, choice, 80, 24));
  };
  const importOne = async (found: ClaudeSession, fork: boolean) => {
    setImporting(false);
    const id = await window.meow.importSession(found.id, fork, 80, 24);
    setNotice(id ? '' : t.limitReached);
    if (id) {
      setSelected(found.cwd);
      place(found.cwd, id, 0);
    }
  };
  const hired = sessions.some((s) => s.lead && s.status !== 'exited');

  const addProject = () => void window.meow.addProject().then((dir) => dir && setSelected(dir));
  const visibleIds = current.slots.slice(0, layout);
  const trees = state.worktrees.filter((w) => w.project === project);
  const tree = (id?: string) => trees.find((w) => w.id === id);
  const orphans = trees.filter((w) => !sessions.some((s) => s.id === w.session));
  const reviewed = tree(reviewing ?? undefined);

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="sidebar-top drag">
          <Mark />
          <span className="brand">Meowdesk</span>
        </div>

        <div className="segmented modes" role="tablist">
          {(['office', 'terminal'] as const).map((m) => (
            <button key={m} role="tab" aria-selected={m === mode} className={m === mode ? 'on' : ''} onClick={() => switchMode(m)}>
              <Icon name={m === 'office' ? 'office' : 'terminal'} />
              {m === 'office' ? t.office : t.shell}
            </button>
          ))}
        </div>

        <div className="sidebar-scroll">
          <section className="group">
            <header className="group-head">
              <h2>{t.projects}</h2>
              <span className="head-actions">
                <button className="icon-btn" title={t.importSession} aria-label={t.importSession} onClick={() => setImporting(true)}>
                  <Icon name="arrow" size={14} />
                </button>
                <button className="icon-btn" title={t.addProject} onClick={addProject}>
                  <Icon name="plus" size={14} />
                </button>
              </span>
            </header>
            <ul className="list">
              {state.projects.map((dir) => (
                <li key={dir} className={dir === project ? 'row on' : 'row'}>
                  <button className="row-main" title={dir} onClick={() => setSelected(dir)}>
                    <Icon name="folder" className="icon lead-icon" />
                    <span className="row-name">{baseName(dir)}</span>
                    {waiting(dir) ? (
                      <span className="badge-wait" title={t.approvalNeeded} />
                    ) : running(dir) ? (
                      <span className="count">{running(dir)}</span>
                    ) : null}
                  </button>
                  <button
                    className="icon-btn row-x"
                    title={t.removeProject}
                    onClick={() => setRemoving(dir)}
                  >
                    <Icon name="close" size={12} />
                  </button>
                </li>
              ))}
              {!state.projects.length && (
                <li className="list-empty">
                  <button className="link" onClick={addProject}>
                    {t.addProject}
                  </button>
                </li>
              )}
            </ul>
          </section>

          {project && (
            <section className="group">
              {!hired && (
                <button className="btn primary large hire-btn" onClick={() => setHiring(true)}>
                  <Icon name="bot" />
                  {t.hireManager}
                </button>
              )}
              <div className="launch">
                {state.settings.custom.map((c) => (
                  <button key={c.id} className="launch-btn" data-kind="custom" title={c.command} onClick={() => void start('custom', c.id)}>
                    <i className="kind-dot" />
                    <span className="row-name">{c.name}</span>
                  </button>
                ))}
                <button className="launch-btn" data-kind="shell" onClick={() => void start('shell')}>
                  <Icon name="terminal" size={13} />
                  {t.shell}
                </button>
              </div>
              {notice && (
                <p className="notice">
                  <Icon name="alert" size={13} />
                  {notice}
                </p>
              )}
            </section>
          )}

          {project && (
            <section className="group">
              <header className="group-head">
                <h2>{t.agents}</h2>
                {!!sessions.length && <span className="count">{sessions.length}</span>}
              </header>
              <ul className="list sessions">
                {ordered.map((s) => (
                  <Fragment key={s.id}>
                  <li className={`row${visibleIds.includes(s.id) && mode !== 'office' ? ' on' : ''}${isChild(s) ? ' child' : ''}`}>
                    {renaming === s.id ? (
                      <div className="row-main session">
                        <input
                          className="rename-input"
                          autoFocus
                          maxLength={40}
                          defaultValue={s.label ?? ''}
                          placeholder={`${s.name || t.shell} #${s.number}`}
                          onBlur={(e) => rename(s.id, e.currentTarget.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') e.currentTarget.value = s.label ?? '';
                            if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
                          }}
                        />
                      </div>
                    ) : (
                    <button className="row-main session" data-kind={s.kind} title={t.renameHint} onDoubleClick={() => setRenaming(s.id)} onClick={() => (mode === 'office' ? setCat(s.id) : show(s.id))}>
                      <span className="session-line">
                        <i className={`state-dot ${s.status}`} />
                        <Logo kind={s.kind} size={13} />
                        <span className="row-name">{title(s)}</span>
                        {s.lead && <span className="lead-tag">{t.manager}</span>}
                        <Status status={s.status} t={t} />
                      </span>
                      {s.activity && <small className="activity">{s.activity}</small>}
                    </button>
                    )}
                    {tree(s.worktree) && (
                      <button className="review-btn" title={`${t.review}: ${tree(s.worktree)!.branch}`} onClick={() => setReviewing(s.worktree!)}>
                        <Icon name="branch" size={13} />
                        {tree(s.worktree)!.files || ''}
                      </button>
                    )}
                  </li>
                  {s.subagents.map((a) => (
                    <li key={a.id} className="row child sub" title={a.activity || undefined}>
                      <span className="row-main">
                        <i className={`state-dot ${a.status === 'running' ? 'working' : 'ready'}`} />
                        <span className="row-name">{a.type || t.subagent}</span>
                        <small className="activity">{a.status === 'running' ? t.subagentRunning : t.subagentDone}</small>
                      </span>
                    </li>
                  ))}
                  </Fragment>
                ))}
                {!sessions.length && <li className="list-empty">{t.noAgents}</li>}
              </ul>
            </section>
          )}

          {!!orphans.length && (
            <section className="group">
              <header className="group-head">
                <h2>{t.pendingWork}</h2>
                <span className="count">{orphans.length}</span>
              </header>
              <ul className="list">
                {orphans.map((w) => (
                  <li key={w.id} className={w.id === reviewing ? 'row on' : 'row'}>
                    <button className="row-main" title={w.path} onClick={() => setReviewing(w.id)}>
                      <Icon name="branch" className="icon lead-icon" />
                      <span className="row-name">{w.label}</span>
                      <span className="count">{w.files}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <footer className="sidebar-foot">
          <Limits t={t} />
          <button className="row-main" onClick={() => setBrainOpen((v) => !v)}>
            <Icon name="list" className="icon lead-icon" />
            <span className="row-name">{t.brainTitle}</span>
          </button>
          <button className="row-main" onClick={() => setSettingsOpen(true)}>
            <Icon name="gear" className="icon lead-icon" />
            <span className="row-name">{t.settings}</span>
          </button>
        </footer>
      </aside>

      <main className="main">
        <header className="topbar drag">
          {project ? (
            <div className="crumb" title={project}>
              <b>{baseName(project)}</b>
              <span>{parentPath(project)}</span>
            </div>
          ) : (
            <div className="crumb" />
          )}
          {mode !== 'office' && project && !reviewed && (
            <div className="segmented compact no-drag" role="tablist" aria-label={t.layout}>
              {LAYOUTS.map(([n, icon]) => (
                <button key={n} role="tab" aria-selected={n === layout} className={n === layout ? 'on' : ''} title={`${t.layout}: ${n}`} onClick={() => setLayout(n)}>
                  <Icon name={icon} />
                </button>
              ))}
            </div>
          )}
        </header>

        <div className="stage">
          <Office
            visible={mode === 'office'}
            project={project}
            sessions={sessions}
            approvals={state.approvals}
            select={cat}
            onSelected={() => setCat(null)}
            onTerminal={openTerminal}
            t={t}
            lang={state.settings.language}
          />
          {mode === 'office' ? null : project ? (
            <div className={`grid g${layout}`}>
              {Array.from({ length: layout }, (_, i) => {
                const session = sessions.find((s) => s.id === current.slots[i]);
                return (
                  <Pane
                    key={`${project}-${i}`}
                    session={session}
                    title={session ? title(session) : ''}
                    approvals={state.approvals.filter((a) => a.session === session?.id)}
                    focused={layout > 1 && i === focus}
                    t={t}
                    onFocus={() => setPanes((all) => ({ ...all, [project]: { ...current, focus: i } }))}
                  />
                );
              })}
            </div>
          ) : (
            <div className="hero">
              <SleepyCat size={96} />
              <h1>{t.welcomeTitle}</h1>
              <p>{t.welcome}</p>
              <button className="btn primary" onClick={addProject}>
                <Icon name="folder" />
                {t.addProject}
              </button>
            </div>
          )}
          {reviewed && (
            <ReviewView
              key={reviewed.id}
              tree={reviewed}
              session={sessions.find((s) => s.id === reviewed.session)}
              t={t}
              onClose={() => setReviewing(null)}
            />
          )}
        </div>
      </main>
      {removing && (
        <Confirm message={t.confirmRemove} action={t.removeProject} t={t} onConfirm={() => void window.meow.removeProject(removing)} onClose={() => setRemoving(null)} />
      )}
      {importing && <ImportDialog t={t} onImport={(s, fork) => void importOne(s, fork)} onClose={() => setImporting(false)} />}
      {hiring && project && <HireDialog settings={state.settings} t={t} onHire={hire} onClose={() => setHiring(false)} />}
      {brainOpen && <BrainPanel t={t} onClose={() => setBrainOpen(false)} onSettings={() => (setBrainOpen(false), setSettingsOpen(true))} />}
      {settingsOpen && <SettingsDialog settings={state.settings} projects={state.projects} autoApprove={state.autoApprove} t={t} onClose={() => setSettingsOpen(false)} />}
      {!state.settings.onboarded && <Setup settings={state.settings} t={t} />}
    </div>
  );
}
