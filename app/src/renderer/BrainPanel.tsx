// Beyin paneli: açık konular, son oturum, arama ve not görüntüleme. Yalnız okur.
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import type { BrainHit, BrainNote, BrainOverview } from '../shared/types.ts';
import type { Texts } from './App.tsx';
import { MemoryTab, StatusTab } from './BrainOps.tsx';
import { Icon } from './Icons.tsx';

// Markdown'ın küçük bir bölümü: başlık, madde, **kalın**, `kod`, [[bağlantı]]. HTML üretmez.
const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|\[\[[^\]]+\]\])/g;

function Inline({ text, open }: { text: string; open: (name: string) => void }) {
  return (
    <>
      {text.split(INLINE).map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <b key={i}>{part.slice(2, -2)}</b>;
        if (part.startsWith('`') && part.endsWith('`') && part.length > 2) return <code key={i}>{part.slice(1, -1)}</code>;
        if (part.startsWith('[[') && part.endsWith(']]')) {
          const name = part.slice(2, -2).split('|')[0]!.trim();
          return (
            <button key={i} className="brain-link" onClick={() => open(name)}>
              {name}
            </button>
          );
        }
        return <Fragment key={i}>{part}</Fragment>;
      })}
    </>
  );
}

export function Markdown({ text, open }: { text: string; open: (name: string) => void }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (!list.length) return;
    const items = list;
    blocks.push(
      <ul key={`ul${blocks.length}`}>
        {items.map((item, i) => (
          <li key={i}>
            <Inline text={item} open={open} />
          </li>
        ))}
      </ul>,
    );
    list = [];
  };
  for (const line of text.split('\n')) {
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      list.push(bullet[1]!);
      continue;
    }
    flush();
    if (heading) {
      const Tag = (`h${Math.min(heading[1]!.length + 2, 6)}`) as 'h3';
      blocks.push(
        <Tag key={blocks.length}>
          <Inline text={heading[2]!} open={open} />
        </Tag>,
      );
    } else if (line.trim() && !/^---+$/.test(line.trim())) {
      blocks.push(
        <p key={blocks.length}>
          <Inline text={line} open={open} />
        </p>,
      );
    }
  }
  flush();
  return <div className="brain-md">{blocks}</div>;
}

export function BrainPanel({ t, onClose, onSettings }: { t: Texts; onClose: () => void; onSettings: () => void }) {
  const [overview, setOverview] = useState<BrainOverview | null>(null);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<BrainHit[] | null>(null);
  const [note, setNote] = useState<BrainNote | null>(null);
  const [missing, setMissing] = useState('');
  const [tab, setTab] = useState<'home' | 'status' | 'memory'>('home');
  const latest = useRef(0);

  useEffect(() => void window.meow.brainOverview().then(setOverview), []);
  useEffect(() => {
    // Onay penceresi açıkken Escape yalnız onu kapatır.
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('dialog[open]') && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Yazarken her tuşta değil, kısa bir beklemeden sonra aranır; eski cevap yenisini ezmez.
  useEffect(() => {
    const id = ++latest.current;
    if (!query.trim()) return setHits(null);
    const timer = setTimeout(() => void window.meow.brainSearch(query).then((r) => id === latest.current && setHits(r)), 300);
    return () => clearTimeout(timer);
  }, [query]);

  // Son tıklama kazanır: geciken eski cevap yenisini ya da Geri'yi ezmez.
  const opened = useRef(0);
  const show = async (source: string) => {
    const id = ++opened.current;
    setMissing('');
    const found = await window.meow.brainNote(source);
    if (id !== opened.current) return;
    if (found) setNote(found);
    else setMissing(source);
  };
  // [[ad]] bağlantısı bir dosya yolu değil, not adıdır: ilk sonuç açılır.
  const openName = async (name: string) => {
    const id = ++opened.current;
    setMissing('');
    const [first] = await window.meow.brainSearch(name);
    if (id !== opened.current) return;
    if (first) await show(first.source);
    else setMissing(name);
  };

  const vault = overview?.vault;
  const empty = overview && !overview.threads && !overview.session;

  return (
    <aside className="brain-panel" aria-label={t.brainTitle}>
      <header className="brain-head">
        {note ? (
          <button className="btn ghost small" onClick={() => (opened.current++, setNote(null))}>
            <Icon name="arrow" size={13} className="flip" />
            {t.brainBack}
          </button>
        ) : (
          <b>{t.brainTitle}</b>
        )}
        <button className="icon-btn" title={t.closeDialog} onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>

      {!overview && <div className="brain-body"><span className="spinner" /></div>}

      {overview && !vault && (
        <div className="brain-body">
          <p className="panel-note">{t.brainNotFound}</p>
          <button className="btn" onClick={onSettings}>
            {t.brainOpenSettings}
          </button>
        </div>
      )}

      {vault && (
        <>
          {!note && (
            <div className="segmented brain-tabs" role="tablist">
              {(['home', 'status', 'memory'] as const).map((k) => (
                <button key={k} role="tab" aria-selected={k === tab} className={k === tab ? 'on' : ''} onClick={() => (opened.current++, setMissing(''), setTab(k), setQuery(''))}>
                  {k === 'home' ? t.brainTabHome : k === 'status' ? t.brainTabStatus : t.brainTabMemory}
                </button>
              ))}
            </div>
          )}
          {!note && tab === 'home' && (
            <input
              className="input brain-search"
              type="search"
              value={query}
              placeholder={t.brainSearchPlaceholder}
              spellCheck={false}
              autoFocus
              onChange={(e) => (setMissing(''), setQuery(e.target.value))}
            />
          )}
          <div className="brain-body">
            {missing && <p className="panel-note">{`${t.brainNoteMissing}: ${missing}`}</p>}
            {note && (
              <>
                <code className="brain-source">{note.source}</code>
                <Markdown text={note.text} open={(n) => void openName(n)} />
              </>
            )}
            {!note && tab === 'home' && hits && (
              <ul className="brain-hits">
                {hits.length === 0 && <li className="panel-note">{t.brainNoResults}</li>}
                {hits.map((h) => (
                  <li key={h.source}>
                    <button className="brain-hit" onClick={() => void show(h.source)}>
                      <b>{h.title}</b>
                      <code>{h.source}</code>
                      <span>{h.text}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {!note && tab === 'status' && <StatusTab t={t} openNote={(s) => void show(s)} />}
            {!note && tab === 'memory' && <MemoryTab t={t} />}
            {!note && tab === 'home' && !hits && (
              <>
                {empty && <p className="panel-note">{t.brainEmpty}</p>}
                {overview.threads && (
                  <section>
                    <h3>{t.brainThreads}</h3>
                    <Markdown text={overview.threads} open={(n) => void openName(n)} />
                  </section>
                )}
                {overview.session && (
                  <section>
                    <h3>{t.brainSession}</h3>
                    <Markdown text={overview.session} open={(n) => void openName(n)} />
                  </section>
                )}
              </>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
