import { useEffect, useState } from 'react';
import type { DisplayLanguage } from '../../shared/mapRotation';

const LANGUAGE_KEY = 'apex-map-language';

export const copy = {
  zh: {
    stats: '赛季数据',
    shortcut: '创建桌面快捷方式', shortcutReady: '桌面快捷方式已就绪', shortcutFailed: '无法创建快捷方式，请检查同名文件',
    title: '排位地图', current: '当前排位', next: '下一张', starts: '开始', ends: '结束',
    tomorrow: '次日', remind: '开始时提醒我', cancel: '取消提醒', reminderSet: '提醒时间',
    schedule: '轮换时间', filter: '选择地图', all: '全部地图', noMore: '暂无后续日程',
    compact: '简洁模式', expand: '展开窗口', reveal: '显示地图小窗', dragHint: '拖动移动，双击展开',
    more: '更多', back: '返回', pin: '窗口置顶', minimize: '最小化到托盘', close: '关闭应用',
    language: '界面语言', refresh: '同步排位地图', refreshed: '已同步', unchanged: '已检查，暂无更新', failed: '同步失败',
    checked: '上次检查', updated: '数据更新', retry: '重新同步', offline: '暂无有效日程', loading: '加载中…',
    cacheMap: '地图缓存', cacheStats: '赛季缓存', cacheBoth: '地图和赛季缓存',
    source: '数据来源', syncHint: '云端每天北京时间 09:00 获取日程，点击检查更新'
  },
  en: {
    stats: 'Season stats',
    shortcut: 'Create desktop shortcut', shortcutReady: 'Desktop shortcut ready', shortcutFailed: 'Could not create a desktop shortcut',
    title: 'Ranked Maps', current: 'Ranked now', next: 'Next', starts: 'Starts', ends: 'Ends',
    tomorrow: 'Next day', remind: 'Remind me at the start', cancel: 'Cancel reminder', reminderSet: 'Reminder',
    schedule: 'Schedule', filter: 'Filter maps', all: 'All maps', noMore: 'No upcoming maps',
    compact: 'Compact mode', expand: 'Expand window', reveal: 'Show map widget', dragHint: 'Drag to move, double-click to expand',
    more: 'More', back: 'Back', pin: 'Always on top', minimize: 'Minimize to tray', close: 'Close app',
    language: 'Language', refresh: 'Sync ranked maps', refreshed: 'Synced', unchanged: 'Checked, no changes', failed: 'Sync failed',
    checked: 'Checked', updated: 'Updated', retry: 'Try again', offline: 'Schedule unavailable', loading: 'Loading…',
    cacheMap: 'Maps cached', cacheStats: 'Stats cached', cacheBoth: 'Both cached',
    source: 'Source', syncHint: 'The server fetches the schedule daily at 09:00 Beijing time. Click to check for updates.'
  }
};

export function cacheLabel(language: DisplayLanguage, maps: boolean, stats: boolean) {
  const t = copy[language];
  if (maps && stats) return t.cacheBoth;
  if (maps) return t.cacheMap;
  return stats ? t.cacheStats : '';
}

function syncTime(timestamp: string, now: number) {
  const date = new Date(timestamp);
  const time = date.toTimeString().slice(0, 5);
  if (date.toDateString() === new Date(now).toDateString()) return time;
  const day = date.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit' });
  return `${day} ${time}`;
}

export function syncSummary(language: DisplayLanguage, now: number, checkedAt?: string, fetchedAt?: string) {
  const t = copy[language];
  if (!fetchedAt) return t.offline;
  const checked = checkedAt ? syncTime(checkedAt, now) : '—';
  return `${t.checked} ${checked} · ${t.updated} ${syncTime(fetchedAt, now)}`;
}

export function useLanguage() {
  const [language, setLanguage] = useState<DisplayLanguage>(() =>
    localStorage.getItem(LANGUAGE_KEY) === 'en' ? 'en' : 'zh'
  );
  useEffect(() => {
    localStorage.setItem(LANGUAGE_KEY, language);
    document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
    document.title = `Apex ${copy[language].title}`;
  }, [language]);
  return { language, setLanguage };
}
