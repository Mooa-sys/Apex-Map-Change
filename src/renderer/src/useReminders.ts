import { useEffect, useRef, useState } from 'react';
import {
  formatDay, formatMapName, type DisplayLanguage, type RotationData, type RotationEntry
} from '../../shared/mapRotation';

function sameSlot(a: RotationEntry, b: RotationEntry) {
  return a.map === b.map && a.startMs === b.startMs && a.endMs === b.endMs;
}

function covers(entry: RotationEntry, time: number) {
  return entry.startMs <= time && time < entry.endMs;
}

export function useReminders(
  now: number,
  language: DisplayLanguage,
  notify: (message: string) => void,
  data: RotationData | null
) {
  const [reminders, setReminders] = useState<RotationEntry[]>([]);
  const requesting = useRef(false);
  const latestTime = useRef(now);
  const zh = language === 'zh';

  useEffect(() => {
    latestTime.current = now;
    if (!reminders.length) return;

    // At rollover the clock may update before the schedule. Wait for a valid current slot.
    const schedule = data && covers(data.current, now) ? [data.current, ...data.upcoming] : [];
    const pending: RotationEntry[] = [];
    let active: RotationEntry | undefined;
    let changed = false;
    for (const entry of reminders) {
      if (entry.endMs <= now) continue;
      const slot = schedule.find((item) => covers(item, Math.max(now, entry.startMs)));
      if (slot && !sameSlot(slot, entry)) changed = true;
      else if (slot && entry.startMs <= now) active = slot;
      else pending.push(entry);
    }
    if (pending.length === reminders.length) return;
    setReminders(pending);
    if (changed) notify(zh ? '日程有变，已取消相关提醒' : 'Schedule changed · reminder removed');
    if (!active) return;

    const failed = () => notify(zh ? '无法发送通知，请检查权限' : 'Check notification permissions');
    try {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
        failed();
        return;
      }
      const map = formatMapName(active.map, language);
      const notification = new Notification(zh ? 'Apex 排位地图' : 'Apex Ranked Maps', {
        body: zh ? `已切换至${map}，${active.end} 结束` : `${map} is live until ${active.end}`,
        tag: `apex-rotation-${active.startMs}`,
        silent: true
      });
      notification.onerror = failed;
    } catch {
      failed();
    }
  }, [now, data, reminders, language, zh, notify]);

  const isSet = (entry: RotationEntry) => reminders.some((item) => sameSlot(item, entry));
  const nextReminder = reminders.find((entry) => entry.startMs > now);

  async function toggle(entry: RotationEntry): Promise<void> {
    if (isSet(entry)) {
      setReminders((items) => items.filter((item) => !sameSlot(item, entry)));
      notify(zh ? '已取消提醒' : 'Reminder removed');
      return;
    }
    if (typeof Notification === 'undefined') {
      notify(zh ? '此设备不支持通知' : 'Notifications unavailable');
      return;
    }
    if (requesting.current) return;
    requesting.current = true;
    try {
      let permission = Notification.permission;
      if (permission === 'default') permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        notify(zh ? '请先允许桌面通知' : 'Allow notifications first');
        return;
      }
    } catch {
      notify(zh ? '无法获取通知权限' : 'Cannot request notifications');
      return;
    } finally {
      requesting.current = false;
    }

    if (entry.startMs <= latestTime.current) {
      notify(zh ? '本轮已开始' : 'Rotation already started');
      return;
    }
    setReminders((items) => [...items, entry].sort((a, b) => a.startMs - b.startMs));
    const day = formatDay(entry.startMs, latestTime.current, language);
    notify(zh ? `将在${day} ${entry.start} 提醒你` : `Reminder set · ${day} ${entry.start}`);
  }

  return { isSet, toggle, nextReminder };
}
