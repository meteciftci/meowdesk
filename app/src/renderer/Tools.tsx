// Araç denetimi, kurulum ve giriş: hem ilk açılışta hem ayarlarda kullanılır.
import { useCallback, useEffect, useState } from 'react';
import type { ToolId, ToolStatus } from '../shared/types.ts';
import type { Texts } from './App.tsx';
import { Icon } from './Icons.tsx';
import { Logo } from './Logos.tsx';
import { TerminalHost } from './Pane.tsx';

const NAMES: Record<ToolId, string> = { claude: 'Claude Code', codex: 'Codex', agy: 'Antigravity', git: 'git' };

export function Tools({ t }: { t: Texts }) {
  const [tools, setTools] = useState<ToolStatus[] | null>(null);
  const [terminal, setTerminal] = useState<string | null>(null);

  const refresh = useCallback(() => {
    setTools(null);
    void window.meow.checkTools().then(setTools);
  }, []);
  useEffect(refresh, [refresh]);

  // Terminal bırakılınca ya da ekran kapanınca kurulum süreci de kapanır.
  useEffect(() => () => void (terminal && window.meow.closeSession(terminal)), [terminal]);

  const run = async (tool: ToolId, action: 'install' | 'login' | 'update') => setTerminal(await window.meow.runSetup(tool, action, 90, 14));

  return (
    <div className="tools">
      {!tools && (
        <div className="tool-row loading">
          <span className="spinner" />
          <span className="tool-meta">{t.checking}</span>
        </div>
      )}
      {tools?.map((tool) => {
        const needsLogin = tool.installed && tool.login && !tool.loggedIn;
        const ok = tool.installed && tool.loggedIn !== false;
        return (
          <div className="tool-row" key={tool.id} data-kind={tool.id}>
            <span className={`tool-state ${ok ? 'ok' : tool.installed ? 'warn' : 'off'}`}>
              <Icon name={ok ? 'check' : tool.installed ? 'alert' : 'plus'} size={14} />
            </span>
            <div className="tool-info">
              <b className="with-logo">
                <Logo kind={tool.id} />
                {NAMES[tool.id]}
              </b>
              <span className="tool-meta">
                <span className={`chip ${tool.installed ? 'ok' : ''}`}>{tool.installed ? t.installed : t.missing}</span>
                {tool.loggedIn !== null && <span className={`chip ${tool.loggedIn ? 'ok' : 'warn'}`}>{tool.loggedIn ? t.loggedIn : t.loggedOut}</span>}
                {tool.version && <span className="version">{tool.version}</span>}
                {tool.outdated && <span className="chip warn">{t.updateAvailable.replace('{v}', tool.latest ?? '')}</span>}
              </span>
              {!tool.installed && <code>{tool.install}</code>}
              {needsLogin && <code>{tool.login}</code>}
            </div>
            {!tool.installed && (
              <button className="btn" onClick={() => void run(tool.id, 'install')}>
                {t.install}
              </button>
            )}
            {tool.outdated && (
              <button className="btn" onClick={() => void run(tool.id, 'update')}>
                {t.update}
              </button>
            )}
            {needsLogin && (
              <button className="btn" onClick={() => void run(tool.id, 'login')}>
                {t.login}
              </button>
            )}
          </div>
        );
      })}
      {terminal && (
        <div className="setup-terminal">
          <div className="setup-terminal-head">
            <Icon name="terminal" size={14} />
            <span>{t.shell}</span>
            <button className="btn ghost small" onClick={() => (setTerminal(null), refresh())}>
              {t.closeTerminal}
            </button>
          </div>
          <TerminalHost id={terminal} />
        </div>
      )}
      <div className="tools-foot">
        <button className="btn ghost small" onClick={refresh} disabled={!tools}>
          <Icon name="refresh" size={13} />
          {t.recheck}
        </button>
      </div>
    </div>
  );
}
