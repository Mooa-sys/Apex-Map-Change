import { RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DisplayLanguage } from '../../shared/mapRotation';
import type { RankedStatsResponse } from '../../shared/rankedStats';
import { copy } from './language';
import './rankedStats.css';

export function RankedStats({ language }: { language: DisplayLanguage }) {
  const [result, setResult] = useState<RankedStatsResponse>();
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const zh = language === 'zh';
  const t = copy[language];
  const data = result?.data;
  const refresh = zh ? '刷新赛季数据' : 'Refresh season stats';

  useEffect(() => {
    let active = true;
    async function load() {
      const stats = await window.apexMap?.getRankedStats(attempt > 0).catch(() => undefined);
      if (active) {
        setResult(stats);
        setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [attempt]);

  const retry = () => { setLoading(true); setAttempt(n => n + 1); };
  if (!data) {
    return <div className="unavailable" role="status">
      {loading ? t.loading : zh ? '暂时无法获取赛季数据' : 'Season stats unavailable'}
      {!loading && <button onClick={retry}><RefreshCw size={14} />{t.retry}</button>}
    </div>;
  }

  return (
    <section className="ranked-stats" aria-busy={loading}>
      <div className="rank-totals">
        <div>
          <img src="./ranked-icons/master.png" alt="" draggable="false" />
          <span>{zh ? '大师及以上' : 'Master+'}</span>
          <strong>{data.masterPlayers.toLocaleString(language)}</strong>
        </div>
        <div>
          <img src="./ranked-icons/predator.png" alt="" draggable="false" />
          <span>{zh ? '猎杀者' : 'Predators'}</span>
          <strong>{data.predatorPlayers.toLocaleString(language)}</strong>
        </div>
      </div>
      <div className="rank-cutoff">
        {zh ? '猎杀线' : 'Predator cutoff'}
        <strong>{data.predatorCutoffRp.toLocaleString(language)} RP</strong>
      </div>
      <footer>
        <span role="status" className={result.isStale ? 'stale' : ''}>
          PC · {result.isStale ? t.cache : t.updated}{' '}
          <time dateTime={data.fetchedAt}>{new Date(data.fetchedAt).toLocaleTimeString(language,
            { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}</time>
        </span>
        <button className="icon" aria-label={refresh} title={refresh} onClick={retry} disabled={loading}>
          <RefreshCw size={16} className={loading ? 'spin' : ''} />
        </button>
      </footer>
    </section>
  );
}
