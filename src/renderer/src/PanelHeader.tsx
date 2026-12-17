import { ArrowLeft, Ellipsis, Minus, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { DisplayLanguage } from '../../shared/mapRotation';
import { copy } from './language';

export function IconButton({ label, icon: Icon, action, focus }: {
  label: string; icon: LucideIcon; action: () => void; focus?: boolean;
}) {
  return (
    <button className="icon" title={label} aria-label={label} onClick={action} autoFocus={focus}>
      <Icon size={Icon === Ellipsis ? 19 : 16} />
    </button>
  );
}

export function PanelHeader({ language, title, onBack, children, minimize = true }: {
  language: DisplayLanguage; title: ReactNode; onBack: () => void; children?: ReactNode; minimize?: boolean;
}) {
  const t = copy[language];
  const desktop = window.apexMap;
  return (
    <header className="panel-header">
      <IconButton label={t.back} icon={ArrowLeft} action={onBack} focus />
      <h2>{title}</h2>
      {children}
      {minimize && desktop && <IconButton label={t.minimize} icon={Minus} action={() => desktop.minimize()} />}
    </header>
  );
}
