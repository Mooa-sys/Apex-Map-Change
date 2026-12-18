import { ArrowUpRight, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DisplayLanguage } from '../../shared/mapRotation';
import {
  isPlausibleSeasonStart, nextStatsRun, SEASON_COUNTDOWN_URL, STATS_MAX_AGE_MS, STATS_URL,
  type RankedStatsData, type RankedStatsResponse
} from '../../shared/rankedStats';
import { copy } from './language';
import { PanelHeader } from './PanelHeader';
import { SyncButton, SyncStatus } from './SyncIndicator';
import './rankedStats.css';

const RETRY_MS = 15 * 60_000;

function expiresAt(data: RankedStatsData) {
  return Math.min(Date.parse(data.fetchedAt), Date.parse(data.updatedAt)) + STATS_MAX_AGE_MS;
}

export function statsCacheUntil(result?: RankedStatsResponse) {
  return result?.data && result.isStale ? expiresAt(result.data) : 0;
}

// Check the Worker shortly after its next publication, only while this page is mounted.
export function nextStatsCheck(result: RankedStatsResponse | undefined, now: number): number {
  if (!result?.data) return RETRY_MS;
  const fetched = Date.parse(result.data.fetchedAt);
  const untilPublication = nextStatsRun(fetched) + 2 * 60_000 - now;
  const untilExpiry = expiresAt(result.data) - now;
  if (untilExpiry <= 0) return RETRY_MS;
  const delay = untilPublication > 0 ? untilPublication : RETRY_MS;
  return Math.min(untilExpiry, result.isStale ? Math.min(delay, RETRY_MS) : delay);
}

function localTime(timestamp: string, now: number) {
  const date = new Date(timestamp);
  const day = date.toDateString() === new Date(now).toDateString() ? '' : `${date.getMonth() + 1}/${date.getDate()} `;
  return <time dateTime={timestamp} aria-label={date.toLocaleString()}>{day}{date.toTimeString().slice(0, 5)}</time>;
}

async function requestStats(force: boolean): Promise<RankedStatsResponse> {
  if (window.apexMap) return window.apexMap.getRankedStats(force);
  const response = await fetch(force ? '/api/ranked-stats?force=true' : '/api/ranked-stats', { cache: 'no-store' });
  return response.json();
}

export function RankedStats({ language, now, onBack, onCacheUntil }: {
  language: DisplayLanguage; now: number; onBack: () => void; onCacheUntil: (expires: number) => void;
}) {
  const [result, setResult] = useState<RankedStatsResponse>();
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const zh = language === 'zh';
  const t = copy[language];
  const data = result?.data;

  useEffect(() => {
    let active = true;
    let timer: number;
    async function load(force = false) {
      const stats = await requestStats(force).catch(() => undefined);
      if (active) {
        setResult(stats);
        onCacheUntil(statsCacheUntil(stats));
        setLoading(false);
        // A publication can fall inside the desktop's five-minute reuse window.
        timer = window.setTimeout(() => void load(true), nextStatsCheck(stats, Date.now()));
      }
    }
    void load(attempt > 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [attempt, onCacheUntil]);

  const retry = () => { setLoading(true); setAttempt(n => n + 1); };
  const title = <>
    {t.stats}
    {data && <small>S{data.season} · {zh ? `第 ${data.split} 赛段` : `Split ${data.split}`}</small>}
  </>;
  return (
    <>
      <PanelHeader language={language} title={title} onBack={onBack} />
      {data ? (
        <RankedStatsView data={data} language={language} now={now} loading={loading} retry={retry} />
      ) : loading ? <SyncStatus language={language} /> : (
        <div className="unavailable" role="status">
          {zh ? '暂时无法获取赛季数据' : 'Season stats unavailable'}
          <button onClick={retry}><RefreshCw size={14} />{t.retry}</button>
        </div>
      )}
    </>
  );
}

export function seasonRemaining(ms: number, language: DisplayLanguage) {
  if (ms <= 0) return null;
  const zh = language === 'zh';
  const hours = Math.floor(ms / 3_600_000);
  if (!hours) {
    const minutes = Math.ceil(ms / 60_000);
    return zh ? `${minutes} 分钟` : `${minutes}m`;
  }
  const days = Math.floor(hours / 24);
  const minutes = Math.floor(ms / 60_000) % 60;
  if (days) return zh ? `${days} 天 ${hours % 24} 小时` : `${days}d ${hours % 24}h`;
  return zh ? `${hours} 小时 ${minutes} 分钟` : `${hours}h ${minutes}m`;
}

function SeasonCountdown({ data, now, language }: {
  data: RankedStatsData; now: number; language: DisplayLanguage;
}) {
  const zh = language === 'zh';
  const next = 'S' + (data.season + 1);
  const start = data.nextSeasonStartsAt;
  if (!isPlausibleSeasonStart(start, now)) {
    return <div className="season-countdown">
      <span>{zh ? `${next} 开启时间` : `${next} launch`}</span>
      <span className="pending">{zh ? '待确认' : 'To be confirmed'}</span>
    </div>;
  }
  const date = new Date(start);
  const dateLabel = date.toLocaleString(zh ? 'zh-CN' : 'en-US', {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  const hint = zh ? '第三方预估，按本地时间显示，最终以官方公告为准' : 'Third-party estimate in local time. Subject to change.';
  return (
    <a className="season-countdown" href={SEASON_COUNTDOWN_URL} target="_blank" rel="noreferrer" title={hint}>
      <span>{zh ? `${next} 预计开启` : `${next} estimated start`} <ArrowUpRight size={13} aria-hidden />
        <time dateTime={start}>{dateLabel}</time>
      </span>
      <strong role="timer">{seasonRemaining(date.getTime() - now, language)}</strong>
    </a>
  );
}

export function RankedStatsView({ language, data, loading, retry, now = Date.now() }: {
  language: DisplayLanguage; data: RankedStatsData;
  loading: boolean; retry: () => void; now?: number;
}) {
  const zh = language === 'zh';
  const refresh = zh ? '检查云端赛季数据（每 4 小时抓取）' : 'Check season stats (collected every 4 hours)';
  const sample = data.totalPlayers.toLocaleString(language);
  const ranks = [
    { icon: 'master', label: zh ? '大师' : 'Master', players: data.masterPlayers },
    { icon: 'predator', label: zh ? '猎杀者' : 'Predator', players: data.predatorPlayers }
  ];
  return (
    <section className="ranked-stats" aria-busy={loading}>
      <div className="rank-totals" title={zh ? `样本共 ${sample} 人` : `Sample of ${sample} players`}>
        {ranks.map(({ icon, label, players }) => (
          <div key={icon} role="group" aria-label={!zh && icon === 'predator' ? 'Apex Predator' : label}>
            <img src={`./ranked-icons/${icon}.png`} alt="" draggable="false" />
            <div className="rank-label">
              {label}
              <span>{(players / data.totalPlayers * 100).toFixed(2)}%</span>
            </div>
            <strong>{players.toLocaleString(language)}</strong>
          </div>
        ))}
      </div>
      <div className="rank-cutoff">
        {zh ? 'PC 猎杀线' : 'PC Predator cutoff'}
        {data.predatorCutoffRp == null
          ? <span>{zh ? '暂无数据' : 'Unavailable'}</span>
          : <strong>{data.predatorCutoffRp.toLocaleString(language)} RP</strong>}
      </div>
      <SeasonCountdown data={data} language={language} now={now} />
      <footer>
        <a className="rank-source" href={STATS_URL} target="_blank" rel="noreferrer">
          Apex Legends Status <ArrowUpRight size={13} aria-hidden />
        </a>
        <p className="rank-updated" role="status" tabIndex={0} aria-describedby="rank-fetch-time">
          {zh ? '网页更新' : 'Updated'} {localTime(data.updatedAt, now)}
          <span className="rank-fetched" id="rank-fetch-time" role="tooltip">
            {zh ? '云端抓取' : 'Fetched'} {localTime(data.fetchedAt, now)}
          </span>
        </p>
        <SyncButton language={language} label={refresh} busy={loading} onSync={retry} />
      </footer>
    </section>
  );
}
