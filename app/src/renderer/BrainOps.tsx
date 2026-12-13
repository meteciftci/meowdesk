// Beyin paneli: Durum (doktor + gözden geçirme + eşitleme) ve Hafıza (companion boyutları + sıkıştırma).
import { useCallback, useEffect, useState } from 'react';
import type { BrainHealth, BrainMemory, BrainSync } from '../shared/types.ts';
import type { Texts } from './App.tsx';
import { Confirm } from './Confirm.tsx';
import { Icon } from './Icons.tsx';

const Row = ({ label, value, warn }: { label: string; value: string | number; warn?: boolean }) => (
  <div className="brain-stat">
    <span>{label}</span>
    <b className={warn ? 'warn' : ''}>{value}</b>
  </div>
);

export function StatusTab({ t, openNote }: { t: Texts; openNote: (source: string) => void }) {
  const [health, setHealth] = useState<BrainHealth | null | undefined>(undefined);
  const [sync, setSync] = useState<BrainSync | null | 'busy'>(null);

  const load = useCallback(() => {
    setHealth(undefined);
    void window.meow.brainHealth().then(setHealth);
  }, []);
  useEffect(load, [load]);

  const run = async () => {
    setSync('busy');
    try {
      setSync(await window.meow.brainSync());
    } catch {
      setSync(null);
    }
    load();
  };

  return (
    <>
      <div className="brain-actions">
        <button className="btn" disabled={sync === 'busy'} onClick={() => void run()}>
          <Icon name="refresh" size={14} />
          {t.brainSync}
        </button>
        {sync === 'busy' && <span className="spinner" />}
        {sync && sync !== 'busy' && (
          <span className="panel-note">{`${t.brainSynced}: ${sync.indexed} · ${t.brainWarnings} ${sync.warnings} · ${t.brainConflicts} ${sync.conflicts}`}</span>
        )}
        {sync === null && <span />}
      </div>
      {health === undefined && <span className="spinner" />}
      {health === null && <p className="panel-note">{t.brainHealthFail}</p>}
      {health && (
        <>
          <section>
            <h3>{t.brainDoctor}</h3>
            <Row label={t.brainDoctorStatus} value={health.status || '-'} />
            <Row label={t.brainPending} value={health.pendingEvents} warn={health.pendingEvents > 0} />
            <Row label={t.brainMissingReceipts} value={health.missingReceipts} warn={health.missingReceipts > 0} />
            <Row label={t.brainSecrets} value={health.secretsRedacted} />
            <Row label={t.brainModelCalls} value={health.modelCalls ? t.brainYes : t.brainNo} warn={health.modelCalls} />
            <Row label={t.brainUpdates} value={health.updates || '-'} />
            {health.memoryOver.length > 0 && <Row label={t.brainMemoryOver} value={health.memoryOver.join(', ')} warn />}
          </section>
          <section>
            <h3>{t.brainReview}</h3>
            <Row label={t.brainInbox} value={health.inbox} warn={health.inbox > 0} />
            <Row label={t.brainTasks} value={`${health.openTasks} (${t.brainStale} ${health.staleTasks})`} warn={health.staleTasks > 0} />
            <Row label={t.brainThreadsCount} value={`${health.openThreads} (${t.brainStale} ${health.staleThreads})`} warn={health.staleThreads > 0} />
            {health.advice.map((a) => (
              <p className="panel-note" key={a}>
                {a}
              </p>
            ))}
          </section>
          {health.recent.length > 0 && (
            <section>
              <h3>{t.brainRecent}</h3>
              <ul className="brain-hits">
                {health.recent.map((r) => (
                  <li key={r.source}>
                    <button className="brain-hit" onClick={() => openNote(r.source)}>
                      <b>{r.title}</b>
                      <code>{r.source}</code>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </>
  );
}

export function MemoryTab({ t }: { t: Texts }) {
  const [memory, setMemory] = useState<BrainMemory | null | undefined>(undefined);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<'ok' | 'fail' | null>(null);

  const load = useCallback(() => {
    setMemory(undefined);
    void window.meow.brainMemory().then(setMemory);
  }, []);
  useEffect(load, [load]);

  const compact = async () => {
    setBusy(true);
    setDone(null);
    try {
      await window.meow.brainCompact();
    } catch {}
    // Başarı, komutun cevabına değil kasanın yeni durumuna bakılarak söylenir.
    const after = await window.meow.brainMemory();
    setMemory(after);
    setDone(after && after.files.every((f) => f.moved === 0) ? 'ok' : 'fail');
    setBusy(false);
  };
  const moving = memory?.files.reduce((sum, f) => sum + f.moved, 0) ?? 0;

  return (
    <>
      <p className="panel-note">{t.brainMemoryIntro}</p>
      {memory === undefined && <span className="spinner" />}
      {memory === null && <p className="panel-note">{t.brainHealthFail}</p>}
      {memory?.files.map((f) => (
        <div className="brain-file" key={f.name}>
          <div className="brain-stat">
            <span>{f.name}</span>
            <b className={f.moved ? 'warn' : ''}>{f.limit ? `${f.chars} / ${f.limit}` : f.chars}</b>
          </div>
          {f.limit > 0 && <progress max={f.limit} value={Math.min(f.chars, f.limit)} />}
          {f.moved > 0 && <small>{`${t.brainWillMove}: ${f.moved}`}</small>}
        </div>
      ))}
      {done && <p className="panel-note">{done === 'ok' ? t.brainCompacted : t.brainCompactFail}</p>}
      {memory && (
        <div className="brain-actions">
          <button className="btn" disabled={busy || moving === 0} onClick={() => setConfirm(true)}>
            {t.brainCompact}
          </button>
          {busy && <span className="spinner" />}
          {moving === 0 && <span className="panel-note">{t.brainWithinLimit}</span>}
        </div>
      )}
      {confirm && <Confirm message={t.brainCompactConfirm} action={t.brainCompact} t={t} onConfirm={() => void compact()} onClose={() => setConfirm(false)} />}
    </>
  );
}
