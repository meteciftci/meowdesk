import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { Api } from '../shared/types.ts';

function listen(channel: string, listener: (...args: any[]) => void) {
  const wrapped = (_e: IpcRendererEvent, ...args: any[]) => listener(...args);
  ipcRenderer.on(channel, wrapped);
  return () => void ipcRenderer.removeListener(channel, wrapped);
}

const api: Api = {
  getState: () => ipcRenderer.invoke('getState'),
  addProject: () => ipcRenderer.invoke('addProject'),
  removeProject: (project) => ipcRenderer.invoke('removeProject', project),
  startSession: (project, kind, custom, cols, rows) => ipcRenderer.invoke('startSession', project, kind, custom, cols, rows),
  hire: (project, choice, cols, rows) => ipcRenderer.invoke('hire', project, choice, cols, rows),
  models: (kind) => ipcRenderer.invoke('models', kind),
  checkTools: () => ipcRenderer.invoke('checkTools'),
  brainStatus: () => ipcRenderer.invoke('brainStatus'),
  brainChoose: () => ipcRenderer.invoke('brainChoose'),
  brainInstall: () => ipcRenderer.invoke('brainInstall'),
  brainOverview: () => ipcRenderer.invoke('brainOverview'),
  brainSearch: (query) => ipcRenderer.invoke('brainSearch', query),
  brainNote: (source) => ipcRenderer.invoke('brainNote', source),
  brainHealth: () => ipcRenderer.invoke('brainHealth'),
  brainMemory: () => ipcRenderer.invoke('brainMemory'),
  brainCompact: () => ipcRenderer.invoke('brainCompact'),
  brainSync: () => ipcRenderer.invoke('brainSync'),
  claudeSessions: () => ipcRenderer.invoke('claudeSessions'),
  limits: (refresh) => ipcRenderer.invoke('limits', refresh),
  renameSession: (id, label) => ipcRenderer.invoke('renameSession', id, label),
  importSession: (id, fork, cols, rows) => ipcRenderer.invoke('importSession', id, fork, cols, rows),
  onBrainStep: (listener) => listen('brainStep', listener),
  runSetup: (tool, action, cols, rows) => ipcRenderer.invoke('runSetup', tool, action, cols, rows),
  closeSession: (id) => ipcRenderer.invoke('closeSession', id),
  input: (id, data) => ipcRenderer.send('input', id, data),
  resize: (id, cols, rows) => ipcRenderer.send('resize', id, cols, rows),
  answer: (approval, decision) => ipcRenderer.send('answer', approval, decision),
  setSettings: (settings) => ipcRenderer.send('setSettings', settings),
  git: (project) => ipcRenderer.invoke('git', project),
  review: (worktree) => ipcRenderer.invoke('review', worktree),
  merge: (worktree, message) => ipcRenderer.invoke('merge', worktree, message),
  discard: (worktree) => ipcRenderer.invoke('discard', worktree),
  send: (session, text) => ipcRenderer.invoke('send', session, text),
  setAutoApprove: (project, on) => ipcRenderer.send('setAutoApprove', project, on),
  onState: (listener) => listen('state', listener),
  onData: (listener) => listen('data', listener),
};

contextBridge.exposeInMainWorld('meow', api);
