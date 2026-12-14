import { useEffect, useRef } from 'react';
import type { Approval, Session } from '../shared/types.ts';
import { Status, type Texts } from './App.tsx';
import { Icon } from './Icons.tsx';
import { Logo } from './Logos.tsx';
import { view } from './terminals.ts';

export function TerminalHost({ id }: { id: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const { term, fit, element } = view(id);
    const node = box.current!;
    node.append(element);
    if (!term.element) term.open(element);
    const resize = () => fit.fit();
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    resize();
    window.meow.resize(id, term.cols, term.rows);
    term.focus();
    return () => {
      observer.disconnect();
      element.remove();
    };
  }, [id]);
  return <div className="terminal" ref={box} />;
}

interface Props {
  session: Session | undefined;
  title: string;
  approvals: Approval[];
  focused: boolean;
  t: Texts;
  onFocus: () => void;
}

export function Pane({ session, title, approvals, focused, t, onFocus }: Props) {
  return (
    <section className={`pane${focused ? ' focused' : ''}${session ? '' : ' vacant'}`} onMouseDown={onFocus}>
      {session ? (
        <>
          <header className="pane-head" data-kind={session.kind}>
            <i className={`state-dot ${session.status}`} />
            <Logo kind={session.kind} />
            <b>{title}</b>
            <Status status={session.status} t={t} />
            <span className="pane-activity">{session.activity}</span>
            <button className="icon-btn" title={t.close} onClick={() => void window.meow.closeSession(session.id)}>
              <Icon name="close" size={13} />
            </button>
          </header>
          <TerminalHost key={session.id} id={session.id} />
          {approvals.map((a) => (
            <div className="approval" key={a.id} role="alert">
              <div className="approval-head">
                <Icon name="shield" />
                <span>{t.approval}</span>
                <b>{a.app ? (a.tool === 'dismiss_agent' ? t.dismissAgent : t.openAgent) : a.tool}</b>
              </div>
              <code>{a.detail}</code>
              <div className="approval-actions">
                <button className="btn primary" onClick={() => window.meow.answer(a.id, 'allow')}>
                  <Icon name="check" size={14} />
                  {t.allow}
                </button>
                <button className="btn danger" onClick={() => window.meow.answer(a.id, 'deny')}>
                  {t.deny}
                </button>
                {!a.app && (
                  <button className="btn ghost" onClick={() => window.meow.answer(a.id, null)}>
                    <Icon name="terminal" size={14} />
                    {t.toTerminal}
                  </button>
                )}
              </div>
            </div>
          ))}
        </>
      ) : (
        <div className="pane-empty">
          <Icon name="terminal" size={22} />
          <b>{t.emptyPaneTitle}</b>
          <p>{t.emptyPane}</p>
        </div>
      )}
    </section>
  );
}
