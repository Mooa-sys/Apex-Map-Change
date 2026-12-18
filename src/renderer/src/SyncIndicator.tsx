import { RefreshCw } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { DisplayLanguage } from '../../shared/mapRotation';
import { copy } from './language';
import './syncIndicator.css';

export function SyncMark() {
  const id = useId();
  return (
    <svg className="sync-mark" viewBox="-5 -5 42 40" fill="#ff534e" aria-hidden="true">
      <defs>
        <clipPath id={`${id}-arms`}>
          <path d="M16 0 1 27.4l11.8-2.8-3-3.6L16 9.6 22.2 21l-3 3.6L31 27.4Z" />
        </clipPath>
        <linearGradient id={`${id}-light`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffd2ac" stopOpacity="0" />
          <stop offset=".38" stopColor="#ffd2ac" stopOpacity=".72" />
          <stop offset=".68" stopColor="#ffd2ac" stopOpacity=".28" />
          <stop offset="1" stopColor="#ffd2ac" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g clipPath={`url(#${id}-arms)`}>
        <rect width="32" height="28" />
        <rect className="sync-light" y="28" width="32" height="24" fill={`url(#${id}-light)`} />
      </g>
      <path className="sync-core" d="M16 21 L12.6 27.3 L16 29.4 L19.4 27.3 Z" />
    </svg>
  );
}

export function SyncStatus({ language }: { language: DisplayLanguage }) {
  return (
    <div className="sync-status" role="status">
      <SyncMark />
      <span>{copy[language].loading}</span>
    </div>
  );
}

export function SyncButton({ language, label, hint, busy, onSync }: {
  language: DisplayLanguage; label: string; hint?: string; busy: boolean; onSync: () => void;
}) {
  // Give an explicit click visual feedback even on a cache hit. Data renders
  // immediately, and automatic checks never start this timer.
  const [pressed, setPressed] = useState(false);
  useEffect(() => {
    if (!pressed) return;
    const timer = window.setTimeout(() => setPressed(false), 420);
    return () => window.clearTimeout(timer);
  }, [pressed]);
  const active = busy || pressed;
  const title = busy ? copy[language].loading : hint ?? label;
  return (
    <button className="icon sync-button" aria-label={label} title={title} aria-busy={busy}
      disabled={active} onClick={() => { setPressed(true); onSync(); }}>
      {active ? <SyncMark /> : <RefreshCw size={16} aria-hidden />}
    </button>
  );
}
