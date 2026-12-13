import { useEffect, useRef, useState } from 'react';
import type { ClaudeSession } from '../shared/types.ts';
import type { Texts } from './App.tsx';

// Bu süreden yeni yazılmış oturum büyük olasılıkla başka bir yerde hâlâ çalışıyordur.
const BUSY_MS = 3 * 60 * 1000;

interface Props {
  t: Texts;
  onImport: (session: ClaudeSession, fork: boolean) => void;
  onClose: () => void;
}

export function ImportDialog({ t, onImport, onClose }: Props) {
  const [list, setList] = useState<ClaudeSession[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    let live = true;
    void window.meow.claudeSessions().then((all) => live && setList(all));
    return () => void (live = false);
  }, []);

  const chosen = list?.find((s) => s.id === picked);
  const busy = chosen ? Date.now() - chosen.updated < BUSY_MS : false;
  const name = (cwd: string) => cwd.split(/[\\/]/).filter(Boolean).pop() ?? cwd;

  return (
    <dialog ref={dialog} className="modal hire import" onClose={onClose}>
      <h2>{t.importSession}</h2>
      <p className="panel-note">{t.importHint}</p>
      {!list && <p className="panel-note">{t.loading}</p>}
      {list?.length === 0 && <p className="panel-note">{t.importNone}</p>}
      <ul className="import-list" role="listbox" aria-label={t.importSession}>
        {list?.map((s) => (
          <li key={s.id}>
            <button type="button" role="option" aria-selected={s.id === picked} className={s.id === picked ? 'import-row on' : 'import-row'} onClick={() => setPicked(s.id)}>
              <b>{s.title}</b>
              <span>
                {name(s.cwd)} · {new Date(s.updated).toLocaleString()}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {busy && <p className="panel-note import-warn">{t.importBusy}</p>}
      <footer className="hire-foot">
        <button type="button" className="btn ghost" onClick={onClose}>
          {t.cancel}
        </button>
        <button type="button" className={busy ? 'btn primary' : 'btn'} disabled={!chosen} onClick={() => chosen && onImport(chosen, true)}>
          {t.importFork}
        </button>
        <button type="button" className={busy ? 'btn' : 'btn primary'} disabled={!chosen} onClick={() => chosen && onImport(chosen, false)}>
          {t.importResume}
        </button>
      </footer>
    </dialog>
  );
}
