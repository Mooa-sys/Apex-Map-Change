import { Check, Download, LoaderCircle, RotateCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { UpdateCheck } from '../../shared/appUpdate';
import type { DisplayLanguage } from '../../shared/mapRotation';

type UpdateState = UpdateCheck
  | { status: 'idle' | 'checking' | 'opened' | 'failed' }
  | { status: 'downloading'; percent: number };

// The user can go back to the map while a download is in progress.
export function useAppUpdate() {
  const [state, setState] = useState<UpdateState>({ status: 'idle' });
  useEffect(() => {
    if (state.status !== 'current' && state.status !== 'opened') return;
    const timer = window.setTimeout(() => setState({ status: 'idle' }), 3500);
    return () => window.clearTimeout(timer);
  }, [state.status]);

  async function activate() {
    const desktop = window.apexMap;
    if (!desktop || state.status === 'checking' || state.status === 'downloading') return;
    if (state.status === 'available') {
      setState({ status: 'downloading', percent: 0 });
      const unsubscribe = desktop.onUpdateProgress(percent => setState({ status: 'downloading', percent }));
      try {
        const opened = await desktop.installUpdate(state.version).catch(() => false);
        setState({ status: opened ? 'opened' : 'failed' });
      } finally {
        unsubscribe();
      }
      return;
    }
    setState({ status: 'checking' });
    setState(await desktop.checkForUpdate().catch(() => ({ status: 'error' } as const)));
  }
  return { state, activate };
}

export function UpdateButton({ language, update }: {
  language: DisplayLanguage; update: ReturnType<typeof useAppUpdate>;
}) {
  const zh = language === 'zh';
  const { state, activate } = update;
  const busy = state.status === 'checking' || state.status === 'downloading';
  const available = state.status === 'available';
  const success = state.status === 'current' || state.status === 'opened';
  const Icon = busy ? LoaderCircle : available ? Download : success ? Check : RotateCw;
  const hint = available
    ? zh ? '下载并验证 GitHub 安装包，随后打开安装向导' : 'Download and verify the GitHub release, then open setup'
    : zh ? '从 GitHub Releases 检查新版本' : 'Check GitHub Releases for updates';
  function label() {
    switch (state.status) {
      case 'available': return `${zh ? '下载' : 'Download'} v${state.version}`;
      case 'checking': return zh ? '正在检查…' : 'Checking…';
      case 'downloading':
        if (state.percent === 100) return zh ? '打开向导…' : 'Opening setup…';
        return (zh ? '下载中' : 'Downloading') + (state.percent ? ` ${state.percent}%` : '…');
      case 'current': return zh ? '暂无更新' : 'Up to date';
      case 'opened': return zh ? '已打开安装向导' : 'Setup opened';
      case 'unavailable': return zh ? '暂无可用安装包' : 'No installer';
      case 'error': return zh ? '检查失败，重试' : 'Check failed · Retry';
      case 'failed': return zh ? '更新失败，重试' : 'Update failed · Retry';
      default: return zh ? '检查更新' : 'Check for updates';
    }
  }
  return (
    <button className={available ? 'update available' : 'update'} disabled={busy}
      title={hint} aria-live="polite" onClick={activate}>
      <Icon size={14} className={busy ? 'spin' : ''} /><span>{label()}</span>
    </button>
  );
}
