import { useEffect, useState } from 'react';
import type { Limit, LimitInfo } from '../shared/types.ts';
import type { Texts } from './App.tsx';

const NAMES: Record<LimitInfo['id'], string> = { claude: 'Claude', codex: 'Codex', agy: 'Antigravity' };

// Sıfırlanmaya kalan süre: "2s 10dk" ya da "3g".
function left(iso: string | undefined, t: Texts) {
  const ms = iso ? Date.parse(iso) - Date.now() : 0;
  if (!(ms > 0)) return '';
  const min = Math.round(ms / 60_000);
  if (min >= 2880) return `${Math.round(min / 1440)}${t.limitDay}`;
  return min >= 60 ? `${Math.floor(min / 60)}${t.limitHour} ${min % 60}${t.limitMin}` : `${min}${t.limitMin}`;
}

function Bar({ label, limit, t }: { label: string; limit?: Limit; t: Texts }) {
  if (!limit) return null;
  const level = limit.used >= 90 ? 'hot' : limit.used >= 70 ? 'warm' : '';
  const reset = left(limit.resetsAt, t);
  return (
    <div className="limit-row" title={reset ? `${t.limitResets}: ${reset}` : undefined}>
      <span>{label}</span>
      <div className="limit-bar">
        <i className={level} style={{ width: `${limit.used}%` }} />
      </div>
      <b>{limit.used}%</b>
    </div>
  );
}

export function Limits({ t }: { t: Texts }) {
  const [items, setItems] = useState<LimitInfo[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () => void window.meow.limits().then((all) => alive && setItems(all));
    load();
    const timer = setInterval(load, 30_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);
  if (!items.length) return null;
  return (
    <div className="limits" aria-label={t.limits}>
      <div className="limits-head">
        <span>{t.limits}</span>
        <button className="icon-btn" title={t.limitRefresh} onClick={() => void window.meow.limits(true).then(setItems)}>
          ↻
        </button>
      </div>
      {items.map((p) => (
        <div className="limit-provider" key={p.id}>
          <div className="limit-name">{NAMES[p.id]}</div>
          <Bar label={t.limitShort} limit={p.short} t={t} />
          <Bar label={t.limitWeek} limit={p.week} t={t} />
        </div>
      ))}
    </div>
  );
}
