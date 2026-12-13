// Ayarlar > Beyin: kurulu İkinci Beyin kasasını gösterir; yoksa kurar, eskiyse günceller.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BrainResult, BrainStatus, BrainStep, Settings } from '../shared/types.ts';
import type { Texts } from './App.tsx';
import { Icon } from './Icons.tsx';

export function Brain({ t, settings }: { t: Texts; settings: Settings }) {
  const [status, setStatus] = useState<BrainStatus | null>(null);
  const [step, setStep] = useState<BrainStep | ''>('');
  const [result, setResult] = useState<BrainResult | null>(null);

  const asked = useRef(0);
  const running = useRef(false);
  const refresh = useCallback(() => {
    const id = ++asked.current;
    setStatus(null);
    void window.meow.brainStatus().then((s) => id === asked.current && setStatus(s));
  }, []);
  useEffect(refresh, [refresh, settings.brainVault]);
  useEffect(() => window.meow.onBrainStep(setStep), []);

  const steps: Record<BrainStep, string> = {
    download: t.brainStepDownload,
    verify: t.brainStepVerify,
    unpack: t.brainStepUnpack,
    install: t.brainStepInstall,
    check: t.brainStepCheck,
  };
  const messages: Record<BrainResult['code'], string> = {
    installed: t.brainInstalled,
    updated: t.brainUpdated,
    vault: t.brainErrVault,
    python: t.brainErrPython,
    network: t.brainErrNetwork,
    checksum: t.brainErrChecksum,
    unpack: t.brainErrUnpack,
    install: t.brainErrInstall,
  };

  const found = !!status?.version;
  const vault = status?.vault || settings.brainVault;

  const run = async () => {
    if (running.current) return;
    running.current = true;
    setResult(null);
    try {
      // Kurulu kasa yoksa önce hedef klasör seçilir.
      if (!found && !settings.brainVault && !(await window.meow.brainChoose())) return;
      setStep('download');
      setResult(await window.meow.brainInstall());
    } catch {
      setResult({ ok: false, code: 'install', detail: '' });
    } finally {
      running.current = false;
      setStep('');
      refresh();
    }
  };

  return (
    <div className="tools">
      <p className="panel-note">{t.brainIntro}</p>
      {!status && (
        <div className="tool-row loading">
          <span className="spinner" />
        </div>
      )}
      {status && (
        <div className="tool-row" data-kind="brain">
          <span className={`tool-state ${found ? 'ok' : 'off'}`}>
            <Icon name={found ? 'check' : 'plus'} size={14} />
          </span>
          <div className="tool-info">
            <b>{t.brainTitle}</b>
            <span className="tool-meta">
              <span className={`chip ${found ? 'ok' : ''}`}>{found ? t.brainFound : t.brainMissing}</span>
              {found && <span className="version">{`${t.brainVersion} ${status.version}`}</span>}
              {status.update && <span className="chip warn">{`${t.brainNew} ${status.latest}`}</span>}
            </span>
            {vault ? <code>{vault}</code> : <span className="tool-meta">{t.brainNoFolder}</span>}
            {!status.python && <span className="tool-meta">{t.brainNoPython}</span>}
          </div>
          <button className="btn" disabled={!!step} onClick={() => void window.meow.brainChoose()}>
            <Icon name="folder" size={14} />
            {t.brainChooseBtn}
          </button>
          {(!found || status.update) && (
            <button className="btn" disabled={!!step || !status.python} onClick={() => void run()}>
              {found ? t.brainUpdate : t.brainInstall}
            </button>
          )}
        </div>
      )}
      {step && (
        <div className="tool-row loading">
          <span className="spinner" />
          <span className="tool-meta">{steps[step]}</span>
        </div>
      )}
      {result && (
        <div className="tool-row">
          <span className={`tool-state ${result.ok ? 'ok' : 'warn'}`}>
            <Icon name={result.ok ? 'check' : 'alert'} size={14} />
          </span>
          <div className="tool-info">
            <span>{messages[result.code]}</span>
            {result.detail && !result.ok && <code>{result.detail}</code>}
          </div>
        </div>
      )}
      <div className="tools-foot">
        <button className="btn ghost small" onClick={refresh} disabled={!status || !!step}>
          <Icon name="refresh" size={13} />
          {t.recheck}
        </button>
      </div>
    </div>
  );
}
