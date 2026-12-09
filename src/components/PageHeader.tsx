import type { ReactNode } from 'react';
import { Home } from 'lucide-react';

export interface PageHeaderProps {
  title: string;
  onHome: () => void;
  right?: ReactNode;
}

export function PageHeader({ title, onHome, right }: PageHeaderProps) {
  return (
    <div className="page-header">
      <button
        type="button"
        className="page-header-home"
        onClick={onHome}
        aria-label="Torna alla Home"
        title="Home"
      >
        <Home size={20} aria-hidden="true" />
      </button>
      <h2 className="page-header-title">{title}</h2>
      <div id="page-header-slot" className="page-header-slot" />
      {right ? <div className="page-header-right">{right}</div> : null}
    </div>
  );
}
