export type AgentKind = 'claude' | 'codex' | 'agy' | 'shell' | 'custom';
export const AGENT_KINDS: AgentKind[] = ['claude', 'codex', 'agy', 'shell', 'custom'];
export type ToolId = 'claude' | 'codex' | 'agy' | 'git';

export interface ToolStatus {
  id: ToolId;
  installed: boolean;
  version: string;
  // null: giriş kavramı yok (git) ya da araç kurulu değil.
  loggedIn: boolean | null;
  install: string;
  login: string | null;
  // Yayımlanmış son sürüm (okunamazsa null) ve kurulu olandan yeni olup olmadığı.
  latest: string | null;
  outdated: boolean;
}
export type Status = 'ready' | 'working' | 'waiting' | 'done' | 'exited';
export type Decision = 'allow' | 'deny' | null;
export type Language = 'tr' | 'en';

export interface Entry {
  kind: 'prompt' | 'tool' | 'reply';
  text: string;
  at: number;
}

export interface Todo {
  content: string;
  status: string;
}

export interface Subagent {
  id: string;
  type: string;
  status: 'running' | 'completed';
  activity: string;
  tools: number;
}

export interface GitInfo {
  branch: string;
  count: number;
  files: string[];
  commits: string[][];
}

export interface Worktree {
  id: string;
  project: string;
  path: string;
  branch: string;
  // Burada çalışan açık oturum; yoksa boş.
  session: string;
  files: number;
  label: string;
}

export interface DiffLine {
  type: '+' | '-' | ' ' | '@';
  text: string;
  old?: number;
  new?: number;
}

export interface FileDiff {
  path: string;
  added: number;
  removed: number;
  binary: boolean;
  truncated: boolean;
  lines: DiffLine[];
}

export interface Review {
  target: string;
  files: FileDiff[];
}

export interface MergeError {
  code: 'detached' | 'conflict' | 'failed';
  detail: string;
}

export interface Session {
  id: string;
  kind: AgentKind;
  name: string;
  // Kurulum ve giriş terminallerinde boştur.
  project: string;
  // Müdür araçları verilmiş ajan.
  lead?: boolean;
  // Bu ajanı açan Müdür'ün oturumu.
  parent?: string;
  // Listede görünen ad (Müdür ya da kullanıcı verir); yoksa "<araç> #<sıra>".
  label?: string;
  // Claude'un kendi oturum kimliği; yeniden başlatınca sürdürmek için.
  claudeId?: string;
  // Claude izin modu; Müdür'ün açtığı işçiler bunu devralır.
  permission?: Hire['mode'];
  // Kendi worktree'sinde çalışıyorsa kimliği.
  worktree?: string;
  number: number;
  status: Status;
  activity: string;
  since: number;
  tools: number;
  timeline: Entry[];
  todos: Todo[];
  subagents: Subagent[];
}

// Kapanırken açık olan Claude oturumu.
export interface Remembered {
  project: string;
  kind: AgentKind;
  // Yalnız Claude oturumları sürdürülebilir.
  claudeId?: string;
  lead: boolean;
  label?: string;
  permission?: Hire['mode'];
  // Müdür'ün işçisiyse: Müdür'ün Claude kimliği ve işçinin worktree'si.
  parent?: string;
  worktree?: string;
  // Listedeki görünen başlık; sürdürülemeyen ajanı Müdür'e anlatmak için.
  title?: string;
}

export interface Limit {
  // Kullanılan yüzde (0-100).
  used: number;
  resetsAt?: string;
}

export interface LimitInfo {
  id: 'claude' | 'codex' | 'agy';
  short?: Limit;
  week?: Limit;
}

export interface Approval {
  id: string;
  session: string;
  // İzni isteyen alt ajan; ana ajan istiyorsa boş.
  subagent?: string;
  // Uygulamanın kendi sorusu: terminalde karşılığı yoktur.
  app?: boolean;
  tool: string;
  detail: string;
}

export interface CustomTool {
  id: string;
  name: string;
  command: string;
}

type PerAgent = Record<'claude' | 'codex' | 'agy', string>;

// Müdür'ü işe alırken yapılan seçim; sonuncusu hatırlanır.
export interface Hire {
  kind: 'claude' | 'codex' | 'agy';
  model: string;
  effort: string;
  mode: '' | 'default' | 'acceptEdits' | 'auto' | 'plan';
}

export interface ModelOption {
  id: string;
  label: string;
  efforts: string[];
}

export interface Settings {
  manager: Hire;
  language: Language;
  theme: 'dark' | 'light' | 'system';
  onboarded: boolean;
  gateAgy: boolean;
  models: PerAgent;
  claudeMode: '' | 'default' | 'acceptEdits' | 'auto' | 'plan';
  // Claude oturumları Uzaktan Kontrol açık başlar (telefondan/claude.ai'dan izlenip yönetilebilir).
  claudeRemote: boolean;
  // Müdür tür söylemezse açılacak işçi; boşsa tür söylemesi gerekir.
  workerKind: '' | 'claude' | 'codex' | 'agy';
  // Açılışta kapanırken açık olan Claude oturumlarını sürdür.
  restoreSessions: boolean;
  maxAgents: number;
  // Müdür dışındaki ajanlar ayrı worktree'de çalışsın.
  worktrees: boolean;
  projectRoot: string;
  notifyApproval: boolean;
  notifyDone: boolean;
  paths: PerAgent;
  custom: CustomTool[];
  // İkinci Beyin kasasının klasörü; boşsa ev dizininde aranır.
  brainVault: string;
}

export interface BrainStatus {
  vault: string;
  version: string;
  // GitHub'daki son kararlı sürüm; ağ yoksa boş.
  latest: string;
  update: boolean;
  python: boolean;
}
export interface BrainOverview {
  vault: string;
  // Markdown; kasa ya da dosya yoksa boş.
  threads: string;
  session: string;
}
export interface BrainHit {
  source: string;
  title: string;
  text: string;
}
export interface BrainNote {
  source: string;
  text: string;
}
export interface BrainHealth {
  status: string;
  sync: string;
  pendingEvents: number;
  missingReceipts: number;
  secretsRedacted: number;
  modelCalls: boolean;
  updates: string;
  // Boyut sınırını aşan companion dosyaları.
  memoryOver: string[];
  inbox: number;
  openTasks: number;
  staleTasks: number;
  openThreads: number;
  staleThreads: number;
  recent: { source: string; title: string }[];
  advice: string[];
}
export interface BrainMemory {
  files: { name: string; chars: number; limit: number; moved: number; status: string }[];
  // false: yalnız önizleme; true: sıkıştırma yapıldı.
  applied: boolean;
  reason: string;
}
export interface BrainSync {
  status: string;
  indexed: number;
  warnings: number;
  conflicts: number;
}
// Diskteki bir Claude Code oturumu (içe aktarmak için).
export interface ClaudeSession {
  id: string;
  cwd: string;
  title: string;
  updated: number;
}

export type BrainStep = 'download' | 'verify' | 'unpack' | 'install' | 'check';
export interface BrainResult {
  ok: boolean;
  code: 'installed' | 'updated' | 'vault' | 'python' | 'network' | 'checksum' | 'unpack' | 'install';
  detail: string;
}

export interface State {
  projects: string[];
  sessions: Session[];
  approvals: Approval[];
  worktrees: Worktree[];
  // Müdür'ün sormadan ajan açabildiği projeler.
  autoApprove: string[];
  settings: Settings;
}

export interface Api {
  getState(): Promise<State>;
  addProject(): Promise<string | null>;
  removeProject(project: string): Promise<void>;
  // Sınır doluysa ya da proje tanınmıyorsa null.
  startSession(project: string, kind: AgentKind, custom: string, cols: number, rows: number): Promise<string | null>;
  hire(project: string, choice: Hire, cols: number, rows: number): Promise<string | null>;
  models(kind: Hire['kind']): Promise<ModelOption[]>;
  checkTools(): Promise<ToolStatus[]>;
  brainStatus(): Promise<BrainStatus>;
  brainChoose(): Promise<string | null>;
  brainInstall(): Promise<BrainResult>;
  brainOverview(): Promise<BrainOverview>;
  brainSearch(query: string): Promise<BrainHit[]>;
  brainNote(source: string): Promise<BrainNote | null>;
  brainHealth(): Promise<BrainHealth | null>;
  brainMemory(): Promise<BrainMemory | null>;
  brainCompact(): Promise<BrainMemory | null>;
  brainSync(): Promise<BrainSync | null>;
  claudeSessions(): Promise<ClaudeSession[]>;
  renameSession(id: string, label: string): Promise<void>;
  limits(refresh?: boolean): Promise<LimitInfo[]>;
  importSession(id: string, fork: boolean, cols: number, rows: number): Promise<string | null>;
  onBrainStep(listener: (step: BrainStep | '') => void): () => void;
  runSetup(tool: ToolId, action: 'install' | 'login' | 'update', cols: number, rows: number): Promise<string | null>;
  closeSession(id: string): Promise<void>;
  input(id: string, data: string): void;
  resize(id: string, cols: number, rows: number): void;
  answer(approval: string, decision: Decision): void;
  setSettings(settings: Partial<Settings>): void;
  setAutoApprove(project: string, on: boolean): void;
  git(project: string): Promise<GitInfo | null>;
  review(worktree: string): Promise<Review | null>;
  merge(worktree: string, message: string): Promise<MergeError | null>;
  discard(worktree: string): Promise<void>;
  // Yalnız işini bitirip bekleyen ajana yazılır.
  send(session: string, text: string): Promise<boolean>;
  onState(listener: (state: State) => void): () => void;
  onData(listener: (id: string, data: string) => void): () => void;
}
