import { Bell, BellRing, Check, Clock3, RefreshCw } from 'lucide-react';
import { getApexMapByName } from '../../shared/mapConfig';
import { formatDay, formatMapName, type DisplayLanguage, type RotationEntry } from '../../shared/mapRotation';
import { copy } from './language';
import { SyncMark } from './SyncIndicator';
import type { useReminders } from './useReminders';

export function backgroundClass(map?: string) {
  return map ? getApexMapByName(map)?.backgroundClass ?? '' : '';
}

export function timeLabel(timestamp: number, clock: string, now: number, language: DisplayLanguage) {
  const day = formatDay(timestamp, now, language);
  return day === formatDay(now, now, language) ? clock : `${day} ${clock}`;
}

function remainingLabel(ms: number, language: DisplayLanguage) {
  const minutes = Math.ceil(ms / 60_000);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (language === 'en') {
    return [hours && hours + 'h', rest && rest + 'm', 'left'].filter(Boolean).join(' ');
  }
  return `剩 ${hours ? hours + '小时' : ''}${rest ? rest + '分钟' : ''}`;
}

type DisplayProps = { language: DisplayLanguage; now: number };
type ReminderControls = ReturnType<typeof useReminders>;

export function MapCaption({ next, reminder, language, now, stale, syncing }: DisplayProps & {
  next?: RotationEntry;
  reminder?: RotationEntry;
  stale: boolean;
  syncing: boolean;
}) {
  const t = copy[language];
  const target = reminder ?? next;
  const when = target && timeLabel(target.startMs, target.start, now, language);
  return (
    <span className="caption">
      {reminder ? <BellRing className="armed" size={14} /> :
        syncing ? <SyncMark /> : <img src="./mark.svg" alt="" draggable="false" />}
      <span>
        {target ? (
          <>{!reminder && t.next + ' · '}{formatMapName(target.map, language)}</>
        ) : t.current}
      </span>
      {target && <time>{reminder ? when : target.start}</time>}
      {stale && <small>{t.cache}</small>}
    </span>
  );
}

export function MapDetails({ current, language, now, retry }: DisplayProps & {
  current?: RotationEntry;
  retry: () => void;
}) {
  const t = copy[language];
  if (!current) {
    return (
      <div className="unavailable" role="status">
        <strong>{t.offline}</strong>
        <button onClick={retry}><RefreshCw size={14} />{t.retry}</button>
      </div>
    );
  }

  const progress = (now - current.startMs) / (current.endMs - current.startMs);
  const end = timeLabel(current.endMs, current.end, now, language);
  const mapName = formatMapName(current.map, language);
  return (
    <div className="details">
      <h1 aria-live="polite" title={mapName}>{mapName}</h1>
      <div className="timer" title={`${current.start} – ${current.end}`}>
        <Clock3 size={14} />
        {language === 'en' && t.ends}
        <strong>{end}</strong>
        {language === 'zh' && t.ends}
        <i aria-hidden="true" />
        <span role="timer">{remainingLabel(current.endMs - now, language)}</span>
      </div>
      <div className="track" aria-hidden="true"><div style={{ width: `${progress * 100}%` }} /></div>
    </div>
  );
}

export function MapList({ entries, language, now, reminders, onChoose }: DisplayProps & {
  entries: RotationEntry[];
  reminders: ReminderControls;
  onChoose?: (name: string) => void;
}) {
  const t = copy[language];
  if (!entries.length) return <div className="empty-list">{t.noMore}</div>;

  return (
    <ol className="map-list" aria-label={t.schedule}>
      {entries.map((entry) => {
        const active = reminders.isSet(entry);
        const name = formatMapName(entry.map, language);
        const day = formatDay(entry.startMs, now, language);
        const overnight = day !== formatDay(entry.endMs, now, language);
        const today = day === formatDay(now, now, language);
        const action = active ? t.cancel : t.remind;
        const BellIcon = active ? BellRing : Bell;
        const description = `${name} · ${day} ${entry.start}`;
        const nameAndArt = (
          <>
            <span className={`thumbnail ${backgroundClass(entry.map)}`} />
            <strong>{name}</strong>
          </>
        );
        return (
          <li key={entry.startMs} className="map-row">
            {onChoose ? (
              <button
                className="map-link"
                onClick={() => onChoose(entry.map)}
                title={`${name} · ${t.schedule}`}
                aria-label={`${description} · ${t.schedule}`}
              >
                {nameAndArt}
                <span className="start-time">
                  {!today ? day : language === 'en' && t.starts}
                  <time>{entry.start}</time>
                  {today && language === 'zh' && t.starts}
                </span>
              </button>
            ) : (
              <div className="slot">
                {nameAndArt}
                <span className="range">
                  {day}
                  <time>
                    {entry.start} – {entry.end}
                    {overnight && <sup aria-label={t.tomorrow} title={t.tomorrow}>+1</sup>}
                  </time>
                </span>
              </div>
            )}
            <button
              className="reminder icon"
              title={active ? `${t.reminderSet} · ${day} ${entry.start} · ${t.cancel}` : t.remind}
              aria-label={`${description} · ${action}`}
              aria-pressed={active}
              onClick={() => reminders.toggle(entry)}
            >
              <BellIcon size={17} />
              {active && <Check className="check" size={10} />}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
