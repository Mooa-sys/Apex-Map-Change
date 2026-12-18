import {
  CalendarDays, ChevronLeft, ChevronRight, Ellipsis, Languages,
  Maximize2, Minimize2, Pin, SquareArrowOutUpRight, Trophy, X
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import type { DisplayLanguage } from '../../shared/mapRotation';
import { version } from '../../../package.json';
import { RANKED_URL } from '../../shared/rankedSchedule';
import { COMPACT_SIZE, DEFAULT_PINNED, EDGE_PEEK_SIZE, WINDOW_SIZE, type WindowLayout } from '../../shared/windowConfig';
import { backgroundClass, MapCaption, MapDetails, MapList } from './MapDisplay';
import { MapFilter } from './MapFilter';
import { SyncButton, SyncStatus } from './SyncIndicator';
import { IconButton, PanelHeader } from './PanelHeader';
import { UpdateButton, useAppUpdate } from './AppUpdate';
import { RankedStats } from './RankedStats';
import { cacheLabel, copy, syncSummary, useLanguage } from './language';
import { useReminders } from './useReminders';
import { useRotation } from './useRotation';

const desktop = window.apexMap;
const dimensions = {
  '--width': `${WINDOW_SIZE.width}px`,
  '--height': `${WINDOW_SIZE.height}px`,
  '--peek-width': `${EDGE_PEEK_SIZE}px`,
  '--compact-width': `${COMPACT_SIZE.width}px`,
  '--compact-height': `${COMPACT_SIZE.height}px`
} as CSSProperties;

type View = 'map' | 'schedule' | 'settings' | 'stats' | 'compact';

export function App() {
  const { language, setLanguage } = useLanguage();
  const update = useAppUpdate();
  const { data, now, checkedAt, loading, stale, refreshing, refresh } = useRotation();
  const [statsCachedUntil, setStatsCachedUntil] = useState(0);
  const [view, setView] = useState<View>('map');
  const [pinned, setPinned] = useState(desktop?.initialPinned ?? DEFAULT_PINNED);
  const [filter, setFilter] = useState('');
  const [layout, setLayout] = useState<WindowLayout>();
  const card = useRef<HTMLElement>(null);
  const [message, setMessage] = useState('');
  const timeout = useRef<number>();
  const notify = useCallback((text: string) => {
    window.clearTimeout(timeout.current);
    setMessage(text);
    timeout.current = window.setTimeout(() => setMessage(''), 2300);
  }, []);
  useEffect(() => () => window.clearTimeout(timeout.current), []);
  useEffect(() => {
    if (!desktop) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncMotion = () => desktop.setReducedMotion(motion.matches);
    const unsubscribe = desktop.onLayout(next => {
      setLayout(next);
      setView(current => next.compact ? 'compact' : current === 'compact' ? 'map' : current);
    });
    syncMotion();
    motion.addEventListener('change', syncMotion);
    return () => {
      unsubscribe();
      motion.removeEventListener('change', syncMotion);
    };
  }, []);
  useLayoutEffect(() => {
    if (!layout?.duration || !card.current || !desktop) return;
    // Leave the outgoing region available until Chromium has painted the final
    // frame. A reversed animation cancels the notification for the old layout.
    let cancelled = false;
    let frame = 0;
    const animations = card.current.getAnimations();
    void Promise.allSettled(animations.map(animation => animation.finished)).then(() => {
      if (cancelled) return;
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => desktop.layoutDone(layout.id));
      });
    });
    return () => { cancelled = true; cancelAnimationFrame(frame); };
  }, [layout]);
  const reminders = useReminders(now, language, notify, data);
  const t = copy[language];
  const compact = view === 'compact';
  const edge = layout?.edge;
  const peeking = compact && layout?.peek;
  const showingMap = view === 'map' || compact;
  const entries = data?.upcoming ?? [];
  const maps = [...new Set(entries.map(entry => entry.map))];
  const selected = maps.includes(filter) ? filter : '';
  const syncing = !data && (loading || refreshing);
  useEffect(() => {
    if (filter && !selected) setFilter('');
  }, [filter, selected]);

  const open = useCallback((page: View, map = '') => {
    setFilter(map);
    setMessage('');
    if (desktop && compact !== (page === 'compact')) {
      void desktop.setCompactMode(!compact);
      return;
    }
    setView(page);
  }, [compact]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && view !== 'map') open('map');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, open]);

  async function sync() {
    const fetchedAt = await refresh(true);
    if (fetchedAt === undefined) return;
    notify(!fetchedAt ? t.failed : fetchedAt === data?.fetchedAt ? t.unchanged : t.refreshed);
  }

  const hero = (
    <section className={`hero ${syncing ? 'syncing' : backgroundClass(data?.current.map)}`} aria-label={t.current} aria-hidden={peeking}>
      <div className="drag-surface" {...(compact ? compactDrag(() => open('map'), t.dragHint) : {})}>
        {syncing ? <SyncStatus language={language} /> : (
          <>
            <MapCaption language={language} now={now} syncing={refreshing} next={compact ? entries[0] : undefined}
              reminder={compact && data ? reminders.nextReminder : undefined} />
            <MapDetails current={data?.current} language={language} now={now} retry={sync} />
          </>
        )}
      </div>
      <div className="tools">
        {compact ? (
          <IconButton label={t.expand} icon={Maximize2} action={() => open('map')} />
        ) : (
          <>
            <IconButton label={t.stats} icon={Trophy} action={() => open('stats')} />
            <IconButton label={t.schedule} icon={CalendarDays} action={() => open('schedule')} />
            <IconButton label={t.compact} icon={Minimize2} action={() => open('compact')} />
            <IconButton label={t.more} icon={Ellipsis} action={() => open('settings')} />
          </>
        )}
      </div>
    </section>
  );

  return (
    <div className={desktop ? 'desktop' : `preview ${backgroundClass(data?.current.map)}`} style={dimensions}>
      <main ref={card} className={`widget ${view}${edge ? ' dock-' + edge : ''}${peeking ? ' peeking' : ''}`}
        data-instant={layout?.duration === 0 || undefined}
        style={layout && {
          left: layout.left, top: layout.top, '--duration': `${layout.duration}ms`
        } as CSSProperties}>
        {showingMap ? (
          <>
            {hero}
            {data && (
              <MapList entries={entries.slice(0, 2)} now={now} language={language} reminders={reminders}
                onChoose={name => open('schedule', name)} />
            )}
            {!data && !syncing && <div className="empty-list">Apex Legends Status</div>}
          </>
        ) : view === 'stats' ? (
          <RankedStats language={language} now={now} onBack={() => open('map')} onCacheUntil={setStatsCachedUntil} />
        ) : view === 'schedule' ? (
          <>
            <PanelHeader language={language} title={t.schedule} onBack={() => open('map')} minimize={false}>
              <MapFilter language={language} maps={maps} value={selected} onChange={setFilter} />
            </PanelHeader>
            {syncing ? <SyncStatus language={language} /> : (
              <MapList key={selected} entries={entries.filter(item => !selected || item.map === selected)}
                now={now} language={language} reminders={reminders} />
            )}
          </>
        ) : (
          <>
            <PanelHeader language={language} title={<>{t.more}<small className="version">v{version}</small></>}
              onBack={() => open('map')}>
              {desktop && (
                <IconButton label={t.shortcut} icon={SquareArrowOutUpRight} action={async () => {
                  notify(await desktop.createShortcut() ? t.shortcutReady : t.shortcutFailed);
                }} />
              )}
            </PanelHeader>
            <Settings
              update={update}
              pinned={pinned} togglePin={() => {
                void desktop?.setAlwaysOnTop(!pinned);
                setPinned(!pinned);
              }}
              language={language} setLanguage={lang => { setLanguage(lang); setMessage(''); }}
              now={now} checkedAt={checkedAt} fetchedAt={data?.fetchedAt}
              cache={cacheLabel(language, !!data && stale, statsCachedUntil > now)}
              sync={sync} refreshing={refreshing || loading}
            />
          </>
        )}
        {compact && edge && (
          <button className="peek-tab" aria-label={t.reveal} aria-hidden={!peeking}
            tabIndex={peeking ? 0 : -1} onClick={() => void desktop?.revealDock()}>
            {edge === 'left' ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
          </button>
        )}
        {!peeking && <div className="feedback" role="status">{message}</div>}
      </main>
    </div>
  );
}

function compactDrag(expand: () => void, hint: string) {
  return {
    title: hint,
    onDoubleClick: expand,
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      if (!desktop || event.button !== 0 || !event.isPrimary || (event.target as Element).closest('button')) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      void desktop.startDrag();
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) void desktop?.moveDrag();
    },
    onLostPointerCapture: () => void desktop?.endDrag()
  };
}

function Settings({ update, pinned, togglePin, language, setLanguage, now, checkedAt, fetchedAt, cache, sync, refreshing }: {
  update: ReturnType<typeof useAppUpdate>;
  pinned: boolean;
  togglePin: () => void;
  language: DisplayLanguage;
  setLanguage: (language: DisplayLanguage) => void;
  now: number;
  checkedAt?: string;
  fetchedAt?: string;
  cache: string;
  sync: () => void;
  refreshing: boolean;
}) {
  const t = copy[language];
  return (
    <section className="preferences">
      {desktop && (
        <button className="setting pin" role="switch" aria-checked={pinned} onClick={togglePin}>
          <Pin size={16} />{t.pin}<span className="toggle" />
        </button>
      )}
      <div className="setting">
        <Languages size={16} />{t.language}
        <div className="languages" role="group" aria-label={t.language}>
          {(['zh','en'] as const).map(lang => (
            <button key={lang} aria-pressed={lang === language} onClick={() => setLanguage(lang)}>
              {lang === 'zh' ? '中文' : 'English'}
            </button>
          ))}
        </div>
      </div>
      <div className="source">
        <div>
          <div className="source-title">
            <a href={RANKED_URL} target="_blank" rel="noreferrer" title={t.source}>Apex Legends Status ↗</a>
            {cache && <small className="cache-label">{cache}</small>}
          </div>
          <p>{syncSummary(language, now, checkedAt, fetchedAt)}</p>
        </div>
        <SyncButton language={language} label={t.refresh} hint={t.syncHint} busy={refreshing} onSync={sync} />
      </div>
      {desktop && (
        <div className="app-actions">
          <UpdateButton language={language} update={update} />
          <button className="exit" onClick={() => desktop.close()}><X size={14} />{t.close}</button>
        </div>
      )}
    </section>
  );
}
